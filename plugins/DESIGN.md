# 灵动岛插件设计规范 · UI baseline v1

这份规范适用于宿主插件和社区插件。它不变更 SDK v1、现有设置或市场发布流程。参考 [Apple Live Activities](https://developer.apple.com/design/human-interface-guidelines/live-activities) 的「扫一眼能懂」原则，不照搬 iPhone 的尺寸，也不强制所有插件长得一样。

## 从内容决定布局

不要给所有插件套同一张卡片。先确定用户扫一眼要获取什么，再选信息层级：

| 类型 | 第一眼应该看到 | 其余信息怎么放 |
| --- | --- | --- |
| 计时 / 测量 | 一个粗体、等宽数字（`tabular-nums`）的主读数与紧邻的主操作 | 短标签说明阶段或状态。次要操作靠近读数或收纳进设置；不堆辅助说明。参考：番茄钟、喝水提醒、下班倒计时。 |
| 列表 / 输入 | 列表内容，或当前要输入/录入的输入框 | 一条一条排，用单线（`1px var(--hairline)`）或留白弱分割，**不给每一行套卡片**。勾选、编辑、删除等行内实用操作保持可点、左/右对齐，长列表在内容区内纵向滚动。参考：灵动速记。 |
| 多项状态 / 数据 | 当前状态，以及用户靠它做决定的关键指标 | 把相关数据分组、共享左边缘或基线对齐，可同时展示多组关键值。不为了表面「极简」删掉模型、额度、重置时间或班次等决策信息；状态颜色只作小标记或点缀，不整块涂色。参考：Codex、下班倒计时指标区。 |

### 视觉、对齐与交互细则

- **默认按钮无描边**：面板内默认按钮与次级操作使用轻量底色（如 `rgba(255, 255, 255, 0.1)`）、`UI.Buttons.TextButton` 或 `UI.Buttons.IconButton`，不加外框或内阴影描边；主操作使用实心强调色配高对比文字，同样无描边。注意宿主 `UI.Buttons.Button` 默认的 `soft` 变体是为设置页设计的（带 `1px var(--hairline)` 内阴影），在灵动岛面板内应使用 `variant="primary"`、`TextButton`、`IconButton`，或去掉描边的自定义面板按钮；描边只留给输入框与 `:focus-visible` 键盘焦点环。
- **统一对齐与留白**：标题、主读数和首列指标共享一条内容左边缘；同一行的主数字与辅助时间范围对齐文字基线；指标在窄屏可折行，但标签和首行数值不要上下跳位；列表各行的勾选框、正文与行内图标分别对齐。
- **让内容适应宿主**。主读数和操作优先保留，窄处换行或重排。用 `min-width: 0` 和 `overflow-wrap: anywhere` 处理长标识符，给可滚动列表留出焦点环空间。
- **文案只写有用的**：面板不是说明书。标题、读数、状态、动作各说一次；标题已经交代的内容不再加一行副标题。每组数字只给一个短标签或单位。空状态只给一句短提示；出错时说明原因和下一步，需要首次配置时提示去哪设置。背景介绍与详细参数放设置页或文档，**不要给正常、加载或空状态配解释性小字**。
- **优先复用宿主动效与图标**：优先复用 `sdk.Motion`（`motion`、`AnimatePresence`）做轻量状态过渡，并尊重 `prefers-reduced-motion`；静态标签不加 hover 弹跳，不模仿按钮。仅图标按钮必须提供可访问名称（`aria-label`）。
- **克制后台与状态**：默认展开可用，背景安静。只有用户开启的持续活动或确实需要注意的事件，才通过 `Activity.setPluginActivity` 暴露紧凑状态或提醒；不要在空闲、启动或设置恢复时自动展开。数据插件需区分未配置、加载中、无数据与失败（刷新失败尽量保留上次有效数据）；工具/动作插件无需伪造这些状态。

## Windows v0.9.84 的展开尺寸

以下规则适用于正式版普通展开面板。当前 main 的旧版宿主仍会读取 `expandedSize`。v0.9.84 已将它标为弃用，示例仅为旧宿主保留此字段。不要用清单锁定布局，也不要把面板外宽当成可用正文宽度。

| 内容档位 | 请求宽度 × 回退高度 | 示例 |
| --- | --- | --- |
| 紧凑 | 480 × 220 px | 下班倒计时、速记摘要 |
| 标准 | 560 × 300 px | 未单独映射的社区插件，包括两个示例 |
| 宽敞 | 640 × 380 px | 有记录时的速记全部列表 |

- **自适应默认关闭**。普通展开宽度取全局设置，默认 600 px，最小 320 px。关闭时模块独立宽高均不生效。
- **开启自适应**后，自动宽度取请求宽度与全局宽度的较小值，最低 320 px。全局上限为 600 px 时，宽敞档只显示到 600 px。常规外壳每侧留白 16 px，320 px 面板通常只剩 288 px 正文，导航、缩放和视口还会影响可用空间。
- **自动高度**按正文、导航和上下留白实测，最低 116 px，上限为 380 px 乘展开高度比例。未测量或根节点使用 `data-panel-fill` / `h-full` 时按档位回退高度乘比例。短内容优先自然测高，长列表限制高度并允许纵向滚动。
- **按模块设置**仅在自适应开启时可用。宽、高可分别设为自动或自定义。自定义值优先于对应轴的自动计算，自定义宽度可超过全局自动上限，自定义高度固定。设置页按模块默认档位计算下限，宽为 `max(320, round(默认宽 × 0.625))`，高为 `max(144, round(默认高 × 0.5))`，上限取屏幕可用尺寸。速记按宽敞档计算下限，故 320 px 压测应调全局宽度。最终外壳仍受视口限制。

核对正式版源码：[档位](https://github.com/shawn89890916/windows-dynamic-island/blob/v0.9.84/src/components/island/panelPresets.ts)、[模块覆盖](https://github.com/shawn89890916/windows-dynamic-island/blob/v0.9.84/src/core/moduleSizes.ts)、[设置页](https://github.com/shawn89890916/windows-dynamic-island/blob/v0.9.84/src/settings/pages/ModuleSizesPage.tsx)、[测高](https://github.com/shawn89890916/windows-dynamic-island/blob/v0.9.84/src/components/island/ExpandedPanelLayout.tsx)。

## 宿主与插件分工

| 责任方 | 具体负责内容 |
| --- | --- |
| **宿主负责** | 1. 灵动岛黑底（`--island`）、玻璃/流光边框、圆角、外层留白（`.island-panel-shell`）、Tab 栏、启动器与面板溢出滚动容器。<br>2. 主题 CSS 变量：`--island`（`#000000`）、`--text`（`#f5f5f7`）、`--text-dim`（`rgba(245,245,247,0.56)`）、`--text-faint`（`rgba(245,245,247,0.32)`）、`--hairline`（`rgba(255,255,255,0.07)`）、`--card`（`rgba(255,255,255,0.055)`）、`--accent`（`#a0a4ff`）。<br>3. 系统无衬线字体栈、`tabular-nums`（`tnum`）、微滚动条及 `<button>` 基础重置。<br>4. SDK v1（`globalThis.__ISLAND_PLUGIN_SDK__`）：`React`、`JSX`、`Motion`、`UI`（`Buttons`、`Cards`、`Forms`、`Text`、`Toggle`、`AgentCard`、`UsageChart`）、`I18n`（`useT`、`useLocale`）、`Island`（`useIsland`、`keepOpen`）、`Settings`、`Bridge`、`Activity`、`Events`、`setIslandStatusRing`。<br>5. 基于 `manifest.settings` 自动生成设置页，以及安装确认、SHA-256 校验与插件加载/卸载生命周期。 |
| **插件提供** | 1. 合规包结构：`formatVersion: 1`、`manifest`（`sdkVersion: 1`、反向域名小写 `id`、`MAJOR.MINOR.PATCH` `version`、作者名与 GitHub URL、`category`、`icon`、可选的旧版 `expandedSize`、必要 `permissions`、可选 `settings`）、`code` 与 `css`。<br>2. 模块导出：`Panel`（必选），按需导出 `Background`、`Configure`、`diagnose`、`dispose`，并通过 `sdk.registerPlugin(id, version, module)` 注册。<br>3. 作用域 `css`：**宿主不会对社区插件源码重新编译 Tailwind 工具类**。插件必须自带带专属前缀的 `css`（消费宿主 CSS 变量）或完全使用 `sdk.UI.*`；禁用 `*`、`body`、`button` 等全局选择器，不捆绑 React。<br>4. 双语（中/英）文案、`320 px` 窄面板适配、空/长文案/错误状态、`data-no-drag`、输入框焦点边界（`keepOpen` + `Bridge.command("focus_island")` + `stopPropagation`）、可见 `:focus-visible` 环及定时器/监听器清理；不硬编码任何凭据或密钥。 |

## 提交前逐项验证清单

> 重要：市场包的格式检查与 SHA-256 校验通过，只说明包结构合法且未被篡改，**不等于视觉、布局、双语和键盘验收通过**。

- [ ] **包结构与安全**：导出 `.island-plugin.json`（`formatVersion: 1`、`sdkVersion: 1`、`code` < 4 MiB、`css` < 2 MiB、总包 < 8 MiB），`id` 为反向域名小写，`version` 为 `X.Y.Z`，无捆绑 React，无硬编码密钥，未改 SDK 接口或市场校验器。
- [ ] **样式隔离**：所有自定义 CSS 类名带插件前缀，复用了宿主 `--text` / `--text-dim` / `--hairline` / 系统字体 / `tnum`，未污染宿主或其他插件样式。
- [ ] **信息层级与风格**：符合计时 / 列表 / 状态三选一主层级，没有强行套统一卡片；**默认按钮无描边**；标题、主数值与首列对齐；没有重复标题、多余副标题或正常状态下的解释性小字。
- [ ] **双语与尺寸边界**：在中文（`zh-CN`）与英文（`en`）下，同时实测默认 600 px、480/560/640 px 档位、模块独立宽高和 320 px 全局窄面板：无横向溢出（`scrollWidth <= clientWidth`）、无文本裁切、无重叠遮挡、内容定高且底部无大块空黑底。
- [ ] **极限内容与状态**：实测超长文案（含无空格长英文/长数字，确认折行或省略有效）、空状态（简洁明确）、以及按类型所需的未配置/加载/失败恢复状态；无后台任务时不占后台、不冒空闲气泡。
- [ ] **键盘与无障碍**：面板根节点带 `data-no-drag`；仅用键盘 `Tab` / `Shift+Tab` 可顺序到达全部交互控件且焦点环清晰可见；`Enter` / `Space` 可触发主次操作；仅图标按钮具有明确 `aria-label`；若有输入框，聚焦时面板保持展开且输入不触发宿主快捷键。
- [ ] **真实宿主加载与证据**：先用构建脚本生成 `.island-plugin.json` 与 SHA-256，再通过宿主真实 `loadPlugin` / 预览环境或 Windows 客户端导入跑通上述全部检查；交付时附上截图，并明确列出**哪些已实测、哪些尚未在 Windows 客户端实测**。

## 可直接复制给 AI 的生成指令

复制下方整段指令给 AI，替换尖括号内的需求描述即可一次生成可打包、符合灵动岛规范的插件源码与构建脚本：

```text
请为「Windows 灵动岛（Windows Dynamic Island）」生成一个符合 UI baseline v1 规范的 SDK v1 插件，支持一键打包为可导入安装的 `.island-plugin.json`。

需求信息：
- 插件功能：<一句话描述功能与核心交互>
- 插件类型：<三选一：计时/测量类 | 列表/输入类 | 状态/多项指标类>
- 插件 ID：<反向域名小写，例如 com.yourname.plugin-slug>
- 作者信息：<你的名字> / <https://github.com/你的GitHub账号>

硬性技术与规范要求：
1. 参考仓库中的 `plugins/DESIGN.md` 与 `examples/plugin-ui/build.mjs`：
   - 使用 Node ESM 构建脚本输出 `formatVersion: 1`、`manifest.sdkVersion: 1` 的 `<plugin-id>.island-plugin.json` 到 `plugins/dist/`，并打印 SHA-256。
   - 代码通过 `globalThis.__ISLAND_PLUGIN_SDK__`（`sdk.React`、`sdk.Motion`、`sdk.UI`、`sdk.I18n`、`sdk.Island`、`sdk.Bridge`、`sdk.registerPlugin`）运行；禁止捆绑 React，禁止导入宿主私有模块，禁止修改 SDK 接口、市场校验器或其它插件。
   - 宿主不会对社区包编译 Tailwind：所有自定义布局 class 必须在包内 `css` 字段提供，全部加上唯一插件前缀，并复用宿主 CSS 变量（`--island`、`--text`、`--text-dim`、`--text-faint`、`--hairline`、`--card`、`--accent`）和系统无衬线字体 + `tabular-nums`。
2. 信息层级与视觉风格（禁止套用通用卡片）：
   - 计时/测量类：突出粗体等宽大读数与紧邻主操作；
   - 列表/输入类：突出内容与行内操作，用 `1px var(--hairline)` 弱分割或留白，禁止每行套卡片；
   - 状态/指标类：突出当前状态与决策指标，分组左对齐/基线对齐，状态色仅作小标记。
   - 默认按钮与次级按钮**无描边**（使用 `sdk.UI.Buttons.TextButton`、`IconButton`、或无 `box-shadow`/边框的半透明底按钮；主操作使用 `sdk.UI.Buttons.Button` 的 `variant: "primary"` 或实心高对比底色，同样无描边）。
   - 标题、主读数、首列共享左边缘；优先让宿主测量自然高度，避免大块空白；少写解释性小字（标题、数值标签、状态、动作各说一次，不加副标题或说明书式提示）。
   - 如需轻量过渡，优先使用 `sdk.Motion`，并遵守 `prefers-reduced-motion`。
3. 交互、适配与边界：
   - 根容器加 `data-no-drag`；若含输入框，必须处理 `onFocus`/`onBlur`（`sdk.Island.useIsland().keepOpen`）、`onPointerDown`（`sdk.Bridge.command("focus_island")`）与 `onKeyDown`（`stopPropagation()`）。
   - 同时支持中文与英文（通过 `sdk.I18n.useLocale()`），适配 480/560/640 px 内容档、默认 600 px、320 px 窄面板及模块独立宽高，避免依赖已弃用的 `expandedSize`，确保不溢出、不裁切。
   - 必须处理好空状态与超长文案（`min-width: 0`、`overflow-wrap: anywhere` / `truncate`）。
   - 键盘可操作：所有控件可用 `Tab`/`Enter`/`Space` 访问并有清晰 `:focus-visible` 外框，仅图标按钮带 `aria-label`。
   - 默认不添加 `Background`、不占后台、不弹空闲气泡；只声明必要 `permissions`，不硬编码密钥。

请交付：
1. 完整可运行的构建脚本源码与打包命令；
2. 生成的 `.island-plugin.json` 路径及 SHA-256；
3. 按 `plugins/DESIGN.md` 提交清单逐项汇报：实际运行过哪些验证（打包、真实宿主加载/预览、中英文、320px 窄面板、长文案、空状态、键盘操作）以及哪些尚未实测。不要触发发布。
```

## 运行示例和回归

运行 `node examples/plugin-ui/lap-timer.mjs` 可生成带键盘输入、记圈和删除操作的分段计时包。两个脚本默认输出到 `plugins/dist/`，可传入其他输出目录。按 [Plugin UI preview 工作流](../.github/workflows/plugin-ui-preview.yml) 在独立的 v0.9.84 源码目录构建速记和倒计时，避免构建脚本写入工作分支的市场目录。工作流使用正式版运行时和展开布局，生成中英文截图并检查几何与键盘路径。只读倒计时验证 Tab 不被拦截。截图不含原生窗口和导航栏，仍需在 Windows 安装版复验导入、焦点和缩放。

运行 `node examples/plugin-ui/build.mjs` 可得到可导入试用的最小包与 SHA-256。它演示布局、无描边按钮与注册方式，不是可直接投稿的身份模板；发布自己的插件时请替换 ID 和作者，将样例逻辑换成真实功能。完整投稿流程见 [DEVELOPING.md](DEVELOPING.md)。
