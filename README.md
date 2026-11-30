# 墨韵 MoYun

Vue 3 + Vite + Pinia 多音源在线音乐播放器。手绘风格界面：虚线描边、纸感卡片、手写字体，11 套配色。支持 PWA、歌词、自建歌单与主题设置器。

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

- 多音源搜索（网易云、酷我、QQ音乐、酷狗、咪咕、JOOX、B站），支持音源/歌手筛选与「仅可播」探测。设置中可逐项开关。聚合 API 官方标注当前仅网易云、JOOX、B站可用，故这三者默认开启，其余默认关闭（酷我已被官方移出可用名单）以保障搜索速度
- **直连备用音源**：酷狗（直连）、QQ音乐（直连）走平台官方接口 + JSONP，纯前端无需后端，可在聚合 API 不稳定时作为备用（默认关闭，设置中开启）。歌词仍由聚合音源提供
- **每日推荐**：首页顶部按你的听歌口味（常听歌手、收藏、最近播放、搜索历史）生成一批歌，当天缓存稳定、隔天自动更新，可「换一批」或「播放全部」；冷启动时回退热门好歌。纯前端基于搜索实现，结果按天缓存不重复请求
- 热门词快捷搜索；新搜索会取消进行中的旧请求
- 独立播放队列、会话恢复（不自动开播）、最近播放、自建歌单
- 本地音乐：导入文件/文件夹、拖放导入，IndexedDB 持久化，同名 `.lrc` 自动配对
- 站点：应用内直接嵌入 GD Studio / QQMP3 网页（可新窗口打开）
- 歌词面板（移动端全屏 / 横屏紧凑布局），点击歌词跳转
- 桌面歌词：播放器栏的「弹出窗口」按钮可打开歌词窗。顶层页面在 Chrome/Edge/Firefox 使用置顶浮动窗（Document PiP），Safari 降级为普通弹窗；被 iframe 嵌入时（如 Tauri 桌面端）自动切换为可拖动的页内浮层歌词，不使用 PiP。三种模式均可控制播放、切歌、点击歌词跳转
- 主题设置器：11 套配色 + 手绘/清新/极简风格 + 网格/点阵/柔光纹理 + 自定义强调色
- 睡眠定时：15/30/60/90 分钟定时关闭播放，支持渐弱音量
- 播放队列面板：查看待播列表、点击切歌、移除/清空
- 歌单导入导出：JSON 备份与恢复，方便跨设备迁移
- 听歌统计：播放次数、时长、最常听歌曲/歌手、近 7 天趋势
- 锁屏 Media Session（封面、进度、快进快退）
- 可选「播放时不自动息屏」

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

GD Music API 封装：限流（约 5 分钟 50 次）、缓存、音质降级、请求可取消（`AbortSignal`）。

### 直连音源 (`DirectSource.ts` / `jsonp.ts`)

复用 listen1 开源客户端 provider 里写死的平台官方域名，用 JSONP 绕过 CORS，纯前端直连、不依赖自建后端。

| 音源 | 搜索 | 播放 | 歌词 |
|------|------|------|------|
| 酷狗（直连） | ✅ | ✅ | ❌ |
| QQ音乐（直连） | ✅ | ✅（免费曲目） | ❌ |

歌词接口需 `y.qq.com` / 酷狗专属 Referer，浏览器无法自定义请求头，因此歌词仍由聚合音源提供。VIP/下架曲目返回空播放地址时会按正常流程提示。网易云接口有绑定手机风控，未接入。

### 状态与界面

- Pinia：`player` / `search` / `playlist` / `ui` / `sleepTimer` / `stats` / `pet` / `local`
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
