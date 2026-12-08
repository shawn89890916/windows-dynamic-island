<div align="center">

<br />

<img src="docs/assets/icon.svg" width="92" alt="Dynamic Island for Windows" />

# Dynamic Island for Windows

[English](README.md) &nbsp;·&nbsp; **简体中文**

Windows 也可以拥有 Dynamic Island —— 完全开源，默认体积极小，可通过内置插件市场按需扩展更多功能。

<br />

[官方网站与在线演示](https://island.navopath.com) &nbsp;·&nbsp; [免费下载](https://github.com/shawn89890916/windows-dynamic-island/releases/latest) &nbsp;·&nbsp; [更新日志](https://island.navopath.com/changelog) &nbsp;·&nbsp; [问题反馈](https://github.com/shawn89890916/windows-dynamic-island/issues)

<sub>Windows 10 / 11 (x64) · GPL-3.0 · 免费开源 · Setup EXE / MSI / Portable ZIP</sub>

<br /><br />

<img src="docs/assets/hero.svg" width="860" alt="Dynamic Island for Windows 实时交互预览" />

<br />

<sub>欢迎直接在浏览器中体验实时交互版灵动岛：<a href="https://island.navopath.com">island.navopath.com</a>。</sub>

</div>

<br />

---

<br />

## 核心体验

### 原生音乐面板，实时频谱

直接在桌面顶部掌控 Spotify、Apple Music、VLC 与浏览器媒体播放。

- **实时 5 频段 WASAPI 频谱** —— 自动提取专辑封面主题色，并随音频峰值实时跳动
- **内置控制与双路音量** —— 点击跳转进度条、播放控制按钮，以及独立的应用音量与系统音量滑块
- **浏览器 YouTube 预览** —— 岛内静音同步预览，点击 **Pin** 可弹出置顶悬浮小窗（支持拖动、贴边吸附与滚轮缩放）

<br />

### 多后台任务，并行处理

听歌、运行 AI 编程智能体、计时器或番茄钟可以同时共享灵动岛。活跃任务会自动在主胶囊与对称的侧边气泡间分列排布，互不遮挡。

<br />

### Codex / Agent 额度，实时掌控

无需切换窗口，即可掌握 **Claude Code**、**OpenAI Codex** 与 **Antigravity / Gemini** 的实时状态与额度消耗。

- **实时会话监控** —— 展示每个活跃会话的当前操作、单轮计时器与最近一条提示词
- **套餐限额与预警** —— 5 小时及每周额度进度条、重置倒计时、可配置阈值预警、每日与每周 Token 统计及 7 天柱状图
- **岛内直接完成权限审批** —— 支持允许（`Allow`）、始终允许（`Always allow`）与拒绝（`Deny`），点击会话即可打开对应项目
- **随时提问（`Ctrl+Alt+Space`）** —— 全局呼出 Ask Claude，直接复用本机 Claude Code 登录态（无需 API Key），支持附带窗口截图与拖入文件

<br />

<p align="center">
  <img src="docs/assets/agents.svg" width="860" alt="AI 智能体与 Codex 额度监控面板" />
</p>

<br />

### 文件暂存架与剪贴板

- **文件暂存架** —— 将文件或文件夹拖进灵动岛按引用暂存，随时拖出至任意应用、双击打开或直接发送给 Claude
- **剪贴板** —— 纯内存保留最近 20 条记录（文本、截图、文件）；截图（`Win+Shift+S`、`Print Screen`、ShareX、Greenshot）自动弹出预览，并自动跳过密码管理器

<br />

<p align="center">
  <img src="docs/assets/workspace.svg" width="860" alt="文件暂存架与纯内存剪贴板" />
</p>

<br />

---

<br />

## 内置插件市场，按需扩展

默认保持极简轻量，需要时通过 **设置 → 插件市场** 按需安装。支持在线浏览目录、一键全部更新与本地侧载 `.island-plugin.json` 安装包；每个插件均提供 SHA-256 校验、分步引导、实时连通性诊断与独立设置项。

<br />

| 分类 | 精选插件 |
| :--- | :--- |
| **效率** | **NavoPath 规划器**（直连 MCP 同步日程时间线与一键打卡）、**番茄钟**、**计时器**、**Obsidian 知识库**、**灵动速记**、**下班倒计时**、**Island Intelligence**、**课程表助手**、**UniScout** |
| **工具** | **Everything 极速搜索**、**AI 智能中枢**（Antigravity / Claude Code / Codex / ChatGPT）、**实时天气**、**VPN 代理监控**（Clash / Mihomo 测速与故障切换）、**行情监控**、**桌面毛玻璃**（原生高斯模糊）、**迷你街机**、**Live Sports** |
| **系统** | **环形状态栏**（iPhone Duo 风格电量、Wi-Fi 与信号组合圆环）、**丝滑切换**（悬停切换与拖动排序）、**Mac 灵动岛**（收起封面波形与摄像头/麦克风指示灯）、**节日灵动岛** |
| **媒体与社交** | **音乐背后的故事**（有据可查的歌曲/专辑/创作者故事与追问）、**Steam 动态**、**微信 · QQ 消息中枢** |

<br />

---

<br />

## 灵动岛胶囊，或纯黑刘海

随时在 **设置 → 外观** 中切换桌面形态：可选悬浮胶囊 **Windows Island**（经典极细边框、单色细边框、Aurora Glow、多组预设渐变或自定义双色光晕），或贴合顶部边缘的纯黑刘海 **Dynamic Island**；配合 **智能避让**、可选 **桌面毛玻璃** 模糊、全屏游戏与视频自动隐藏，以及系统托盘一键收入“黑洞”隐身。

<br />

<p align="center">
  <img src="docs/assets/styles.svg" width="860" alt="外观样式预设：经典胶囊、单色细边框、极光光晕与纯黑刘海" />
</p>

<br />

---

<br />

## 内置模块

| 模块 | 功能亮点 |
| :--- | :--- |
| **全屏搜索** | 按下 `Ctrl+Alt+F` 使用 Windows 离线 OCR 识别全屏文字（含图片与视频内文字），`Enter` / `Shift+Enter` 直接跳转鼠标至匹配位置 |
| **系统通知** | 镜像 WhatsApp、Teams、Outlook、Discord 等应用的 Windows 通知（需开启 Windows 开发者模式并启用稀疏包注册） |
| **时钟与日历** | 月历视图、周数显示、日期间隔计算，支持共用 NavoPath MCP 任务标记 |
| **喝水提醒** | 可自定义间隔的喝水倒计时、稍后提醒与可选桌面常驻倒计时气泡 |
| **GitHub** | 侧边气泡展示关注仓库的未关闭 Issue 数量与新 Issue 提醒（支持公开仓库、GitHub CLI 登录态或 Windows 凭据管理器） |
| **系统监控** | 任务管理器口径的 CPU、内存、GPU 与网络曲线，持续满载 30 秒主动预警 |
| **实时活动** | 音量条、充电与低电量提示、蓝牙及 TWS 真无线耳机电量弹窗，以及通过本地 HTTP API 接入的自定义事件 |
| **多语言** | 支持简体中文（`zh-CN`）、英语（`en`）与葡萄牙语（`pt-BR`），自动跟随系统语言 |

<br />

---

<br />

## 数据只留在你的电脑上

纯本地运行，隐私优先。

- **无需账号与遥测** —— 无任何统计分析、埋点追踪或后台上报
- **纯内存剪贴板** —— 剪贴板记录不落盘，并自动跳过密码管理器
- **离线全屏搜索** —— `Ctrl+Alt+F` 基于本地 Windows OCR 运行
- **仅本机回环接口** —— 本地 HTTP API 仅监听 `127.0.0.1:5199`

<br />

---

<br />

## 安装与快捷键

需要 **Windows 10 或 Windows 11 (x64)**（缺少 WebView2 时会自动安装）。前往 [GitHub Releases](https://github.com/shawn89890916/windows-dynamic-island/releases/latest) 下载：

- **`Dynamic.Island_<version>_x64-setup.exe`** —— 当前用户安装程序（无需管理员权限弹窗）
- **`Dynamic.Island_<version>_x64_en-US.msi`** —— 标准 MSI 安装包
- **`Dynamic.Island_<version>_x64-portable.zip`** —— 免安装便携压缩包

<br />

| 功能 | 默认快捷键 | 说明 |
| :--- | :--- | :--- |
| **Ask Claude** | `Ctrl+Alt+Space` | 冲突时回退为 `Ctrl+Shift+Space`；按 `Esc` 归还焦点 |
| **全屏搜索** | `Ctrl+Alt+F` | `Enter` / `Shift+Enter` 切换匹配项；`Esc` 清除高亮并关闭 |

所有内置模块与已安装插件的快捷键均可在 **设置 → 快捷键** 中自由修改。

<br />

---

<br />

## 生态集成与本地 API

### Claude Code 集成

前往 **设置 → 模块 → AI 智能体 → Claude Code 集成 → 启用**，程序会自动在 `~/.claude/settings.json` 写入 HTTP Hooks（实时状态）与状态栏桥接脚本（每次写入前自动备份，已有状态栏保持兼容）。重启已打开的 Claude Code 会话即可生效；权限确认 Hook 在岛内最长等待 10 分钟（其余 Hook 超时为 3 秒）。套餐限额在 CLI 中通过状态栏读取，IDE 场景则使用 `~/.claude/.credentials.json` 中的 OAuth Token 向官方 `/usage` 接口查询（仅发送至 `api.anthropic.com`）。

### NavoPath MCP 集成

三步配置 NavoPath 任务、时间线与日历标记同步，请参阅 [docs/navopath-integration.md](docs/navopath-integration.md)。

### 本地 HTTP API

默认监听 `http://127.0.0.1:5199`（可通过环境变量 `DYNAMIC_ISLAND_PORT` 修改端口）。

| 路由 | 说明 |
| :--- | :--- |
| `POST /notify` | 临时通知：自动展开并在 `duration`（默认 `5` 秒）后收起 |
| `POST /activity` | 持续实时活动：保持显示直到移除或到期；发送相同 `id` 可实时更新 |
| `DELETE /activity/{id}` | 移除指定实时活动 |
| `GET /status` | 获取当前活动与媒体状态（绝不暴露系统通知镜像内容） |
| `POST /claude/hook` | 接收原始 Claude Code Hook 负载（返回 `204`） |

可选 JSON 字段（至少提供 `title` 或 `progress`）：`id`、`title`、`subtitle`、`icon`（`bell`、`chat`、`mail`、`call`、`download`、`upload`、`timer`、`clock`、`calendar`、`check`、`error`、`warning`、`info`、`code`、`sync`、`heart`、`star`、`mic`、`camera`、`location`、`wifi`、`bluetooth`、`music`、`volume`、`battery`、`charging`、`headphones`、`folder` 或单个字符）、`color`（`#RRGGBB`）、`progress`（`0`–`1`）、`duration`（秒）、`priority`（`0`–`99`，默认 `50`）、`action`（`http(s)` 链接）、`style`（`"level"`）及 `expand`（`/notify` 默认 `true`）。

```sh
curl -X POST http://127.0.0.1:5199/notify \
  -H "Content-Type: application/json" \
  -d '{"title":"Deploy done","subtitle":"api v2.3 in production","icon":"check","color":"#30D158"}'
```

`examples/` 目录提供开箱即用的客户端示例：[PowerShell 模块](examples/powershell/DynamicIsland.psm1)（含 [演示脚本](examples/powershell/demo.ps1)）、[Python](examples/python/island.py) 与 [Node.js](examples/node/island.mjs)。

<br />

---

<br />

## 本地开发

环境要求：[Bun](https://bun.sh) 与 [Rust](https://rustup.rs)（版本固定于 `src-tauri/rust-toolchain.toml`）。

```sh
git clone https://github.com/shawn89890916/windows-dynamic-island.git
cd windows-dynamic-island
bun install
bun run app:dev      # 启动完整 Tauri 桌面端（支持热重载）
bun run app:build    # 构建安装包至 src-tauri/target/release/bundle/
```

如需在浏览器中使用模拟数据（`src/core/mock.ts`）快速调试界面，可运行 `bun run dev` 并访问 `http://localhost:1420`（附加 `#settings` 或 `#pip` 可分别预览设置窗口与置顶视频小窗）。

```text
src/
  core/        灵动岛状态、桥接层、设置、外观、国际化与插件 SDK
  modules/     内置功能模块（music, ai-agents, ask, find, notifications, activities,
               shelf, clipboard, github, hydration, monitor, clock, games, island-intelligence）
  locales/     多语言词条（en.json5, zh-CN.json5, pt-BR.json5）
  settings/    设置窗口与插件市场界面
  pip/         置顶 YouTube 视频悬浮小窗
plugins/       独立插件目录、使用指南、诊断与发布元数据
src-tauri/src/
  providers/   Windows 系统数据源与后台监听模块
  window.rs    透明点击穿透悬浮窗与悬停命中测试
  tray.rs      系统托盘菜单与“黑洞”隐藏切换
  pip.rs       置顶视频窗口管理
```

- **插件开发** —— 请参阅 [plugins/DEVELOPING.md](plugins/DEVELOPING.md)（`bun run plugins:build`）
- **新增语言** —— 复制 `src/locales/en.json5` 为 `src/locales/<code>.json5`，翻译词条并设置 `language.name`
- **发布版本** —— 执行 `bun run v patch && git push --follow-tags` 触发 [自动发布工作流](.github/workflows/release.yml)

<br />

---

<br />

## 致谢与开源协议

本项目基于 [HeyyCzer/windows-dynamic-island](https://github.com/HeyyCzer/windows-dynamic-island) 进行二次开发，原作者项目源自 [Vorssaint](https://vorssaint.com)。

基于 [GNU General Public License v3.0](LICENSE) 或更高版本开源。
