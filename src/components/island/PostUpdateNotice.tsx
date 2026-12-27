import { XIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { command, isTauri } from "../../core/bridge";
import { useLocale } from "../../core/i18n";

const NOTICE_MS = 10_000;

// Add the next version's localized highlights here before its release. Do not
// show a different release's summary when the running version has no entry.
const summaries: Readonly<Record<string, { en: readonly string[]; zh: readonly string[] }>> = {
	"0.9.85": {
		zh: [
			"新配置默认启用展开面板自适应尺寸，并可按模块分别独立调整宽度和高度，同时保留已有自定义设置。",
			"修复课表助手和番茄钟自动弹出时的底部黑边，并避免手动操作期间重复触发自动收起或连续提醒互相取消。",
		],
		en: [
			"Adaptive expanded-panel sizing is now enabled by default for new profiles with independent per-module width and height overrides, while preserving existing custom sizes.",
			"Fixed extra bottom space on auto-expanded Class Timetable and Pomodoro popups, and prevented premature auto-dismissals or consecutive alerts cancelling each other.",
		],
	},
	"0.9.84": {
		zh: ["在外观中为每个模块单独设置展开宽高，调整时直接在桌面灵动岛查看效果。"],
		en: ["Set width and height per module in Appearance and see changes live on your desktop island."],
	},
	"0.9.83": {
		zh: ["自适应展开时，音乐和系统监控分别恢复为 520 和 560 像素宽，仍遵循用户设置的宽度上限。"],
		en: ["Adaptive music and system monitor panels return to 520 and 560 pixels, within your width limit."],
	},
	"0.9.82": {
		zh: [
			"紧凑、标准和宽敞展开面板恢复 480/560/640px 内容宽度档位。",
			"自适应宽度继续遵循用户设置的最大宽度和显示器可用空间。",
		],
		en: [
			"Compact, standard and spacious panels now use 480/560/640px content widths.",
			"Adaptive sizing respects the configured maximum and available screen space.",
		],
	},
	"0.9.81": {
		zh: [
			"快捷键按灵动岛控制、内置功能和插件分类，并可搜索、筛选和检查冲突。",
			"可在插件设置和快捷键页双向管理绑定，并为展开面板设置可选的自适应宽度。",
		],
		en: [
			"Shortcuts are grouped by island controls, built-in features and plugins, with search, filters and conflict checks.",
			"Manage bindings from plugin settings or Shortcuts, and optionally enable adaptive expanded-panel width.",
		],
	},
	"0.9.80": {
		zh: [
			"可设置同时显示 1–3 个任务，其余活动任务会继续运行。",
			"可用自定义全局快捷键循环切换全部活动任务，副岛会按新顺序平滑补位。",
		],
		en: [
			"Choose to show 1–3 tasks while other active tasks keep running.",
			"Cycle through all active tasks with customizable global shortcuts as side islands refill smoothly.",
		],
	},
	"0.9.79": {
		zh: [
			"修复 Codex 任务出现后悬停偶尔无法展开的问题。点击 AI 任务可直接打开对应面板。",
			"Codex 额度刷新失败后会在 30 秒后首次重试，并提示失败原因。",
		],
		en: [
			"Fixed intermittent hover expansion when Codex tasks appear. Clicking an AI task opens its panel directly.",
			"Codex usage refresh now retries after 30 seconds on the first failure and explains what went wrong.",
		],
	},
	"0.9.78": {
		zh: [
			"切换模块时，面板宽度和顶部任务栏保持固定，内容较少时面板自动收短。",
			"在「外观 → 进阶设置 → 展开面板宽度」中统一调整所有普通面板。",
		],
		en: [
			"The panel width and top toolbar stay in place as you switch modules. Shorter content takes less space.",
			"Set one width for all regular panels in Appearance → Advanced → Expanded panel width.",
		],
	},
	"0.9.77": {
		zh: ["灵动岛待机时不再露出刘海模式的系统监控侧边气泡。", "悬浮灵动岛待机且仅有系统监控气泡时，气泡并入主岛内部。"],
		en: [
			"The system monitor bubble no longer sticks out from the idle attached notch.",
			"When it is the only bubble beside a resting floating island, it now sits inside the main island.",
		],
	},
	"0.9.76": {
		zh: ["智能避让恢复时，刘海顶部和两侧弧线始终贴合屏幕上沿。", "连续触发避让时，侧边气泡和分岛随主岛同步恢复。"],
		en: [
			"The notch and its curved edges stay flush with the top of the screen as Smart Avoidance restores the island.",
			"Side bubbles and secondary islands return in sync with the main island during repeated avoidance.",
		],
	},
	"0.9.75": {
		zh: ["放大音乐副岛的专辑封面，点击范围不变。", "在桌宠装扮中选一张或多张照片，本机自动抠图并直接设为桌宠。"],
		en: [
			"The music side island now shows larger album art without changing the hit area.",
			"Create and apply a photo pet in the wardrobe, with automatic offline cutout and optional photos for different actions.",
		],
	},
	"0.9.74": {
		zh: [
			"系统监控侧边气泡随灵动岛实际高度等比例适配，修复圆环、读数及内存指示点溢出。",
			"刘海模式下气泡采用贴顶刘海轮廓，并与主岛弧形、其他气泡及点击区域同步适配。",
			"修复应用升级后，已启用且无需更新的桌宠可能无法自动重连的问题。",
		],
		en: [
			"System monitor side bubbles now scale with the island height, keeping the CPU ring, value and memory marker within bounds.",
			"In Notch mode, bubbles use a top-attached notch shape and align with the main notch, adjacent bubbles and hit targets.",
			"Fixed a startup race that could leave an enabled, up-to-date desktop pet disconnected after an app upgrade.",
		],
	},
	"0.9.73": {
		zh: [
			"星星小狼、LXK 和 YYQ 的桌面脚步跟随移动速度，转身更自然。",
			"三款桌宠的影子按脚下宽度调整，YYQ 不再拖着大影子。",
		],
		en: [
			"Starry Wolf, LXK, and YYQ take steps that match their speed and turn more naturally on the desktop.",
			"All three pets have shadows sized to their feet, so YYQ no longer casts an oversized shadow.",
		],
	},
	"0.9.72": {
		zh: [
			"灵动岛展开时，桌宠分岛只向旁边移，保持原来的高度。",
			"支持可见轮廓的皮肤会按比例贴齐分岛底边，头部稍微露出。",
			"星星小狼露出的袖章统一换为瑞安中学圆形校徽。",
		],
		en: [
			"The pet island now slides sideways without dropping or resizing when Island expands.",
			"Skins with verifiable outlines sit on the bottom edge at their original proportions, with their heads peeking over the top.",
			"Starry Wolf now wears the official round Rui’an Middle School badge wherever the sleeve is visible.",
		],
	},
	"0.9.71": {
		zh: [
			"更新灵动岛时，已安装的可验证市场插件默认一起更新，可在插件设置中关闭。",
			"更新桌宠后，灵动岛会自动接回原来启用的桌宠，无需手动重新连接。",
			"设置或岛面重新加载时，不再关闭仍在运行的桌宠；手动隐藏状态也会保留。",
		],
		en: [
			"Verified marketplace plugins installed on your device update with Island by default. You can turn this off in plugin settings.",
			"Island reconnects to your enabled desktop pet after an update, without another click.",
			"Reloading Island or Settings no longer closes a running pet, and manually hidden pets stay hidden.",
		],
	},
	"0.9.70": {
		zh: [
			"桌宠换装新增内置 YYQ，包含敬礼、喝水等 12 个动作。",
			"默认仍是星星小狼；已选皮肤、原有设置和自行导入的同名皮肤保留。",
		],
		en: [
			"YYQ is now built into the pet wardrobe with 12 poses, including saluting and drinking.",
			"Starry Wolf remains the default. Your selected skin, settings, and any imported YYQ skin are kept.",
		],
	},
	"0.9.69": {
		zh: ["恢复星星小狼 20 个动作里的原版瑞中臂章。", "更新桌宠后，已选皮肤和原有设置保留。"],
		en: [
			"Restored the original Rui’an Middle School sleeve badge in 20 Starry Wolf poses.",
			"Updating the desktop pet keeps the selected skin and existing settings.",
		],
	},
	"0.9.68": {
		zh: [
			"桌宠插件现名「星星小狼」，采用小狼图标，原有设置保持不变。",
			"换装中新增内置 lxk，无需再导入；已有同名皮肤与当前选择不变。更新时会自动退出灵动岛管理的桌宠，无需手动关闭。",
		],
		en: [
			"The desktop pet plugin is now Starry Wolf, with its own wolf icon. Existing settings are kept.",
			"lxk is now available in the wardrobe without importing it. Existing lxk skins and the selected figure stay as they were. Island now closes its own pet automatically when updating it.",
		],
	},
	"0.9.67": {
		zh: [
			"Codex 按实际返回的周期展示额度，仅有周额度时自动居中。",
			"区分 0% 用量、无可用额度数据和刷新失败，不再猜测未知周期。",
		],
		en: [
			"Codex now uses reported quota windows and centers a single weekly limit.",
			"Zero usage, absent limits and refresh failures are distinct. Unknown periods are no longer guessed.",
		],
	},
	"0.9.66": {
		zh: [
			"Codex 账户额度独立刷新，与本机今日 Token 分开显示。共享范围未确认或仅有本地快照时会明确标注。",
			"修正仅有周额度时的周期标签。重置后等待新的用量数据。",
		],
		en: [
			"Codex account limits refresh independently of local daily tokens. Unconfirmed sharing and local snapshots are labeled.",
			"Weekly-only limits now show the correct window. Expired limits wait for fresh data.",
		],
	},
	"0.9.65": {
		zh: [
			"桌宠版首次打开时自动安装并启动星星小狼，无需到插件市场操作。",
			"桌宠版和普通版使用同一套更新，切换时保留已有设置。",
		],
		en: [
			"Pet edition installs and starts Starry Wolf on first launch, without a trip to the plugin marketplace.",
			"Pet and standard editions share the same updates and keep your existing settings.",
		],
	},
	"0.9.64": {
		zh: [
			"星星小狼会跟着音乐、计时、喝水、日历和系统提醒做出不同动作，也能在桌宠设置中试玩。",
			"桌宠可以一键回桌面、回岛或暂时隐藏。扔回分岛会自动居中，小屏上的对话也不再挡住桌宠。",
			"已安装桌宠的用户可在插件页点「更新桌宠」，无需重新下载，原有设置保留。",
		],
		en: [
			"Starry Wolf reacts to music, timers, hydration, calendar and system alerts. Try its moves in the desktop pet settings.",
			"Move your pet to the desktop, recall it or temporarily hide it. Pets centre themselves when tossed back, and conversations stay clear of them on small screens.",
			"If your desktop pet is already installed, choose Update desktop pet on its plugin page. No redownload is needed, and your settings are kept.",
		],
	},
	"0.9.63": {
		zh: [
			"桌宠重新上岛后保持原来的大小，回到桌面仍使用你在 Coopanion 里设定的尺寸。",
			"已安装桌宠的用户可在插件页点「更新桌宠」，无需重新下载，也不会丢失设置。",
		],
		en: [
			"Your desktop pet keeps the same size each time it returns to its island and uses your original Coopanion size on the desktop.",
			"If the desktop pet is already installed, choose Update desktop pet on its plugin page. No redownload is needed, and your settings are kept.",
		],
	},
	"0.9.62": {
		zh: [
			"收起或展开主岛时，桌宠分岛都完整显示，并与主岛底部齐平，桌宠头部自然露出。",
			"插件页现在能直接打开 Coopanion 原版设置。上一版用户点「更新桌宠」即可升级组件，无需重新下载，原有配置保留。",
		],
		en: [
			"The pet island stays fully visible and bottom-aligned with the main island, both compact and expanded, with the pet’s head peeking over the top.",
			"Open the full Coopanion settings from the plugin page. Choose Update desktop pet to upgrade from the previous version without downloading it again or losing your settings.",
		],
	},
	"0.9.61": {
		en: [
			"Drag or toss the real Coopanion pet onto its island and pull it back onto the desktop. Its animation, original wardrobe and chat stay intact.",
			"If you already use the desktop pet, choose Update desktop pet in its settings. Your pet profile is kept.",
		],
		zh: [
			"把原版 Coopanion 桌宠拖上或扔上分岛，拉出即可回桌面。原来的动画、装扮和聊天保留。",
			"已使用桌宠的用户，可在桌宠设置里选择「更新桌宠」。原有桌宠档案会保留。",
		],
	},
	"0.9.60": {
		zh: ["灵动岛和刘海屏的尺寸与缩放设置已移至「外观 → 进阶设置」，原有数值保持不变。"],
		en: [
			"Island and Notch size and scale controls moved to Appearance → Advanced settings. Your saved values are unchanged.",
		],
	},
	"0.9.59": {
		zh: ["桌宠有了自己的分岛，与主岛底边对齐。桌宠回桌面后，点击分岛即可叫回来。"],
		en: ["Your pet now has its own island aligned with the main island. Click it to recall your pet from the desktop."],
	},
	"0.9.58": {
		en: [
			"Install the optional desktop pet from the plugin marketplace in one step. The pack now includes Starry Wolf, and you still choose whether to let it start.",
		],
		zh: ["从插件市场一步安装可选桌宠。新包内置星星小狼，是否允许启动由你决定。"],
	},
	"0.9.57": {
		en: [
			"Install the optional Coopanion pet to dock it by the island, release it onto the desktop, or recall it. The pet does not start until you allow it.",
		],
		zh: ["可选安装 Coopanion 桌宠，在灵动岛与桌面之间切换。只有你允许后，桌宠才会启动。"],
	},
	"0.9.56": {
		en: [
			"New NavoPath connections use the new cloud to show tasks and schedules. Add or finish tasks in NavoPath. Existing connections are unchanged.",
		],
		zh: ["NavoPath 新连接默认使用新云端，可查看任务和日程；添加或完成任务请在 NavoPath 中操作。已保存的旧连接不变。"],
	},
	"0.9.55": {
		en: [
			"Choose Top Left, Top Center or Top Right under Appearance for the floating island. Notch placement is unchanged.",
		],
		zh: ["在外观中选择灵动岛的顶部左侧、顶部居中或顶部右侧位置。刘海模式的位置保持不变。"],
	},
	"0.9.54": {
		en: [
			"Switch between Countdown, Stopwatch and Alarm in a better spaced panel. Update Island Timer to 1.2.7 in the marketplace.",
		],
		zh: ["计时器新增倒计时、秒表和闹钟三个标签，优化展开布局。请在插件市场更新计时器至 1.2.7。"],
	},
	"0.9.53": {
		en: [
			"Closing Settings now refreshes the island layout and click targets.",
			"Export a report from Settings → Diagnostics to investigate clipping or missing corners.",
		],
		zh: ["关闭设置后会重新校准灵动岛布局和点击区域。", "遇到内容裁切或圆角消失时，可在设置 → 诊断中导出报告。"],
	},
	"0.9.52": {
		en: [
			"The Timer's running and paused view now centers the countdown, keeps its controls visible, and uses the shared expanded width.",
			"AI agent token details stay readable, and island panels scroll without visible scrollbar tracks.",
		],
		zh: [
			"计时器运行与暂停界面改为居中大号计时，按钮完整可用，展开宽度与其他模块一致。",
			"AI 智能体详细用量卡片完整展示统计；灵动岛面板保留滚动但隐藏滚动条。",
		],
	},
	"0.9.51": {
		en: ["AI agent usage cards now share Schedule Assistant's subtle card style, with centered token totals."],
		zh: ["AI 智能体用量卡片统一为课表助手的细腻卡片样式，Token 总数居中显示。"],
	},
	"0.9.50": {
		en: [
			"Choose Windows location or search and browse cities in Live Weather. Update the weather plugin to 1.2.7 as well.",
		],
		zh: ["实时天气新增 Windows 定位、城市搜索和地区联动选择。请同时更新天气插件至 1.2.7。"],
	},
	"0.9.49": {
		en: ["Tap outside to close a touch-opened island. Automatic reminders stay visible."],
		zh: ["触屏打开灵动岛后，点外面可收起；自动提醒不会被误关。"],
	},
	"0.9.32": {
		en: [
			"Ten kinds of popup now use distinct, short content animations.",
			"Timer and Music have clearer playback and countdown controls.",
			"Closing Island Intelligence returns to the regular island; hovering no longer brings it back.",
		],
		zh: [
			"10 组自动提示加入各自的内容微动效。",
			"更新计时器和音乐界面，暂停、结束和播放控制更好找。",
			"Island Intelligence 收起更连贯，悬停不再重新唤起。",
		],
	},
	"0.9.30": {
		en: [
			"A clearer live timer with rolling digits and direct pause and stop controls.",
			"Music has centered playback controls and a separate seek bar.",
			"Open Windows sound settings from the music panel's output menu.",
		],
		zh: [
			"计时器用大号滚动数字，暂停、结束一键可达。",
			"音乐播放键居中，进度条独占一行。",
			"音乐的播放输出菜单可打开 Windows 声音设置。",
		],
	},
	"0.9.29": {
		en: [
			"Press Alt+I to open or close Island Intelligence.",
			"The glass orb springs into a search field as you type.",
			"AI provider settings are easier to scan.",
		],
		zh: ["按 Alt+I 唤起或收起 Island Intelligence。", "开始打字时，玻璃球连贯展开成输入框。", "AI 服务商设置更简洁。"],
	},
	"0.9.27": {
		en: [
			"Island Intelligence has a white-core glass orb that responds while you listen, think, and speak.",
			"Edge Glow is still available in the plugin's appearance settings.",
		],
		zh: [
			"Island Intelligence 新增白芯玻璃球，随聆听、思考和说话状态变化。",
			"原有的边缘发光仍可在插件外观设置中选择。",
		],
	},
	"0.9.26": {
		en: [
			"The main and side islands now align and share the same finish. The rim can appear only when expanded.",
			"Notifications no longer linger; automatic reminders hide the toolbar.",
			"New quick hints for input and network changes, plus brightness in both styles.",
		],
		zh: [
			"主岛和分岛齐平，样式一致。描边可设为仅展开时显示。",
			"通知只弹一次，不占后台；自动提醒不显示工具栏。",
			"新增输入、联网状态提示，两种外观都能显示亮度变化。",
		],
	},
	"0.9.25": {
		en: [
			"Automatic notifications and reminders no longer show the toolbar.",
			"See a short release summary the first time you open after updating.",
		],
		zh: ["通知和提醒自动弹出时隐藏工具栏。", "更新后首次打开，会看到本次更新要点。"],
	},
};

let startupCheck: Promise<string | null | undefined> | undefined;
let presented = false;

export function usePostUpdateNotice(onClose: () => void) {
	const [notice, setNotice] = useState<{ version: string; deadline: number } | null>(null);
	const clear = useCallback(() => setNotice(null), []);
	const dismiss = useCallback(() => {
		clear();
		onClose();
	}, [clear, onClose]);

	useEffect(() => {
		if (!isTauri) return;
		let mounted = true;
		startupCheck ??= command<string | null>("take_update_notice").catch(() => null);
		void startupCheck.then((version) => {
			if (mounted && !presented && version && Object.hasOwn(summaries, version)) {
				presented = true;
				setNotice({ version, deadline: performance.now() + NOTICE_MS });
			}
		});
		return () => {
			mounted = false;
		};
	}, []);

	useEffect(() => {
		if (!notice) return;
		const timer = window.setTimeout(dismiss, Math.max(0, notice.deadline - performance.now()));
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") dismiss();
		};
		window.addEventListener("keydown", onKey);
		return () => {
			window.clearTimeout(timer);
			window.removeEventListener("keydown", onKey);
		};
	}, [notice, dismiss]);

	return { version: notice?.version ?? null, clear, dismiss };
}

