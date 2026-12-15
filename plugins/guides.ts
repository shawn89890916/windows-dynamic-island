import type { PluginGuide } from "../src/core/plugins/types";

export const PLUGIN_GUIDES: Record<string, PluginGuide> = {
	"com.island.island-prompter": {
		summary: "Prepare and present local scripts with smooth auto-scrolling or manual sentence-by-sentence prompting.",
		steps: [
			{ title: "Create or import a script", desc: "Paste your text or import a TXT or Markdown file. Markdown is converted to editable plain text." },
			{ title: "Choose a reading mode", desc: "Use automatic scrolling at a WPM/CPM pace, or advance sentence and paragraph by hand." },
			{ title: "Start presenting", desc: "Open the island prompt panel, adjust the pace, and optionally enable Focus Mode." },
		],
		features: ["Offline local scripts", "Remembered reading position", "Editable global keyboard shortcuts"],
	},
	"com.island.island-drop": {
		summary: "在同一局域网的 Windows 设备之间直接传文件。文件使用加密连接传输，双方核对连接码，接收方确认后才会开始。",
		prerequisites: ["两端均启用 Island Drop", "Windows 设备之间能够通过 IPv4 局域网互相访问"],
		steps: [
			{ title: "允许接收", desc: "在接收方的插件设置里开启接收，并选择局域网可见性或仅信任的设备。" },
			{ title: "选择文件与设备", desc: "拖入文件，或点击添加文件，然后点选附近设备。" },
			{ title: "核对连接码", desc: "确认两端显示的连接码相同后，发送方确认连接码，接收方点击接收。" },
		],
		features: ["多个文件流式加密传输", "手动确认接收，可中途取消", "可信设备管理、下载位置和传输记录"],
		faq: [
			{ q: "为什么找不到设备？", a: "检查对方是否可见、是否允许接收，以及当前 Wi-Fi 是否启用了设备隔离。也请检查 Windows 防火墙是否允许专用网络上的 Island 局域网通信。" },
		],
	},
	"com.island.mini-games": {
		summary: "从插件市场单独安装的离线小游戏合集，游戏时间与访问限制由全局童锁设置统一管理。",
		steps: [
			{ title: "从插件市场安装", desc: "在插件市场安装并启用 Mini Games。未安装时，游戏面板不会加载到灵动岛。" },
			{ title: "选择游戏并开始", desc: "打开 Mini Games 面板，选择游戏后点击 Start；游戏期间灵动岛会保持展开。" },
			{ title: "配置童锁", desc: "在插件市场打开 Mini Games 的设置，可管理每日额度、允许时段、PIN 与专注期间的限制。" },
		],
		features: ["离线运行的六款轻量小游戏", "可切换、暂停、重新开始并保存最高分", "遵守全局游戏时长限制及 Pomodoro 专注规则"],
	},
	"com.island.status-ring": {
		summary: "在黑色圆环中心显示状态图标，彩色刻度随 Wi-Fi 信号或电池电量更新。",
		prerequisites: ["支持环形状态栏的 Windows 版灵动岛"],
		steps: [
			{ title: "安装并启用", desc: "在插件市场安装环形状态栏。" },
			{ title: "查看组合状态", desc: "环形同时显示电量、Wi-Fi 连接和蜂窝信号；点击任务栏上的圆环可打开详细状态页。" },
			{
				title: "选择位置",
				desc: "灵动岛模式在主岛右侧显示小球，刘海屏样式展开后显示。任务栏模式在主任务栏旁置顶，全屏时隐藏。",
			},
		],
	},
	"com.island.festive-island": {
		summary: "为主岛与分岛叠加轻量节日装饰，支持农历节日与生肖自动识别。",
		steps: [
			{ title: "安装并启用", desc: "从插件市场安装节日灵动岛并启用；卸载或停用后会移除节日覆盖层。" },
			{ title: "选择节日与日期", desc: "可使用自动切换，也可以固定主题或设置自定义生效日期范围。春节和中秋节使用农历日期，春节生肖按农历年份更新。" },
			{ title: "微调效果", desc: "分别控制装饰、动态效果、粒子数量、动画速度和节日背景配色，并在配置页即时预览。" },
		],
		features: ["圣诞、春节、元旦、中秋和万圣节五套独立 SVG 皮肤", "覆盖主岛与分岛，跟随刘海、胶囊和 Mac 紧凑形态", "支持系统减少动态效果偏好"],
	},
	"com.island.smooth-tabs": {
		summary: "为整排功能图标和九宫格提供悬停切换与连续滑动选中框。",
		prerequisites: ["灵动岛 v0.5.42 或更新版本"],
		steps: [
			{ title: "安装并启用", desc: "在插件市场安装“丝滑切换”并保持启用，无需替换图标或重新配置模块。" },
			{ title: "悬停切换", desc: "展开灵动岛，将鼠标移到功能图标或九宫格上；默认停留 60 毫秒打开面板。齿轮仍需点击。" },
			{ title: "调整或恢复", desc: "在插件配置中调整等待和动画时长；停用或卸载后恢复点击切换。" },
		],
		features: ["选中框连续滑动，快速反向时追随最新目标", "拖动排序期间暂停悬停", "兼容顶部和底部图标栏，遵循减少动态效果偏好"],
		faq: [{ q: "安装后没有效果？", a: "请确认主程序至少为 v0.5.42 且插件已启用；旧版缺少导航扩展接口。" }],
	},
	"com.island.music-story": {
		summary: "跟随灵动岛当前播放的歌曲，整理有原文依据的歌曲、专辑与创作者故事；支持续读、追问和打开来源。",
		summaryKey: "marketplace.widgets.pluginExtras.musicStoryGuide.summary",
		prerequisites: [
			"Windows 播放器或浏览器正在向系统媒体控制提供歌曲标题与歌手信息",
			"可用的 DeepSeek API Key；检索和模型生成可能分别产生费用",
		],
		prerequisiteKeys: [
			"marketplace.widgets.pluginExtras.musicStoryGuide.prerequisiteMedia",
			"marketplace.widgets.pluginExtras.musicStoryGuide.prerequisiteKey",
		],
		steps: [
			{
				title: "配置 DeepSeek 接口",
				titleKey: "marketplace.widgets.pluginExtras.musicStoryGuide.step1Title",
				desc: "在设置中心“插件市场 → 已安装”中打开本插件配置，填写 API 基础地址、模型名称和个人 API Key。默认地址为 https://api.deepseek.com，默认模型为 deepseek-flash。",
				descKey: "marketplace.widgets.pluginExtras.musicStoryGuide.step1Desc",
				tip: "请求会向配置的接口发送曲名、艺人、专辑、追问和检索到的网页资料。请使用可信接口并留意服务商的计费规则。",
				tipKey: "marketplace.widgets.pluginExtras.musicStoryGuide.step1Tip",
			},
			{
				title: "播放音乐并选择阅读入口",
				titleKey: "marketplace.widgets.pluginExtras.musicStoryGuide.step2Title",
				desc: "在 Apple Music 或浏览器播放音乐后打开插件，可切换“歌曲”“专辑”“创作者”三个入口。播放器支持上一首、播放/暂停、下一首和收起。",
				descKey: "marketplace.widgets.pluginExtras.musicStoryGuide.step2Desc",
			},
			{
				title: "生成、追问与查看来源",
				titleKey: "marketplace.widgets.pluginExtras.musicStoryGuide.step3Title",
				desc: "点击“展开故事”生成首篇；之后可“继续”寻找新资料，也可以输入具体问题。展开“来源”并点击条目，可打开原始网页。",
				descKey: "marketplace.widgets.pluginExtras.musicStoryGuide.step3Desc",
				tip: "新歌自动生成默认关闭。开启后，播放稳定 8 秒会自动发起检索与生成。",
				tipKey: "marketplace.widgets.pluginExtras.musicStoryGuide.step3Tip",
			},
		],
		features: [
			"从系统当前媒体会话读取歌名、艺人、专辑、封面与播放控制",
			"先搜索网页资料，再核验原文摘录、生成正文并复核引用",
			"支持段落加粗、正文选中复制、本地长期缓存、续读去重和针对性追问",
		],
		faq: [
			{
				q: "没有显示当前歌曲怎么办？",
				qKey: "marketplace.widgets.pluginExtras.musicStoryGuide.faq1Question",
				a: "请确认播放器正在向 Windows 系统媒体控制提供标题和艺人信息；切歌后稍等片刻，或重新展开灵动岛。",
				aKey: "marketplace.widgets.pluginExtras.musicStoryGuide.faq1Answer",
			},
			{
				q: "API Key 如何保存？",
				qKey: "marketplace.widgets.pluginExtras.musicStoryGuide.faq2Question",
				a: "Windows 版将密钥保存在系统凭据管理器。插件请求会将曲目信息、问题与检索资料发送至你填写的接口。",
				aKey: "marketplace.widgets.pluginExtras.musicStoryGuide.faq2Answer",
			},
		],
	},
	"com.island.everything": {
		summary: "直连本地 Voidtools Everything 原生 HTTP 服务，实现毫秒级全盘极速秒搜，支持键盘导航与一键定位。",
		prerequisites: [
			"Windows 电脑已安装 Everything 桌面客户端 (1.4 或 1.5a 均可)",
			"Everything 正在后台保持运行（任务栏通知区可见图标）",
		],
		steps: [
			{
				title: "打开 Everything 选项设置",
				desc: "在 Everything 主界面顶部菜单栏点击「工具 (Tools)」→「选项 (Options)」，或直接使用全局快捷键 Ctrl + P。",
			},
			{
				title: "启用 HTTP 服务器",
				desc: "在左侧分类导航树中点击「HTTP 服务器 (HTTP Server)」，并在右侧顶部勾选「启用 HTTP 服务器 (Enable HTTP server)」。",
				tip: "建议将端口保持为默认的 8080。若 8080 端口已被其他服务占用，可自定义端口并在上方配置项中同步修改。",
			},
			{
				title: "配置认证信息 (可选)",
				desc: "本地个人使用建议留空「用户名」与「密码」，点击底部「应用」并「确定」即可生效。",
				tip: "无需重启软件，HTTP 服务会在勾选后毫秒级内自动在后台监听启动。",
			},
			{
				title: "在灵动岛极速全盘秒搜",
				desc: "点击灵动岛上的 Everything 搜索栏，输入文件名即可全盘秒出结果。使用键盘 ↑ / ↓ 方向键选择，按 Enter 回车键直接运行打开，按 Ctrl+Enter 在文件夹中精准高亮定位。",
			},
		],
		features: [
			"全盘毫秒级闪电响应，超低内存开销",
			"支持拼音首字母搜索与通配符 (*, ?)",
			"文件与文件夹专属多彩类型图标高亮",
			"支持在 Windows 资源管理器中一键定位选中文件",
		],
		faq: [
			{
				q: "为什么显示无法连接 Everything HTTP 服务？",
				a: "请确认 Everything 客户端正在后台运行，并且已在「工具 → 选项 → HTTP 服务器」中勾选了「启用 HTTP 服务器」。",
			},
			{
				q: "如果端口 8080 被占用怎么办？",
				a: "可以在 Everything 中修改为 8088、9000 等其他空闲端口，并在上方的「Everything HTTP 服务端口」输入框填入相同端口即可。",
			},
		],
	},

	"com.island.navopath": {
		summary: "直连 NavoPath 个人 AI 规划器官方 MCP (Model Context Protocol) 接口，全自动拉取日程、待办与时间线任务。",
		prerequisites: ["拥有 NavoPath 规划器平台账号并获取个人专属 MCP 授权 Token"],
		steps: [
			{
				title: "获取 NavoPath MCP 凭证",
				desc: "登录 NavoPath 规划器平台，前往「设置 → 日历与集成 → MCP」页面（旧版位于「高级」下），按设备名称生成个人访问令牌，并立即复制完整的 nvp_... 内容（原文只显示一次）。",
				link: { url: "https://navopath-planner.vercel.app", label: "访问 NavoPath 官方平台" },
			},
			{
				title: "填写自己的凭据并测试连接",
				desc: "将复制的 Token 粘贴到上方「NavoPath MCP 凭证」输入框中。默认服务端点预置为官方 Cloudflare Worker Streamable HTTP 接口，无需修改。",
				tip: "每位用户使用自己的令牌。配置会自动保存，点击「测试连接」确认成功；时钟与日历会自动复用这份配置。",
			},
			{
				title: "即时打卡与日程追踪",
				desc: "灵动岛显示真实待办与项目统计。时钟与日历根据任务排期、计划日期和截止日期显示圆点，点击日期查看当天任务。点击任务左侧圆圈标记完成，输入框可添加待办。",
			},
		],
		features: [
			"基于 MCP 的真实数据读取与任务操作，显示时每分钟刷新并支持手动重试",
			"项目分类、未完成待办数与总完成数统计看板",
			"灵动岛内一键打卡完成与极速创建新待办",
		],
		faq: [
			{
				q: "提示 Token 无效或 MCP 连接失败？",
				a: "请检查 Token 格式是否以 nvp_ 开头，并确认令牌来自服务地址对应的 NavoPath 账号。新账号使用 connect.navopath.com，旧地址不自动更换。",
			},
		],
	},

	"com.island.obsidian": {
		summary: "通过 Obsidian 官方深度协议直连个人 Markdown 本地知识库，支持日记秒打卡、灵感闪念追加与历史笔记检索。",
		prerequisites: [
			"Windows 电脑已安装 Obsidian 客户端 (可在 obsidian.md 免费下载)",
			"本地已创建或打开至少一个 Markdown 知识库仓库",
		],
		steps: [
			{
				title: "选择知识库路径",
				desc: "填写实际知识库文件夹的绝对路径，名称会从路径自动提取。最近笔记共用 Everything 插件的索引端口。",
			},
			{
				title: "设置每日日记目录",
				desc: "日记目录填写相对文件夹，留空使用仓库根目录。命名默认 YYYY-MM-DD，也支持 YYYY年MM月DD日、YYYY/MM/DD；请与 Obsidian 的日记设置保持一致。",
			},
			{
				title: "灵动岛沉浸式记录",
				desc: "点击「今日日记」打开按目录和格式确定的文件。闪念速记会创建独立笔记，标签会写入内容；连接诊断只检查索引与命名，不会创建日记。",
			},
		],
		features: [
			"通过官方 obsidian:// 深度协议通信，零后台常驻进程，零额外内存开销",
			"每日日记一键打开与自动补全当日日期",
			"闪念与标签创建为独立笔记",
			"配合 Everything 插件可毫秒级秒搜库内历史笔记",
		],
		faq: [
			{
				q: "点击按钮没有任何反应？",
				a: "请确保已安装 Obsidian 官方客户端。Obsidian 在安装时会自动注册系统 obsidian:// 协议处理程序。",
			},
		],
	},

	"com.island.steam-friends": {
		summary: "直连 Valve Steam 官方 Web API，实时捕获在线好友动态，当好友启动联机游戏时及时在灵动岛弹出提醒。",
		prerequisites: ["拥有 Steam 账号，个人资料与游戏详情设置为「公开」", "在 Steam 开发者平台申请专属免费 Web API Key"],
		steps: [
			{
				title: "申请 Steam Web API Key",
				desc: "在浏览器登录 Steam 并访问 Web API Key 申请页面。域名处随意填写（例如 localhost），勾选同意后生成 32 位专属密钥。",
				link: { url: "https://steamcommunity.com/dev/apikey", label: "申请 Steam Web API Key" },
			},
			{
				title: "获取个人 SteamID64",
				desc: "SteamID64 是一串 17 位纯数字（通常以 7656119... 开头）。可在 Steam 个人主页 URL 中查看，或在 SteamID 查询工具输入昵称查找。",
				link: { url: "https://steamid.io", label: "在线查询 SteamID64" },
			},
			{
				title: "将隐私设置为公开",
				desc: "在 Steam 客户端点击「个人资料」→「编辑个人资料」→「隐私设置」，确保「我的个人资料」和「游戏详情」均设为「公开」。",
			},
		],
		features: [
			"直观展示好友当前在线、忙碌、游戏中与离线状态",
			"实时显示好友正在游玩的游戏封面与名称",
			"好友上线开黑自动在胶囊栏弹出动态通知",
		],
	},

	"com.island.weather": {
		summary: "基于全球领先的 Open-Meteo 开源气象库与逆地理编码，实时显示气温、体感、3 日预报，并在强降雨/暴雪/雷暴/大风时主动在灵动岛展开预警卡片。",
		prerequisites: ["设备正常联网即可，100% 永久免费，完全无需注册或购买任何付费 API Key"],
		steps: [
			{
				title: "设置所在城市",
				desc: "在上方输入框填入你所在的城市拼音或英文全拼（例如：Beijing, Shanghai, Shenzhen, Guangzhou, Hangzhou, Chengdu, Tokyo, London 等）。",
			},
			{
				title: "选择温标与预警选项",
				desc: "可选择摄氏度 (°C) 或华氏度 (°F)。开启恶劣天气预警后，后台每 15 分钟轮询一次，命中雷暴、暴雨、暴雪或大风时自动弹出预警卡片（同一预警每小时冷却一次）。",
			},
		],
		features: [
			"高精度实时气温、天气图符与体感温度",
			"收起态胶囊可选显示当前城市与实时气温",
			"雷暴/暴雨/暴雪/大风在灵动岛自动展开红/橙/黄预警卡片",
		],
	},

	"com.island.crypto-ticker": {
		summary: "直连币安 (Binance) 现货公开行情接口（支持备用镜像域名自动回退），实时跟踪自选加密货币 USDT 交易对价格与 24h 涨跌幅。",
		prerequisites: ["设备正常联网并可访问 Binance 公开行情接口，无需账号或 Token"],
		steps: [
			{
				title: "自定义关注币种",
				desc: "在上方「监控币种」中填入关注的币种代码，以半角逗号分隔（如 BTC, ETH, SOL, BNB, DOGE）。仅支持 USDT 现货交易对。",
				tip: "输入代码会自动转换为 USDT 交易对并实时拉取最新价格与 24h 涨跌幅。",
			},
			{
				title: "设置波动阈值弹窗",
				desc: "当某币种 24h 涨跌幅达到设定的百分比阈值（默认 5%，填 0 关闭）时，后台轮询将在灵动岛弹出红/绿行情提醒卡片。",
			},
		],
		features: [
			"主备域名自动切换，提升实时行情可达性",
			"24h 涨跌幅百分比与最高/最低价实时看板",
			"达到涨跌幅阈值时在灵动岛主动弹出波动提醒",
		],
	},

	"com.island.vpn": {
		summary: "本机控制器节点列表、定时测速、真实节点切换及指定候选节点故障切换。",
		prerequisites: [
			"电脑已运行 UniClash、Clash Verge 或 Clash for Windows 客户端",
			"在客户端启用 External Controller，例如 127.0.0.1:9090；混合代理端口不能用于控制节点",
		],
		steps: [
			{
				title: "检查代理客户端端口",
				desc: "在代理客户端启用 External Controller 并监听 127.0.0.1。记录控制地址与 Secret；不要填写 7890、8993 等混合代理端口。",
			},
			{
				title: "填入端口配置",
				desc: "填写完整控制地址与 Secret，点击测试验证。选择包含实际节点的手动策略组，列表显示本轮最快的几个节点，点击节点名称切换。",
			},
			{
				title: "选择分流模式",
				desc: "默认每轮完成后等待 60 秒再测速，可修改间隔、超时及展示数量。勾选候选节点后开启自动切换；仅当前节点本轮失败时切换到可用候选，不会为了更低延迟反复换节点，直连模式不触发。",
			},
		],
		features: [
			"最快节点与当前节点延迟",
			"节点、规则/全局/直连模式实际切换并回读确认",
			"超时提示、可调测速间隔及指定候选节点故障切换",
		],
	},

	"com.island.pomodoro": {
		summary: "科学高效的番茄工作法计时器，胶囊栏常驻倒计时进度，并在休息时智能提醒，后台持续精准同步。",
		steps: [
			{
				title: "设置专注与休息时长",
				desc: "在上方自定义你的「专注时长」（经典番茄钟为 25 分钟）与「休息时长」（通常为 5 分钟）。",
			},
			{
				title: "启用自动轮转",
				desc: "勾选「专注结束后自动开始休息」，一个专注周期结束后会自动开启休息倒计时，帮助劳逸结合。",
			},
			{
				title: "灵动岛胶囊常驻与提醒",
				desc: "在灵动岛展开后点击「开始专注」，胶囊栏将常驻显示剩余时间与彩色进度环。无论鼠标移开或切换到其他窗口，后台高精度计时器始终精准运行，计时结束时自动弹出动态岛提醒与轻柔提示音。",
			},
		],
		features: [
			"胶囊栏常驻高灵动微型倒计时与环形进度条",
			"后台常驻秒级精准计时，切换窗口不丢秒",
			"专注与休息状态自适应双色主题动效",
		],
	},

	"com.island.work-countdown": {
		summary: "打工人专属摸鱼神器：直观显示距离今日下班与周末的倒计时刻，自动计算今日进度百分比。",
		steps: [
			{
				title: "设定工作作息时间",
				desc: "在上方分别填入你的每日「上班时间」（如 09:00）与「下班时间」（如 18:00）。",
			},
			{
				title: "开启周末倒计时",
				desc: "勾选「周五下午展示周末倒计时」，每逢周五下午灵动岛会自动切换为充满期待的周末大倒计时模式！",
			},
		],
		features: ["实时计算今日工时消耗百分比进度条", "距离下班剩余小时与分钟倒数", "周五下午自动激活周末狂欢倒计时"],
	},

	"com.island.quick-memo": {
		summary: "轻量本地便签与待办清单，支持 Markdown 行内渲染、标签高亮与一键导出 .md 文件。",
		steps: [
			{
				title: "快速记录与 Markdown 排版",
				desc: "展开灵动岛点击输入框，支持 **加粗**、*斜体*、`行内代码`、#标签 与 [链接](https://...) 语法，按回车立即保存。",
			},
			{
				title: "一键导出 Markdown 清单",
				desc: "点击顶部「导出」按钮，可将全部便签导出为标准 `- [ ] / - [x]` 格式 `.md` 文件并同步复制到剪贴板。",
			},
		],
		features: [
			"支持粗体、斜体、代码、标签与安全外链的轻量 Markdown 渲染",
			"字体大小支持标准 (13px) 与大号 (15px) 随心切换",
			"支持一键导出标准 Markdown 文档并复制到剪贴板",
		],
	},

	"com.island.ai-hub": {
		summary: "聚合监控 Antigravity、Claude Code、Codex 与 ChatGPT 会话状态与 Token 消耗，支持岛内直达及复制提示词并唤起客户端。",
		steps: [
			{
				title: "选择默认聚焦智能体",
				desc: "在上方配置项选择常用智能体（Antigravity、Claude Code、Codex 或 ChatGPT）。在面板中可点击「岛内详情」直接切换至内置原生模块。",
			},
			{
				title: "复制提示词并唤起客户端",
				desc: "在底部输入框填写指令并点击「复制并唤起」，插件会将文本写入系统剪贴板并打开对应客户端协议（因桌面客户端无通用外部注入接口，需自行粘贴发送）。",
			},
		],
		features: [
			"真实读取 Antigravity、Claude Code 与 Codex 本地会话状态与 Token 统计",
			"支持一键切换至灵动岛内置对应 Agent 详情面板",
			"支持复制提示词并快速唤起对应桌面客户端",
		],
	},

	"com.island.im-notifications": {
		summary: "接入 Windows 系统通知中心与本地进程检测，聚合微信（4.0+ 开启系统通知）与 QQNT 消息并弹出品牌色卡片，支持真免打扰与复制跳转回复。",
		prerequisites: [
			"在 Windows「开发者设置」开启开发者模式并授予灵动岛系统通知读取权限",
			"在微信（4.0+）/ QQNT 设置中开启「使用系统通知」或桌面 Toast 提醒（老版自绘弹窗无法被系统捕获）",
		],
		steps: [
			{
				title: "完成通知授权与默认应用设置",
				desc: "若面板提示未授权，点击面板内一键注册按钮或前往系统隐私设置开启通知读取权限；在上方选择默认快捷回复跳转目标。",
			},
			{
				title: "真免打扰与复制跳转回复",
				desc: "开启「专注免打扰」后新消息仅写入面板历史，不再弹出灵动岛打扰；输入回复或点击预设短语将内容复制到剪贴板并唤起对应客户端窗口。",
			},
		],
		features: [
			"真实检测 WeChat / QQ / TIM 桌面进程在线状态",
			"接入 Windows 系统通知流，区分微信绿与 QQ 蓝专属弹窗",
			"支持点击消息直达窗口、真实免打扰与快捷短语复制跳转",
		],
	},
};
