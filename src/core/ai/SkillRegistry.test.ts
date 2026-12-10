import { describe, expect, it } from 'vitest';
import { SkillRegistry } from './SkillRegistry';
import type { AgentSkill } from './types';

const skill: AgentSkill = {
  name: 'ping',
  description: '打个招呼',
  parameters: { type: 'object', properties: {} },
  execute: () => 'pong',
};

describe('SkillRegistry', () => {
  it('注册后可读取与枚举', () => {
    const registry = new SkillRegistry();
    registry.register(skill);
    expect(registry.get('ping')).toBe(skill);
    expect(registry.list()).toEqual([skill]);
  });

  it('转换为 OpenAI function tool 定义', () => {
    const registry = new SkillRegistry();
    registry.register(skill);
    expect(registry.toToolDefinitions()).toEqual([
      {
        type: 'function',
        function: {
          name: 'ping',
          description: '打个招呼',
          parameters: { type: 'object', properties: {} },
        },
      },
    ]);
  });

  it('可注销 skill', () => {
    const registry = new SkillRegistry();
    registry.register(skill);
    registry.unregister('ping');
    expect(registry.get('ping')).toBeUndefined();
  });

  it('缺少 name 时拒绝注册', () => {
    const registry = new SkillRegistry();
    expect(() => registry.register({ ...skill, name: '' })).toThrow();
  });
});
