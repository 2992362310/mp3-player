/**
 * Agent 状态：模型配置与对话消息
 */

import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import storage from '../core/storage';
import type { AgentMessage } from '../core/ai/types';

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
  let persistTimer: ReturnType<typeof setTimeout> | null = null;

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

  function setMessages(next: AgentMessage[]) {
    messages.value = next;
    schedulePersist();
  }

  function patchLastAssistant(patch: Partial<AgentMessage>) {
    const list = messages.value.slice();
    for (let i = list.length - 1; i >= 0; i -= 1) {
      if (list[i].role === 'assistant') {
        list[i] = { ...list[i], ...patch };
        messages.value = list;
        schedulePersist();
        return;
      }
    }
    messages.value = [...list, { role: 'assistant', content: '', ...patch }];
    schedulePersist();
  }

  function clearMessages() {
    messages.value = [];
    error.value = '';
    persistNow();
  }

  return {
    config,
    messages,
    busy,
    error,
    configured,
    patchConfig,
    setMessages,
    patchLastAssistant,
    clearMessages,
  };
});
