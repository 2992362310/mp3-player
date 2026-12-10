/**
 * Skill 注册表
 * 新增能力时只需 register 一个 AgentSkill，无需改动 agent 主流程。
 */

import type { AgentSkill, AgentToolDefinition } from './types';

export class SkillRegistry {
  private readonly skills = new Map<string, AgentSkill>();

  register(skill: AgentSkill): void {
    if (!skill?.name?.trim()) throw new Error('[Agent] skill 缺少 name');
    this.skills.set(skill.name, skill);
  }

  unregister(name: string): void {
    this.skills.delete(name);
  }

  get(name: string): AgentSkill | undefined {
    return this.skills.get(name);
  }

  list(): AgentSkill[] {
    return Array.from(this.skills.values());
  }

  toToolDefinitions(): AgentToolDefinition[] {
    return this.list().map((skill) => ({
      type: 'function',
      function: {
        name: skill.name,
        description: skill.description,
        parameters: skill.parameters,
      },
    }));
  }
}
