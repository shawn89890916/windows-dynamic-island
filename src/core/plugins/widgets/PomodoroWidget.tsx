import {
	ChevronDownIcon,
	EllipsisIcon,
	PauseIcon,
	PlayIcon,
	RotateCcwIcon,
	Settings2Icon,
	SkipForwardIcon,
	TimerIcon,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { command } from "../../../core/bridge";
import { useT } from "../../../core/i18n";
import { useIsland } from "../../../core/island";
import { usePomodoroLive } from "../pluginActivityStore";

const cycles = [
	["work", "marketplace.widgets.pomodoro.focus"],
	["break", "marketplace.widgets.pomodoro.shortBreak"],
	["longBreak", "marketplace.widgets.pomodoro.longBreak"],
] as const;
export function PomodoroWidget({ settings }: { settings: Record<string, unknown> }) {
	const t = useT();
	const {
		mode,
		hasStarted,
		isRunning,
		formattedTime,
		timeLeft,
		progressPercent,
		start,
		pause,
		reset,
		switchMode,
		skip,
		adjustTime,
		setDurations,
	} = usePomodoroLive();
	const work = Number(settings.workDuration ?? 25);
	const short = Number(settings.breakDuration ?? 5);
	const long = Number(settings.longBreakDuration ?? 15);
	const rounds = Number(settings.longBreakEvery ?? 4);
	const autoNext = settings.autoStartBreak !== false;
	const sound = settings.soundEnabled !== false;
	const notifications = settings.notificationEnabled !== false;
	const volume = Number(settings.volume ?? 65);
	const tone = String(settings.soundTone ?? "classic");
	useEffect(() => {
		setDurations(work, short, long, rounds, autoNext, sound, notifications, volume, tone);
	}, [setDurations, work, short, long, rounds, autoNext, sound, notifications, volume, tone]);
	const label = t(mode === "work" ? cycles[0][1] : mode === "break" ? cycles[1][1] : cycles[2][1]);
	const primary = t(
		isRunning
			? "marketplace.widgets.pomodoro.pause"
			: hasStarted
				? "hydration.resume"
				: "marketplace.widgets.timer.start",
	);
	const { keepOpen } = useIsland();
	const [showOptions, setShowOptions] = useState(false);
	const optionsId = useId();
	const options = useRef<HTMLFieldSetElement>(null);
	const optionsTrigger = useRef<HTMLButtonElement>(null);
	const minute = t("marketplace.widgets.timer.minutes");
	const advanced = t("marketplace.ui.parameters");
	const settingsLabel = t("scheduleAssistant.openSettings");
	const isWork = mode === "work";
	const accent = isWork ? "#ff6b64" : "#75dfbc";
	const progress = Math.max(0, Math.min(100, progressPercent));
	const phase =
		"flex h-7 min-w-max items-center rounded-full px-2.5 text-[11px] font-semibold @max-[430px]:col-span-2 @max-[430px]:col-start-1 @max-[430px]:row-start-3";
	const menuItem =
		"flex h-6 w-full items-center gap-1.5 rounded px-2 text-left text-[11px] text-text hover:bg-white/8 focus-visible:outline focus-visible:outline-2";
	const menuMinute =
		"flex h-6 flex-1 items-center justify-center rounded text-[11px] tabular-nums text-text hover:bg-white/8 focus-visible:outline focus-visible:outline-2 disabled:opacity-30";

	useEffect(() => {
		if (!showOptions) return;
		keepOpen(true, "pomodoro-options");
		options.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
		const onPointer = (event: PointerEvent) => {
			if (!(event.target instanceof Node)) return;
			if (!options.current?.contains(event.target) && !optionsTrigger.current?.contains(event.target)) {
				setShowOptions(false);
			}
		};
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				event.stopPropagation();
				event.preventDefault();
				setShowOptions(false);
				optionsTrigger.current?.focus();
			}
		};
		document.addEventListener("pointerdown", onPointer, true);
		document.addEventListener("keydown", onKey, true);
		return () => {
			keepOpen(false, "pomodoro-options");
			document.removeEventListener("pointerdown", onPointer, true);
			document.removeEventListener("keydown", onKey, true);
		};
	}, [showOptions, keepOpen]);
	useEffect(() => () => keepOpen(false, "pomodoro-cycle"), [keepOpen]);

	const finishOption = (action: () => void) => {
		action();
		setShowOptions(false);
		optionsTrigger.current?.focus();
	};
	const openSettings = () => {
		localStorage.setItem("settings_navigate", "/plugins/com.island.pomodoro");
		void command("open_settings");
	};

	return (
		<div
			className={`@container relative mx-auto grid min-w-0 w-full max-w-[500px] grid-rows-[auto_auto] select-none ${showOptions ? "min-h-34" : ""}`}
			data-no-drag
			data-pomodoro-panel
		>
			<header className="flex min-h-6 items-center justify-between text-[11px] font-medium text-text-dim">
				<span className="flex min-w-0 items-center gap-1.5">
					<TimerIcon size={13} aria-hidden="true" style={{ color: accent }} />
					<span className="truncate">{t("marketplace.plugins.pomodoro.name")}</span>
				</span>
				<button
					ref={optionsTrigger}
					type="button"
					className="grid size-6 place-items-center rounded-full hover:bg-white/8 focus-visible:outline focus-visible:outline-2"
					aria-label={advanced}
					aria-expanded={showOptions}
					aria-controls={showOptions ? optionsId : undefined}
					title={advanced}
					onClick={() => setShowOptions((open) => !open)}
				>
					<EllipsisIcon size={16} aria-hidden="true" />
				</button>
			</header>
			<div
				className="relative grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] grid-rows-[auto_auto] items-center content-center gap-x-2 gap-y-3 pb-2 @max-[430px]:gap-y-1.5 @max-[430px]:pb-1"
				data-pomodoro-dial
			>
				{hasStarted ? (
					<span
						className={`${phase} justify-self-start`}
						style={{ color: accent, backgroundColor: isWork ? "rgb(255 107 100 / 0.14)" : "rgb(117 223 188 / 0.14)" }}
						title={label}
					>
						<span className="truncate">{label}</span>
					</span>
				) : (
					<div
						className={`relative ${phase} w-fit justify-self-start pr-6 focus-within:outline-2 focus-within:outline-offset-2`}
						style={{ color: accent, backgroundColor: isWork ? "rgb(255 107 100 / 0.14)" : "rgb(117 223 188 / 0.14)" }}
					>
						<select
							value={mode}
							aria-label={t("marketplace.widgets.pomodoro.rounds")}
							onFocus={() => keepOpen(true, "pomodoro-cycle")}
							onBlur={() => keepOpen(false, "pomodoro-cycle")}
							onChange={(event) => {
								const stage = cycles.find(([value]) => value === event.target.value)?.[0];
								if (stage && stage !== mode) switchMode(stage);
							}}
							className="absolute inset-0 w-full cursor-pointer appearance-none rounded-full bg-transparent text-transparent outline-none"
						>
							{cycles.map(([stage, key]) => (
								<option key={stage} value={stage} className="bg-[#212124] text-[#f5f5f7]">
									{t(key)}
								</option>
							))}
						</select>
						<span aria-hidden="true" className="pointer-events-none whitespace-nowrap">
							{label}
						</span>
						<ChevronDownIcon size={11} aria-hidden="true" className="pointer-events-none absolute right-2" />
					</div>
				)}
				<span
					className={`text-center leading-none font-semibold tracking-[-0.065em] tabular-nums text-text @max-[430px]:col-span-3 @max-[430px]:col-start-1 @max-[430px]:row-start-1 @max-[430px]:max-h-12 ${formattedTime.length > 5 ? "text-[clamp(30px,12cqw,52px)]" : "text-[clamp(30px,16cqw,64px)] @max-[430px]:text-[clamp(30px,15cqw,48px)]"}`}
					data-pomodoro-clock
				>
					{formattedTime}
				</span>
				<button
					type="button"
					data-pomodoro-start
					onClick={isRunning ? pause : start}
					className={`flex h-9 w-21 max-w-full min-w-0 items-center justify-center gap-1.5 rounded-full px-3 text-[11px] font-semibold focus-visible:outline focus-visible:outline-2 justify-self-end @max-[430px]:col-start-3 @max-[430px]:row-start-3 ${isRunning ? "bg-white/12 text-text hover:bg-white/18" : isWork ? "bg-[#ff6b64] text-[#1d0b0a] hover:bg-[#ff827a]" : "bg-[#75dfbc] text-[#10281f] hover:bg-[#92eacb]"}`}
					title={primary}
				>
					{isRunning ? (
						<PauseIcon size={13} aria-hidden="true" className="shrink-0" />
					) : (
						<PlayIcon size={13} aria-hidden="true" className="shrink-0" />
					)}
					<span className="truncate">{primary}</span>
				</button>
				<div
					aria-hidden="true"
					className="col-start-2 h-0.75 w-full max-w-44 justify-self-center overflow-hidden rounded-full bg-white/12 @max-[430px]:col-span-3 @max-[430px]:col-start-1 @max-[430px]:row-start-2"
				>
					<div
						className="h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none"
						style={{ width: `${progress}%`, background: accent }}
					/>
				</div>
			</div>
			{showOptions && (
				<fieldset
					id={optionsId}
					ref={options}
					aria-label={advanced}
					className="absolute top-6 right-0 z-20 w-36 max-h-[calc(100%_-_24px)] overflow-y-auto rounded-xl bg-[#1e1e22] p-1 text-text ring-1 ring-white/10"
				>
					<div className="flex items-center gap-0.5">
						<button type="button" onClick={() => adjustTime(-60)} disabled={timeLeft <= 60} className={menuMinute}>
							−1 {minute}
						</button>
						<button type="button" onClick={() => adjustTime(60)} disabled={timeLeft >= 180 * 60} className={menuMinute}>
							+1 {minute}
						</button>
					</div>
					{hasStarted && (
						<>
							<button type="button" onClick={() => finishOption(reset)} className={menuItem}>
								<RotateCcwIcon size={12} aria-hidden="true" />
								{t("marketplace.widgets.pomodoro.reset")}
							</button>
							<button type="button" onClick={() => finishOption(skip)} className={menuItem}>
								<SkipForwardIcon size={12} aria-hidden="true" />
								{t("marketplace.widgets.pomodoro.skip")}
							</button>
						</>
					)}
					<button type="button" onClick={() => finishOption(openSettings)} className={menuItem}>
						<Settings2Icon size={12} aria-hidden="true" />
						{settingsLabel}
					</button>
				</fieldset>
			)}
		</div>
	);
}
