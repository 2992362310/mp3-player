# 听歌

Vue 3 + Vite + Pinia 多音源在线音乐播放器。手绘风格界面：虚线描边、纸感卡片、手写字体，淡黄/淡绿/淡紫三套配色。支持 PWA、歌词、自建歌单与主题设置器。

### 安装与运行

```bash
# 安装依赖
pnpm install

# 启动开发服务器
pnpm run dev

# 构建生产版本
pnpm run build

# 预览生产构建
pnpm run preview

# 质量门禁：ESLint + 类型检查 + 单元测试
pnpm run check

# 只跑单元测试 / 监听模式
pnpm run test
pnpm run test:watch
```

推送到 `main` 后，CI 会先执行 `pnpm run check` 再构建部署。

### PWA 安装（iOS/Android）

已支持添加到主屏幕，可像 App 一样使用（建议 HTTPS）。

1. 部署站点后用手机浏览器打开。
2. iPhone Safari：分享 →「添加到主屏幕」。
3. Android Chrome：按提示「安装应用」，或菜单中选择安装。

已包含：
- Web App Manifest（名称、PNG/SVG 图标、横竖屏 `orientation: any`）
- Service Worker（自动更新与基础缓存）
- 离线提示页 [public/offline.html](public/offline.html)
- Apple Touch Icon / 独立模式 meta

## 功能概览

- 音源搜索：基于 GD 聚合接口，支持网易云、QQ音乐、酷我、酷狗、咪咕、B站、JOOX；当前一次搜索使用单个已启用音源，支持音源/歌手筛选与滚动加载更多，设置中可逐项开关
- 开源音源插件：[Audius](https://audius.co)（免 Key 整曲流播放，节点自动轮换容灾）与 [Jamendo](https://www.jamendo.com)（CC 授权独立音乐，需在设置中填写免费 client_id）；两者均免 GD 配额，Agent 在线搜索前仍需用户确认
- 歌词兜底：音源歌词缺失时自动回退 [LRCLIB](https://lrclib.net) 开放歌词库（无 Key 免费），本地音乐同样受益
- **按需请求**：GD 聚合接口（5 分钟限 50 次）只在主动搜索、播放或取歌词时请求；进首页不发任何请求
- 新搜索会取消进行中的旧请求；快捷搜索结果缓存 10 分钟，过期自动重新搜索，避免陈旧结果导致播放失败
- 独立播放队列、会话恢复（不自动开播）、最近播放、自建歌单
- 本地音乐：导入文件/文件夹、拖放导入，IndexedDB 持久化，同名 `.lrc` 自动配对
- 搜索历史与最近搜索：输入前可快速回到常用关键词，支持历史键盘导航
- 歌词面板（移动端全屏 / 横屏紧凑布局），点击歌词跳转
- 主题设置器：淡黄/淡绿/淡紫三套配色 + 手绘/清新/极简风格 + 网格/点阵/柔光纹理
- 睡眠定时：15/30/60/90 分钟定时关闭播放，支持渐弱音量
- 歌单导入导出：JSON 备份与恢复，方便跨设备迁移
- 听歌统计：播放次数、时长、最常听歌曲/歌手、近 7 天趋势
- 锁屏 Media Session（封面、进度、快进快退）
- AI 助手：对话式搜歌 / 播放 / 切歌 / 主题设置，支持 OpenAI 兼容接口、流式回复与对话历史持久化，可注册自定义 skill 扩展能力

### 快捷键

| 按键 | 功能 |
|------|------|
| Space | 播放 / 暂停 |
| ← / → | 快退 / 快进 5 秒 |
| Shift + ← / → | 上一首 / 下一首 |
| ↑ / ↓ | 音量加减 |
| M | 静音 |
| L | 打开 / 关闭歌词 |
| Esc | 关闭歌词 |

## 核心模块

### 音频引擎 (`AudioEngine.ts`)

基于 Howler.js：加载播放、进度节流同步、音量/静音、事件回调。

### API 服务 (`GDMusicApi.ts`)

GD Music API 封装：限流（约 5 分钟 50 次）、缓存、音质降级、请求可取消（`AbortSignal`）。5xx/503 快速失败不重试，网络抖动才重试；搜索失败时向界面透传真实原因。

### AI Agent (`core/ai/`)

对话式助手框架：`Agent` 负责多轮 tool calling，`SkillRegistry` 管理可用 skill，`OpenAICompatClient` 对接任意 OpenAI 兼容的 `/chat/completions` 服务并支持流式回复。点击右下角浮动按钮打开面板，在面板的设置视图里填接口地址、密钥和模型即可使用；密钥只保存在本机浏览器，对话历史保留最近 40 条。

内置 skill 提供搜索、播放、播放控制与主题外观设置。后续扩展只需注册自己的 skill：

```ts
import { registerAgentSkill } from './composables/useAgent';

registerAgentSkill({
  name: 'my_skill',
  description: '告诉模型什么时候该调用它',
  parameters: {
    type: 'object',
    properties: { query: { type: 'string' } },
    required: ['query'],
  },
  async execute(args, context) {
    // context 提供 player / search / actions
    return '执行结果';
  },
});
```

### 状态与界面

- Pinia：`player` / `search` / `playlist` / `ui` / `sleepTimer` / `stats` / `local`
- 样式：`src/assets/styles/` 下 7 个分文件（theme-vars / base / layout / controls / responsive / customize / theme-overrides），`main.css` 仅负责按层叠顺序引入（手绘设计体系，CSS 变量主题）

---

## 许可证

MIT License - 本项目仅供学习交流使用

## 致谢

- [Vue.js](https://vuejs.org/)
- [Vite](https://vitejs.dev/)
- [Tailwind CSS](https://tailwindcss.com/)
- [Howler.js](https://howlerjs.com/)
- [Inter](https://rsms.me/inter/) / [Noto Sans SC](https://fonts.google.com/noto/specimen/Noto+Sans+SC)
- [GD Music API](https://music-api.gdstudio.xyz/)

> **提示**：请合理使用 API，支持正版音乐，尊重版权。
