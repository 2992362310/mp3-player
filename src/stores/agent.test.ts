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

  it('新的确认请求会把旧的按取消处理', async () => {
    const store = useAgentStore();
    const first = store.requestSearchConfirm('a');
    const second = store.requestSearchConfirm('b');

    await expect(first).resolves.toBe(false);
    expect(store.pendingSearchConfirm?.keyword).toBe('b');

    store.resolveSearchConfirm(true);
    await expect(second).resolves.toBe(true);
  });
});