export function PostUpdateNotice({ version, onClose }: { version: string; onClose: () => void }) {
	const zh = useLocale().startsWith("zh");
	const close = zh ? "关闭更新摘要" : "Close update summary";
	const highlights = summaries[version]?.[zh ? "zh" : "en"] ?? [];

	return (
		<section
			className="group relative h-full min-h-0 text-white"
			aria-labelledby="island-post-update-title"
			data-post-update-notice
		>
			<div className="h-full overflow-y-auto px-5 pt-3.5 pb-3" data-scroll>
				<h2 id="island-post-update-title" className="pr-8 text-sm font-semibold">
					{zh ? "更新完成" : "Updated"} · v{version}
				</h2>
				<ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-relaxed text-white/85">
					{highlights.slice(0, 3).map((item) => (
						<li key={item}>{item}</li>
					))}
				</ul>
			</div>
			<button
				type="button"
				data-hit
				data-no-drag
				aria-label={close}
				title={close}
				onClick={onClose}
				className="absolute top-2 right-2 grid size-8 place-items-center rounded-full bg-black/40 text-white/80 opacity-0 transition-opacity hover:text-white focus-visible:opacity-100 focus-visible:outline focus-visible:outline-white group-hover:opacity-100 pointer-coarse:opacity-100"
			>
				<XIcon aria-hidden size={16} />
			</button>
		</section>
	);
}
