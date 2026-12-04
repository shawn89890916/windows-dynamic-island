import { PauseIcon, PlayIcon, RotateCcwIcon, SkipForwardIcon } from "lucide-react";
import { useEffect } from "react";
import { useT } from "../../../core/i18n";
import { usePomodoroLive } from "../pluginActivityStore";

const cycles = [
	["work", "marketplace.widgets.pomodoro.focus"],
	["break", "marketplace.widgets.pomodoro.shortBreak"],
	["longBreak", "marketplace.widgets.pomodoro.longBreak"],
] as const;
const action =
	"grid size-7 shrink-0 place-items-center rounded-full bg-white/8 hover:bg-white/14 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2";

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
	const minute = t("marketplace.widgets.timer.minutes");
	const isWork = mode === "work";
	const toneClass = isWork ? "bg-red-400" : "bg-emerald-400";
	const progress = Math.max(0, Math.min(100, progressPercent));
	const minuteAction =
		"rounded-full bg-white/7 px-2.5 py-1 font-mono text-xs text-text-dim hover:bg-white/14 hover:text-text disabled:opacity-35 focus-visible:outline focus-visible:outline-2";
	return (
		<div
			className="flex h-full min-w-0 flex-col items-center justify-center gap-1 px-2 select-none"
			data-no-drag
			data-pomodoro-panel
		>
			<div className="flex min-h-7 w-full max-w-84 flex-wrap items-center justify-between gap-1">
				{hasStarted ? (
					<span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-text-dim">
						{isRunning && <span aria-hidden="true" className={`size-1.5 rounded-full ${toneClass}`} />}
						{label}
					</span>
				) : (
					<div className="flex max-w-full flex-wrap items-center gap-0.5 rounded-full bg-white/6 p-0.5">
						{cycles.map(([stage, key]) => (
							<button
								type="button"
								key={stage}
								aria-pressed={mode === stage}
								onClick={() => {
									if (mode !== stage) switchMode(stage);
								}}
								className={`rounded-full px-2.5 py-0.5 text-[10px] focus-visible:outline focus-visible:outline-2 ${mode === stage ? "bg-white/15 font-semibold text-text" : "text-text-dim hover:text-text"}`}
							>
								{t(key)}
							</button>
						))}
					</div>
				)}
				<div className="flex min-h-7 items-center gap-1.5">
					<button
						type="button"
						onClick={isRunning ? pause : start}
						className={`flex h-7 min-w-16 items-center justify-center gap-1.5 rounded-full px-3 text-[11px] font-semibold focus-visible:outline focus-visible:outline-2 ${isRunning ? "bg-white/12 text-text hover:bg-white/18" : isWork ? "bg-red-400/20 text-red-200 hover:bg-red-400/30" : "bg-emerald-400/20 text-emerald-100 hover:bg-emerald-400/30"}`}
					>
						{isRunning ? <PauseIcon size={12} aria-hidden="true" /> : <PlayIcon size={12} aria-hidden="true" />}
						{primary}
					</button>
					{hasStarted && (
						<>
							<button
								type="button"
								onClick={skip}
								className={action}
								aria-label={t("marketplace.widgets.pomodoro.skip")}
								title={t("marketplace.widgets.pomodoro.skip")}
							>
								<SkipForwardIcon size={13} />
							</button>
							<button
								type="button"
								onClick={reset}
								className={action}
								aria-label={t("marketplace.widgets.pomodoro.reset")}
								title={t("marketplace.widgets.pomodoro.reset")}
							>
								<RotateCcwIcon size={13} />
							</button>
						</>
					)}
				</div>
			</div>
			<div className="grid w-full max-w-76 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
				<button
					type="button"
					onClick={() => adjustTime(-60)}
					disabled={timeLeft <= 60}
					className={`${minuteAction} justify-self-end`}
					aria-label={`−1 ${minute}`}
				>
					−1
				</button>
				<span className="font-mono text-[46px] leading-none font-semibold tracking-[-0.055em] tabular-nums text-text">
					{formattedTime}
				</span>
				<button
					type="button"
					onClick={() => adjustTime(60)}
					disabled={timeLeft >= 180 * 60}
					className={`${minuteAction} justify-self-start`}
					aria-label={`+1 ${minute}`}
				>
					+1
				</button>
			</div>
			<div aria-hidden="true" className="h-0.75 w-full max-w-54 shrink-0 overflow-hidden rounded-full bg-white/12">
				<div
					className={`h-full origin-left rounded-full ${toneClass}`}
					style={{ transform: `scaleX(${progress / 100})` }}
				/>
			</div>
		</div>
	);
}
