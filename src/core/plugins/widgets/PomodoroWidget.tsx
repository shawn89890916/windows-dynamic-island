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
	"grid size-8 shrink-0 place-items-center rounded-full bg-white/8 hover:bg-white/14 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2";

export function PomodoroWidget({ settings }: { settings: Record<string, unknown> }) {
	const t = useT();
	const {
		mode,
		hasStarted,
		isRunning,
		formattedTime,
		progressPercent,
		start,
		pause,
		reset,
		switchMode,
		skip,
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
	const primary = t(isRunning ? "marketplace.widgets.pomodoro.pause" : "marketplace.widgets.timer.start");

	return (
		<div
			className="flex h-full min-w-0 flex-col items-center justify-center gap-2.5 px-3 py-2 select-none"
			data-no-drag
		>
			{hasStarted ? (
				<span className="text-[11px] font-medium text-text-dim">{label}</span>
			) : (
				<div className="flex flex-wrap items-center justify-center gap-1 rounded-full bg-white/5 p-0.5">
					{cycles.map(([stage, key]) => (
						<button
							type="button"
							key={stage}
							aria-pressed={mode === stage}
							onClick={() => {
								if (mode !== stage) switchMode(stage);
							}}
							className={`rounded-full px-2.5 py-1 text-[11px] focus-visible:outline focus-visible:outline-2 ${mode === stage ? "bg-white/15 font-semibold text-text" : "text-text-dim hover:text-text"}`}
						>
							{t(key)}
						</button>
					))}
				</div>
			)}
			<div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
				<div className="grid min-w-23 justify-items-center gap-1.5">
					<span className="font-mono text-[30px]/none font-semibold tabular-nums text-text">{formattedTime}</span>
					<div aria-hidden="true" className="h-0.75 w-20 overflow-hidden rounded-full bg-white/10">
						<div
							className={`h-full origin-left rounded-full ${mode === "work" ? "bg-red-400" : "bg-emerald-400"}`}
							style={{ transform: `scaleX(${Math.max(0, Math.min(1, progressPercent / 100))})` }}
						/>
					</div>
				</div>
				<div className="flex items-center gap-1.5">
					<button
						type="button"
						onClick={isRunning ? pause : start}
						className={`flex h-8 min-w-18 items-center justify-center gap-1.5 rounded-full px-3 text-[11px] font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${isRunning ? "bg-white/12 text-text hover:bg-white/18" : mode === "work" ? "bg-red-400/20 text-red-200 hover:bg-red-400/30" : "bg-emerald-400/20 text-emerald-100 hover:bg-emerald-400/30"}`}
					>
						{isRunning ? <PauseIcon size={13} aria-hidden="true" /> : <PlayIcon size={13} aria-hidden="true" />}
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
								<SkipForwardIcon size={14} />
							</button>
							<button
								type="button"
								onClick={reset}
								className={action}
								aria-label={t("marketplace.widgets.pomodoro.reset")}
								title={t("marketplace.widgets.pomodoro.reset")}
							>
								<RotateCcwIcon size={14} />
							</button>
						</>
					)}
				</div>
			</div>
		</div>
	);
}
