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
		"grid h-7 min-w-7 shrink-0 place-items-center rounded-full px-1.5 text-[11px] font-medium text-text-dim hover:bg-white/8 hover:text-text disabled:opacity-25 focus-visible:outline focus-visible:outline-2";
	return (
		<div
			className="relative mx-auto flex h-full w-full max-w-[344px] min-w-0 flex-col items-center justify-center gap-1.5 px-2 pb-1 select-none"
			data-no-drag
			data-pomodoro-panel
		>
			{hasStarted ? (
				<div className="flex h-6 items-center gap-1.5 text-[11px] font-medium text-text-dim">
					<span aria-hidden="true" className="size-1.5 rounded-full" style={{ background: accent }} />
					{label}
				</div>
			) : (
				<div className="flex min-h-6 flex-wrap items-center justify-center gap-1.5">
					{cycles.map(([stage, key]) => (
						<button
							key={stage}
							type="button"
							aria-pressed={mode === stage}
							onClick={() => {
								if (mode !== stage) switchMode(stage);
							}}
							className="rounded-full px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap text-text-dim hover:text-text focus-visible:outline focus-visible:outline-2"
							style={mode === stage ? { color: accent, backgroundColor: "rgb(255 255 255 / 0.07)" } : undefined}
						>
							{t(key)}
						</button>
					))}
				</div>
			)}
			<div className="grid w-full grid-cols-[1fr_auto_1fr] items-center" data-pomodoro-dial>
				<button
					type="button"
					onClick={() => adjustTime(-60)}
					disabled={timeLeft <= 60}
					className={`${quiet} mr-3 justify-self-end tabular-nums`}
					aria-label={`−1 ${minute}`}
					title={`−1 ${minute}`}
				>
					−1
				</button>
				<span
					className={`font-semibold leading-none tracking-[-0.07em] tabular-nums text-text ${formattedTime.length > 5 ? "text-[46px]" : "text-[62px]"}`}
				>
					{formattedTime}
				</span>
				<button
					type="button"
					onClick={() => adjustTime(60)}
					disabled={timeLeft >= 180 * 60}
					className={`${quiet} ml-3 justify-self-start tabular-nums`}
					aria-label={`+1 ${minute}`}
					title={`+1 ${minute}`}
				>
					+1
				</button>
			</div>
			<div aria-hidden="true" className="h-0.5 w-28 overflow-hidden rounded-full bg-white/10">
				<div
					className="h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none"
					style={{ width: `${progress}%`, background: accent }}
				/>
			</div>
			<div className="grid w-full grid-cols-[1fr_auto_1fr] items-center pt-1">
				<div className="justify-self-end pr-2">
					{hasStarted && (
						<button
							type="button"
							onClick={reset}
							className={quiet}
							aria-label={t("marketplace.widgets.pomodoro.reset")}
							title={t("marketplace.widgets.pomodoro.reset")}
						>
							<RotateCcwIcon size={13} aria-hidden="true" />
						</button>
					)}
				</div>
				<button
					type="button"
					data-pomodoro-start
					onClick={isRunning ? pause : start}
					className={`flex h-8 min-w-[108px] items-center justify-center gap-1.5 rounded-full px-4 text-xs font-semibold whitespace-nowrap focus-visible:outline focus-visible:outline-2 ${isRunning ? "bg-white/12 text-text hover:bg-white/18" : isWork ? "bg-[#fda28c] text-[#291411] hover:bg-[#ffb7a5]" : "bg-[#75dfbc] text-[#10281f] hover:bg-[#92eacb]"}`}
				>
					{isRunning ? <PauseIcon size={13} aria-hidden="true" /> : <PlayIcon size={13} aria-hidden="true" />}
					{primary}
				</button>
				<div className="justify-self-start pl-2">
					{hasStarted && (
						<button
							type="button"
							onClick={skip}
							className={quiet}
							aria-label={t("marketplace.widgets.pomodoro.skip")}
							title={t("marketplace.widgets.pomodoro.skip")}
						>
							<SkipForwardIcon size={13} aria-hidden="true" />
						</button>
					)}
				</div>
			</div>
		</div>
	);
}
