/**
 * Agent composable：组装模型客户端、skill 注册表与播放器状态。
 * 后续新增 skill 调用 registerAgentSkill() 即可，无需改动主流程。
 */

import { useAgentStore } from '../stores/agent';
import { usePlayerStore } from '../stores/player';
import { useSearchStore } from '../stores/search';
import { useAudio } from './useAudio';
import { SkillRegistry } from '../core/ai/SkillRegistry';
import { Agent } from '../core/ai/Agent';
import type { AgentSkill, AgentSkillContext } from '../core/ai/types';
import { OpenAICompatClient } from '../services/OpenAICompatClient';

let controller: AbortController | null = null;

const skillRegistry = new SkillRegistry();

/** 外部扩展入口：把新 skill 注册进来即可被模型调用 */
export function registerAgentSkill(skill: AgentSkill): void {
  skillRegistry.register(skill);
}

export function listAgentSkills(): AgentSkill[] {
  return skillRegistry.list();
}

function registerBuiltinSkills() {
  skillRegistry.register({
    name: 'search_songs',
    description: '按关键词搜索歌曲，返回歌曲名、歌手和音源。用户想找歌、查歌时调用。',
    parameters: {
      type: 'object',
      properties: {
        keyword: { type: 'string', description: '歌名或歌手名' },
      },
      required: ['keyword'],
    },
    execute: async (args, context) => {
      const keyword = String(args.keyword || '').trim();
      if (!keyword) return '关键词不能为空';
      await context.actions.searchSongs(keyword);
      context.actions.revealResults();
      const songs = context.search.filteredResults.slice(0, 10);
      if (songs.length === 0) return `没有找到与「${keyword}」相关的歌曲`;
      return songs
        .map((song, index) => `${index + 1}. ${song.title} - ${song.artist} [${song.sourceId}]`)
        .join('\n');
    },
  });

  skillRegistry.register({
    name: 'play_song',
    description: '搜索关键词并播放最匹配的一首歌。用户说“播放某某歌”时调用。',
    parameters: {
      type: 'object',
      properties: {
        keyword: { type: 'string', description: '歌名或歌手名' },
      },
      required: ['keyword'],
    },
    execute: async (args, context) => {
      const keyword = String(args.keyword || '').trim();
      if (!keyword) return '关键词不能为空';
      await context.actions.searchSongs(keyword);
      context.actions.revealResults();
      const song = context.search.filteredResults[0];
      if (!song) return `没有找到「${keyword}」相关的歌曲`;
      context.search.markQueueFromSearch();
      context.actions.playFromList(context.search.filteredResults, song);
      return `已播放：${song.title} - ${song.artist}`;
    },
  });

  skillRegistry.register({
    name: 'control_playback',
    description: '控制播放：播放、暂停、切换播放状态、下一首、上一首。',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['play', 'pause', 'toggle', 'next', 'previous'],
          description: '要执行的操作',
        },
      },
      required: ['action'],
    },
    execute: (args, context) => {
      switch (args.action) {
        case 'play':
          context.player.setPlaying(true);
          return '已继续播放';
        case 'pause':
          context.player.setPlaying(false);
          return '已暂停';
        case 'toggle':
          context.actions.togglePlay();
          return '已切换播放状态';
        case 'next':
          context.actions.playNext();
          return '已切换下一首';
        case 'previous':
          context.actions.playPrevious();
          return '已切换上一首';
        default:
          return '不支持的操作，可用：play / pause / toggle / next / previous';
      }
    },
  });
}

registerBuiltinSkills();

export function useAgent() {
  const store = useAgentStore();
  const player = usePlayerStore();
  const search = useSearchStore();
  const { playFromList, playNext, playPrevious } = useAudio();

  function createContext(): AgentSkillContext {
    return {
      player,
      search: {
        results: search.results,
        filteredResults: search.filteredResults,
        markQueueFromSearch: () => {
          search.queueFromSearch = true;
        },
      },
      actions: {
        searchSongs: (keyword) => search.searchSongs(keyword),
        playFromList,
        playNext,
        playPrevious,
        togglePlay: () => player.togglePlay(),
        revealResults: () => {
          window.dispatchEvent(new Event('agent-show-results'));
        },
      },
    };
  }

  async function sendMessage(text: string): Promise<void> {
    if (!store.configured) {
      store.error = '请先在设置中配置模型服务地址、密钥和模型';
      return;
    }
    if (store.busy) return;

    controller = new AbortController();
    store.busy = true;
    store.error = '';

    try {
      const client = new OpenAICompatClient(store.config);
      const agent = new Agent(client, skillRegistry, createContext());
      const result = await agent.run(text, {
        history: store.messages.filter((m) => m.role !== 'system'),
        systemPrompt: store.config.systemPrompt,
        signal: controller.signal,
        onStep: (messages) => store.setMessages(messages),
      });
      store.setMessages(result.messages);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        store.error = (e as Error).message || '请求失败';
      }
    } finally {
      store.busy = false;
      controller = null;
    }
  }

  function abort(): void {
    controller?.abort();
  }

  function clear(): void {
    abort();
    store.clearMessages();
  }

  return { sendMessage, abort, clear };
}
