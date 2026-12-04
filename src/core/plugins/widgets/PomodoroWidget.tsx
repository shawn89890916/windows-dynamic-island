import { PauseIcon, PlayIcon, RotateCcwIcon, SkipForwardIcon } from "lucide-react";
import { useEffect } from "react";
import { useT } from "../../../core/i18n";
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
	const minute = t("marketplace.widgets.timer.minutes");
	const isWork = mode === "work";
	const accent = isWork ? "#fda28c" : "#75dfbc";
	const progress = Math.max(0, Math.min(100, progressPercent));
	const quiet =
		"grid size-7 shrink-0 place-items-center rounded-lg text-text-dim hover:bg-white/8 hover:text-text focus-visible:outline focus-visible:outline-2";
	const minuteAction =
		"h-7 min-w-9 px-2.5 text-[11px] font-medium tabular-nums text-text-dim hover:bg-white/8 hover:text-text disabled:opacity-30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px]";
	return (
		<div
			className="flex h-full min-w-0 items-center justify-center gap-5 px-1 select-none min-[440px]:gap-8"
			data-no-drag
			data-pomodoro-panel
		>
			<div className="relative grid size-[128px] shrink-0 place-items-center" data-pomodoro-dial>
				<svg
					viewBox="0 0 132 132"
					aria-hidden="true"
					className="pointer-events-none absolute inset-0 size-full -rotate-90 fill-none"
				>
					<circle cx="66" cy="66" r="62" stroke="rgb(255 255 255 / 0.11)" strokeWidth="2.5" />
					<circle
						cx="66"
						cy="66"
						r="62"
						pathLength="100"
						stroke={accent}
						strokeWidth="2.5"
						strokeLinecap="round"
						strokeDasharray="100"
						strokeDashoffset={progress}
						className="transition-[stroke-dashoffset] duration-500 motion-reduce:transition-none"
					/>
				</svg>
				<span
					className={`font-semibold leading-none tracking-[-0.065em] tabular-nums text-text ${formattedTime.length > 5 ? "text-[36px]" : "text-[44px]"}`}
				>
					{formattedTime}
				</span>
			</div>
			<div className="flex w-46 min-w-0 flex-col gap-2">
				{hasStarted ? (
					<div className="flex h-7 min-w-0 items-center gap-1.5 px-1 text-xs font-medium text-text-dim">
						{isRunning && (
							<span aria-hidden="true" className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: accent }} />
						)}
						<span className="truncate">{label}</span>
					</div>
				) : (
					<div className="flex min-h-7 min-w-0 items-center gap-0.5 rounded-lg bg-white/6 p-0.5">
						{cycles.map(([stage, key]) => (
							<button
								key={stage}
								type="button"
								aria-pressed={mode === stage}
								onClick={() => {
									if (mode !== stage) switchMode(stage);
								}}
								className={`min-w-0 flex-1 truncate rounded-md px-1.5 py-1 text-[10px] font-medium focus-visible:outline focus-visible:outline-2 ${mode === stage ? "bg-white/12 text-text" : "text-text-dim hover:text-text"}`}
								title={t(key)}
							>
								{t(key)}
							</button>
						))}
					</div>
				)}
				<button
					type="button"
					data-pomodoro-start
					onClick={isRunning ? pause : start}
					className={`flex h-8 w-full items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold focus-visible:outline focus-visible:outline-2 ${isRunning ? "bg-white/10 text-text hover:bg-white/16" : isWork ? "bg-[#fda28c] text-[#291411] hover:bg-[#ffb7a5]" : "bg-[#75dfbc] text-[#10281f] hover:bg-[#92eacb]"}`}
				>
					{isRunning ? <PauseIcon size={13} aria-hidden="true" /> : <PlayIcon size={13} aria-hidden="true" />}
					{primary}
				</button>
				<div className="flex h-7 items-center justify-between gap-1">
					<div className="flex divide-x divide-white/8 overflow-hidden rounded-lg bg-white/6">
						<button
							type="button"
							onClick={() => adjustTime(-60)}
							disabled={timeLeft <= 60}
							className={minuteAction}
							aria-label={`−1 ${minute}`}
							title={`−1 ${minute}`}
						>
							−1
						</button>
						<button
							type="button"
							onClick={() => adjustTime(60)}
							disabled={timeLeft >= 180 * 60}
							className={minuteAction}
							aria-label={`+1 ${minute}`}
							title={`+1 ${minute}`}
						>
							+1
						</button>
					</div>
					{hasStarted && (
						<div className="flex items-center gap-1">
							<button
								type="button"
								onClick={skip}
								className={quiet}
								aria-label={t("marketplace.widgets.pomodoro.skip")}
								title={t("marketplace.widgets.pomodoro.skip")}
							>
								<SkipForwardIcon size={13} />
							</button>
							<button
								type="button"
								onClick={reset}
								className={quiet}
								aria-label={t("marketplace.widgets.pomodoro.reset")}
								title={t("marketplace.widgets.pomodoro.reset")}
							>
								<RotateCcwIcon size={13} />
							</button>
						</div>
					)}
				</div>
			</div>
		</div>
	);
}
