import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useAgentStore } from './agent';

describe('agent store 在线搜索确认', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('requestSearchConfirm 挂起待确认请求并等待用户决定', async () => {
    const store = useAgentStore();
    const promise = store.requestSearchConfirm('稻香');

    expect(store.pendingSearchConfirm?.keyword).toBe('稻香');

    store.resolveSearchConfirm(true);
    await expect(promise).resolves.toBe(true);
    expect(store.pendingSearchConfirm).toBeNull();
  });

  it('拒绝确认返回 false 并清空待确认状态', async () => {
    const store = useAgentStore();
    const promise = store.requestSearchConfirm('晴天');

    store.resolveSearchConfirm(false);
    await expect(promise).resolves.toBe(false);
    expect(store.pendingSearchConfirm).toBeNull();
  });

  it('清空对话时在途确认按取消处理，不会悬挂', async () => {
    const store = useAgentStore();
    const promise = store.requestSearchConfirm('夜曲');

    store.clearMessages();
    await expect(promise).resolves.toBe(false);
    expect(store.pendingSearchConfirm).toBeNull();
  });

  it('新的确认请求排队，不会取消旧请求', async () => {
    const store = useAgentStore();
    const first = store.requestSearchConfirm('a');
    const second = store.requestSearchConfirm('b');

    expect(store.pendingSearchConfirm?.keyword).toBe('a');

    store.resolveSearchConfirm(true);
    await expect(first).resolves.toBe(true);
    expect(store.pendingSearchConfirm?.keyword).toBe('b');

    store.resolveSearchConfirm(false);
    await expect(second).resolves.toBe(false);
    expect(store.pendingSearchConfirm).toBeNull();
  });

  it('清空对话会取消所有排队的确认请求', async () => {
    const store = useAgentStore();
    const first = store.requestSearchConfirm('a');
    const second = store.requestSearchConfirm('b');

    store.clearMessages();

    await expect(first).resolves.toBe(false);
    await expect(second).resolves.toBe(false);
    expect(store.pendingSearchConfirm).toBeNull();
  });

  it('通用确认保留自定义标题和说明', async () => {
    const store = useAgentStore();
    const promise = store.requestSearchConfirm('测试音源', {
      title: '测试音源「我的接口」',
      message: '将发起一次真实网络请求，允许吗？',
    });

    expect(store.pendingSearchConfirm).toMatchObject({
      keyword: '测试音源',
      title: '测试音源「我的接口」',
      message: '将发起一次真实网络请求，允许吗？',
    });

    store.resolveSearchConfirm(true);
    await expect(promise).resolves.toBe(true);
  });
});

describe('agent store 运行生命周期', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('beginRun 返回干净历史，并创建带稳定 id 的流式占位', () => {
    const store = useAgentStore();
    store.beginRun({ role: 'user', content: '第一轮' }, 'run-1');
    store.finishRun('run-1', [{ role: 'assistant', content: '回答一' }]);

    const history = store.beginRun({ role: 'user', content: '第二轮' }, 'run-2');

    expect(history).toEqual([
      { role: 'user', content: '第一轮' },
      { role: 'assistant', content: '回答一' },
    ]);
    const placeholder = store.messages[store.messages.length - 1];
    expect(placeholder).toMatchObject({
      role: 'assistant',
      content: '',
      runId: 'run-2',
      streaming: true,
    });
    expect(placeholder?.id).toBeTruthy();
  });

  it('patchStreamingAssistant 只更新当前运行，且保留同一个气泡 id', () => {
    const store = useAgentStore();
    store.beginRun({ role: 'user', content: '第一轮' }, 'run-1');
    store.finishRun('run-1', [{ role: 'assistant', content: '旧回答' }]);
    store.beginRun({ role: 'user', content: '第二轮' }, 'run-2');
    const placeholderId = store.messages[store.messages.length - 1].id;

    store.patchStreamingAssistant('run-1', { role: 'assistant', content: '错误覆盖' });
    store.patchStreamingAssistant('run-2', { role: 'assistant', content: '新回答' });

    const assistants = store.messages.filter((m) => m.role === 'assistant');
    expect(assistants.map((m) => m.content)).toEqual(['旧回答', '新回答']);
    expect(store.messages[store.messages.length - 1].id).toBe(placeholderId);
  });

  it('syncRunMessages 只替换本次运行尾部，并给工具消息补上稳定标识', () => {
    const store = useAgentStore();
    store.beginRun({ role: 'user', content: '第一轮' }, 'run-1');
    store.finishRun('run-1', [{ role: 'assistant', content: '旧回答' }]);
    store.beginRun({ role: 'user', content: '第二轮' }, 'run-2');

    store.syncRunMessages('run-2', [
      {
        role: 'assistant',
        content: null,
        tool_calls: [{
          id: 'c1',
          type: 'function',
          function: { name: 'ping', arguments: '{}' },
        }],
      },
      { role: 'tool', tool_call_id: 'c1', name: 'ping', content: 'pong' },
    ]);

    expect(store.messages.map((m) => m.role)).toEqual([
      'user', 'assistant', 'user', 'assistant', 'tool',
    ]);
    expect(store.messages[3].tool_calls).toHaveLength(1);
    expect(store.messages[4]).toMatchObject({ name: 'ping', content: 'pong', runId: 'run-2' });
    expect(new Set(store.messages.map((m) => m.id)).size).toBe(store.messages.length);
  });

  it('rollbackRun 丢弃半截工具消息，只留下干净的停止提示', () => {
    const store = useAgentStore();
    store.beginRun({ role: 'user', content: '请查询' }, 'run-1');
    store.syncRunMessages('run-1', [
      {
        role: 'assistant',
        content: null,
        tool_calls: [{
          id: 'c1',
          type: 'function',
          function: { name: 'ping', arguments: '{}' },
        }],
      },
      { role: 'tool', tool_call_id: 'c1', name: 'ping', content: 'pong' },
    ]);

    store.rollbackRun('run-1', '已停止生成');

    expect(store.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(store.messages[1].content).toBe('已停止生成');
    expect(store.messages.some((m) => Boolean(m.tool_calls))).toBe(false);
    expect(store.messages.some((m) => m.streaming)).toBe(false);
  });

  it('消息写入时立即截断到历史上限', () => {
    const store = useAgentStore();
    store.beginRun({ role: 'user', content: '问题' }, 'run-1');
    store.syncRunMessages(
      'run-1',
      Array.from({ length: 50 }, (_, i) => ({ role: 'assistant' as const, content: `回答${i}` })),
    );

    expect(store.messages).toHaveLength(40);
    expect(store.messages[0].content).toBe('回答10');
    expect(store.messages[store.messages.length - 1].content).toBe('回答49');
  });
});
