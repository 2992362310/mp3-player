<template>
  <div
    v-if="ui.showAgentPanel"
    class="agent-backdrop"
    @click.self="ui.closeAgentPanel()"
  >
    <section class="agent-panel" role="dialog" aria-label="AI 助手">
      <header class="modal-header">
        <h3>AI 助手</h3>
        <div class="agent-head-actions">
          <button type="button" class="btn-action btn-action-sm" @click="clear">清空</button>
          <button type="button" class="modal-close" aria-label="关闭" @click="ui.closeAgentPanel()">×</button>
        </div>
      </header>

      <div v-if="!agent.configured" class="agent-setup">
        <p>还没有配置模型服务。到设置里填好接口地址、密钥和模型后就能对话了。</p>
        <button type="button" class="btn-action btn-action-primary" @click="openSettings">去设置</button>
      </div>

      <div ref="listEl" class="agent-messages main-scroll">
        <template v-for="(message, index) in agent.messages" :key="index">
          <div v-if="message.role === 'tool'" class="agent-tool">
            <details>
              <summary>工具结果</summary>
              <pre>{{ message.content }}</pre>
            </details>
          </div>
          <div v-else class="agent-message" :class="`agent-message-${message.role}`">
            <span class="agent-role">{{ roleLabel(message.role) }}</span>
            <div class="agent-content">{{ displayContent(message) }}</div>
          </div>
        </template>
        <p v-if="agent.busy" class="agent-thinking">思考中…</p>
        <p v-if="agent.messages.length === 0 && agent.configured" class="agent-empty">
          试试说「播放周杰伦的歌」或「搜一下稻香」。
        </p>
      </div>

      <form class="agent-compose" @submit.prevent="submit">
        <input
          v-model="input"
          type="text"
          placeholder="说点什么…"
          maxlength="500"
          :disabled="!agent.configured || agent.busy"
        />
        <button type="submit" class="btn-action btn-action-primary" :disabled="!canSend">发送</button>
        <button v-if="agent.busy" type="button" class="btn-action" @click="abort">停止</button>
      </form>
      <p v-if="agent.error" class="agent-error" role="alert">{{ agent.error }}</p>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useUIStore } from '../stores/ui';
import { useAgentStore } from '../stores/agent';
import { useAgent } from '../composables/useAgent';
import type { AgentMessage } from '../core/ai/types';

const ui = useUIStore();
const agent = useAgentStore();
const { sendMessage, abort, clear } = useAgent();

const input = ref('');
const listEl = ref<HTMLElement | null>(null);

const canSend = computed(
  () => Boolean(input.value.trim()) && agent.configured && !agent.busy,
);

watch(
  () => agent.messages.length,
  () => {
    void nextTick(() => {
      if (listEl.value) listEl.value.scrollTop = listEl.value.scrollHeight;
    });
  },
);

function roleLabel(role: AgentMessage['role']): string {
  return role === 'user' ? '你' : role === 'assistant' ? '助手' : '系统';
}

function displayContent(message: AgentMessage): string {
  if (message.content) return message.content;
  if (message.tool_calls?.length) {
    return `调用工具：${message.tool_calls.map((call) => call.function.name).join('、')}`;
  }
  return '';
}

async function submit() {
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  await sendMessage(text);
}

function openSettings() {
  ui.closeAgentPanel();
  window.dispatchEvent(new Event('agent-open-settings'));
}
</script>

<style scoped>
.agent-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1500;
  background: rgba(25, 25, 25, 0.42);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}

.agent-panel {
  width: min(92vw, 620px);
  max-height: min(84vh, 720px);
  display: flex;
  flex-direction: column;
  background: var(--surface-strong);
  border: var(--stroke-control);
  border-radius: var(--radius-popover);
  box-shadow: 4px 4px 0 var(--shadow-ink);
  color: var(--ink);
  overflow: hidden;
}

.agent-head-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.agent-setup {
  margin: 12px 16px;
  padding: 12px;
  border: 1px dashed var(--ink-soft);
  border-radius: 8px;
  font-family: var(--ui-font);
  font-size: 13px;
  color: var(--ink-soft);
}
.agent-setup p {
  margin: 0 0 10px;
}

.agent-messages {
  flex: 1;
  min-height: 0;
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  font-family: var(--ui-font);
}

.agent-message {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.agent-role {
  font-size: 11px;
  color: var(--ink-soft);
  letter-spacing: 0.05em;
}
.agent-content {
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 14px;
  line-height: 1.6;
  padding: 9px 12px;
  border: 1px dashed var(--border);
  border-radius: 8px;
}
.agent-message-user .agent-content {
  background: var(--accent-soft, rgba(140, 170, 120, 0.14));
}
.agent-message-assistant .agent-content {
  background: var(--surface, transparent);
}

.agent-tool {
  font-size: 12px;
  color: var(--ink-soft);
}
.agent-tool summary {
  cursor: pointer;
}
.agent-tool pre {
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 140px;
  overflow: auto;
  padding: 8px;
  margin: 6px 0 0;
  border: 1px dashed var(--border);
  border-radius: 6px;
}

.agent-thinking,
.agent-empty {
  margin: 0;
  color: var(--ink-soft);
  font-size: 13px;
}

.agent-compose {
  display: flex;
  gap: 8px;
  padding: 12px 16px;
  border-top: var(--stroke-control);
}
.agent-compose input {
  flex: 1;
  min-width: 0;
  padding: 9px 10px;
  border: var(--stroke-control);
  border-radius: 6px;
  background: var(--surface, transparent);
  color: var(--ink);
  font-family: var(--ui-font);
  font-size: 14px;
}
.agent-error {
  margin: 0 16px 12px;
  color: #c0392b;
  font-size: 12px;
}
</style>
