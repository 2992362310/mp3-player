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

export const useAgentStore = defineStore('agent', () => {
  const config = ref<AgentConfig>({
    ...DEFAULT_CONFIG,
    ...storage.get<Partial<AgentConfig>>('agentConfig', {}),
  });
  const messages = ref<AgentMessage[]>([]);
  const busy = ref(false);
  const error = ref('');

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
  }

  function clearMessages() {
    messages.value = [];
    error.value = '';
  }

  return {
    config,
    messages,
    busy,
    error,
    configured,
    patchConfig,
    setMessages,
    clearMessages,
  };
});
