/**
 * Agent 状态：模型配置与对话消息
 */

import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import storage from '../core/storage';
import { toWireMessage, type AgentMessage } from '../core/ai/types';

export interface AgentConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  maxTokens: number;
  systemPrompt: string;
}

const DEFAULT_CONFIG: AgentConfig = {
  baseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  model: 'gpt-4o-mini',
  temperature: 0.7,
  maxTokens: 1024,
  systemPrompt: '',
};

const MESSAGE_HISTORY_LIMIT = 40;
const MESSAGE_PERSIST_DELAY = 500;

export interface SearchConfirmRequest {
  keyword: string;
  /** 自定义确认标题，缺省时使用在线搜索提示 */
  title?: string;
  /** 自定义确认说明，缺省时使用 GD 配额提示 */
  message?: string;
}

export const useAgentStore = defineStore('agent', () => {
  const config = ref<AgentConfig>({
    ...DEFAULT_CONFIG,
    ...storage.get<Partial<AgentConfig>>('agentConfig', {}),
  });
  const savedMessages = storage.get<AgentMessage[]>('agentMessages', []);
  const messages = ref<AgentMessage[]>(
    Array.isArray(savedMessages) ? savedMessages.slice(-MESSAGE_HISTORY_LIMIT) : [],
  );
  const busy = ref(false);
  const error = ref('');
  /** 当前展示给用户的确认请求；null 表示没有在途确认 */
  const pendingSearchConfirm = ref<SearchConfirmRequest | null>(null);
  const confirmQueue: Array<SearchConfirmRequest & { resolve: (ok: boolean) => void }> = [];
  let persistTimer: ReturnType<typeof setTimeout> | null = null;
  /** 当前正在流式生成/执行工具的批次；仅存在于内存中 */
  let activeRunId: string | null = null;
  let messageSeq = 0;

  function trimMessages(list: AgentMessage[]): AgentMessage[] {
    return list.length > MESSAGE_HISTORY_LIMIT ? list.slice(-MESSAGE_HISTORY_LIMIT) : list;
  }

  function withRunMeta(message: AgentMessage, runId: string, streaming = false): AgentMessage {
    messageSeq += 1;
    const meta = { id: `${runId}:${message.role}:${messageSeq}`, runId };
    return streaming ? { ...message, ...meta, streaming: true } : { ...message, ...meta };
  }

  function findRunUserIndex(list: AgentMessage[], runId: string): number {
    for (let i = list.length - 1; i >= 0; i -= 1) {
      if (list[i].runId === runId && list[i].role === 'user') return i;
    }
    return -1;
  }

  function persistNow() {
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = null;
    storage.set('agentMessages', messages.value.slice(-MESSAGE_HISTORY_LIMIT));
  }

  function schedulePersist() {
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = setTimeout(persistNow, MESSAGE_PERSIST_DELAY);
  }

  const configured = computed(
    () => Boolean(
      config.value.baseUrl.trim()
      && config.value.apiKey.trim()
      && config.value.model.trim(),
    ),
  );

  function patchConfig(patch: Partial<AgentConfig>) {
    config.value = { ...config.value, ...patch };
    storage.set('agentConfig', config.value);
  }

  /**
   * 开启一次运行：返回发给模型的干净历史，并在界面追加用户消息和流式占位气泡。
   * 上一条运行若异常残留（例如页面刷新前的 abort），会在这里被清掉。
   */
  function beginRun(userMessage: AgentMessage, runId: string): AgentMessage[] {
    if (activeRunId && activeRunId !== runId) rollbackRun(activeRunId);
    const uiHistory = messages.value
      .filter((m) => m.role !== 'system' && !m.streaming && m.runId !== runId);
    messages.value = trimMessages([
      ...uiHistory,
      withRunMeta(userMessage, runId),
      withRunMeta({ role: 'assistant', content: '' }, runId, true),
    ]);
    activeRunId = runId;
    schedulePersist();
    return uiHistory.map(toWireMessage);
  }

  /** 只更新本次运行里处于 streaming 状态的助手气泡，绝不误改上一轮回答 */
  function patchStreamingAssistant(runId: string, patch: AgentMessage) {
    if (activeRunId !== runId) return;
    const list = messages.value.slice();
    let index = list.length - 1;
    while (index >= 0) {
      const message = list[index];
      if (message.runId === runId && message.role === 'assistant' && message.streaming) break;
      index -= 1;
    }
    const base = index >= 0 ? list[index] : { role: 'assistant' as const, content: '' as const };
    let id = base.id;
    if (!id) {
      messageSeq += 1;
      id = `${runId}:assistant:${messageSeq}`;
    }
    const merged: AgentMessage = {
      ...toWireMessage(base),
      ...toWireMessage(patch),
      role: 'assistant',
      id,
      runId,
      streaming: true,
    };
    if (index >= 0) list[index] = merged;
    else list.push(merged);
    messages.value = trimMessages(list);
    schedulePersist();
  }

  /** 用 Agent 的最新消息替换本次运行的尾部，保留用户消息和此前历史 */
  function syncRunMessages(runId: string, next: AgentMessage[]) {
    if (activeRunId !== runId) return;
    const list = messages.value.slice();
    const userIndex = findRunUserIndex(list, runId);
    if (userIndex < 0) return;
    const tail = next
      .filter((m) => m.role !== 'system')
      .map((m) => withRunMeta(toWireMessage(m), runId));
    messages.value = trimMessages([...list.slice(0, userIndex + 1), ...tail]);
    schedulePersist();
  }

  /** 成功收尾：最后一次同步后关闭该运行批次 */
  function finishRun(runId: string, next: AgentMessage[]) {
    if (activeRunId !== runId) return;
    syncRunMessages(runId, next);
    activeRunId = null;
  }

  /** abort/失败时丢弃半截助手与工具消息，可选保留一句干净的停止提示 */
  function rollbackRun(runId: string, notice?: string) {
    if (activeRunId !== runId) return;
    const list = messages.value.slice();
    const userIndex = findRunUserIndex(list, runId);
    const kept = userIndex >= 0
      ? list.slice(0, userIndex + 1)
      : list.filter((m) => m.runId !== runId);
    messages.value = trimMessages(
      notice
        ? [...kept, withRunMeta({ role: 'assistant', content: notice }, runId)]
        : kept,
    );
    activeRunId = null;
    schedulePersist();
  }

  function clearMessages() {
    messages.value = [];
    error.value = '';
    activeRunId = null;
    cancelSearchConfirms();
    persistNow();
  }

  /**
   * 请求用户确认在线搜索。确认请求按调用顺序排队，新的请求不会取消旧的。
   */
  function requestSearchConfirm(
    keyword: string,
    options?: Pick<SearchConfirmRequest, 'title' | 'message'>,
  ): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      confirmQueue.push({
        keyword,
        ...(options?.title ? { title: options.title } : {}),
        ...(options?.message ? { message: options.message } : {}),
        resolve,
      });
      syncPendingConfirm();
    });
  }

  function syncPendingConfirm() {
    const current = confirmQueue[0];
    if (!current) {
      pendingSearchConfirm.value = null;
      return;
    }
    const { resolve: _resolve, ...request } = current;
    pendingSearchConfirm.value = request;
  }

  /** 用户答复当前请求，随后自动展示队列里的下一条 */
  function resolveSearchConfirm(ok: boolean) {
    const current = confirmQueue.shift();
    if (!current) {
      pendingSearchConfirm.value = null;
      return;
    }
    current.resolve(ok);
    syncPendingConfirm();
  }

  /** abort/清空时取消所有在途确认，避免 Promise 悬挂 */
  function cancelSearchConfirms() {
    while (confirmQueue.length > 0) {
      confirmQueue.shift()?.resolve(false);
    }
    pendingSearchConfirm.value = null;
  }

  return {
    config,
    messages,
    busy,
    error,
    pendingSearchConfirm,
    configured,
    patchConfig,
    beginRun,
    patchStreamingAssistant,
    syncRunMessages,
    finishRun,
    rollbackRun,
    clearMessages,
    requestSearchConfirm,
    resolveSearchConfirm,
    cancelSearchConfirms,
  };
});
