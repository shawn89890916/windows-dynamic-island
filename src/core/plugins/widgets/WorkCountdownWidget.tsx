import { CoffeeIcon, PartyPopperIcon, SparklesIcon } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { useT } from "../../../core/i18n";
import type { CalendarState } from "../../../modules/clock/types";
import { useProvider } from "../../bridge";
import { pushPluginAlert, setPluginActivity } from "../activity";
import { workSchedule } from "./workSchedule";

const WORK_PLUGIN_ID = "com.island.work-countdown";
const OFF_WORK_ALERT_DATE_KEY = "island.work_countdown.off_work_alert_date";

function todayDateStamp(date: Date) {
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function WorkCountdownBackground({ settings }: { settings: Record<string, unknown> }) {
	const t = useT();
	const offTimeStr = String(settings.offWorkTime ?? "18:00");
	const startTimeStr = String(settings.workStartTime ?? "09:00");
	const workDays = String(settings.workDays ?? "1,2,3,4,5");
	const compactMode = String(settings.compactMode ?? "lastHour");
	const holidayCalendars = String(settings.holidayCalendars ?? "");
	const calendar = useProvider<CalendarState>("calendar");
	const prevRemainingRef = useRef<number | null>(null);

	useEffect(() => {
		let timer: number | undefined;
		const tick = () => {
			window.clearTimeout(timer);
			const now = new Date();
			const calendars = holidayCalendars
				.split(",")
				.map((k) => k.trim().toLowerCase())
				.filter(Boolean);
			const isHoliday = (day: Date) =>
				calendar?.events.some(
					(event) =>
						event.allDay &&
						event.start <= day.getTime() &&
						day.getTime() < event.end &&
						calendars.some(
							(key) =>
								key === event.calendar.toLowerCase() ||
								key === calendar.calendars.find((entry) => entry.key === event.calendar)?.name.toLowerCase(),
						),
				) ?? false;

			const { shift, remaining, progress } = workSchedule(now, startTimeStr, offTimeStr, workDays, isHoliday);
			const prevRemaining = prevRemainingRef.current;
			prevRemainingRef.current = shift ? remaining : null;

			if (shift && prevRemaining !== null && prevRemaining > 0 && remaining <= 0) {
				const stamp = todayDateStamp(now);
				let alreadyShown = false;
				try {
					alreadyShown = localStorage.getItem(OFF_WORK_ALERT_DATE_KEY) === stamp;
					if (!alreadyShown) localStorage.setItem(OFF_WORK_ALERT_DATE_KEY, stamp);
				} catch {
					// Ignore storage restrictions.
				}
				if (!alreadyShown) {
					void pushPluginAlert({
						id: "plugin.work.off",
						caption: t("marketplace.widgets.workCountdown.title"),
						title: t("marketplace.widgets.workCountdown.achieved"),
						badge: "100%",
						metric: "🎉",
						subtitle: t("marketplace.widgets.workCountdown.offWorkSubtitle"),
						color: "#34D399",
						icon: "star",
						expand: true,
						priority: 68,
						durationSecs: 8,
					});
				}
			}

			const inShift = Boolean(shift && now >= shift.startAt && remaining > 0);
			const showCompact =
				compactMode === "always" ? inShift : compactMode === "lastHour" ? inShift && remaining <= 3600 : false;
			const showAmbient = inShift && compactMode !== "never";

			if (showCompact || showAmbient) {
				const hrs = Math.floor(remaining / 3600);
				const mins = Math.floor((remaining % 3600) / 60);
				const secs = remaining % 60;
				const shortValue = hrs > 0 ? `${hrs}h${String(mins).padStart(2, "0")}` : `${mins}m`;
				setPluginActivity(WORK_PLUGIN_ID, {
					active: showCompact,
					ambient: showAmbient,
					priority: 40,
					left: t("marketplace.widgets.workCountdown.compactLeft"),
					right: `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`,
					shortValue,
					sub: `${progress}%`,
					pulse: inShift && remaining <= 900,
					progress,
					accent: remaining <= 900 ? "#34D399" : "#FFA726",
					icon: "Coffee",
				});
			} else {
				setPluginActivity(WORK_PLUGIN_ID, null);
			}

			timer = window.setTimeout(tick, inShift ? 1000 : 30_000);
		};

		tick();
		return () => window.clearTimeout(timer);
	}, [offTimeStr, startTimeStr, workDays, compactMode, holidayCalendars, calendar, t]);

	useEffect(() => () => setPluginActivity(WORK_PLUGIN_ID, null), []);
	return null;
}

export function WorkCountdownWidget({ settings }: { settings: Record<string, unknown> }) {
	const t = useT();
	const offTimeStr = String(settings.offWorkTime ?? "18:00");
	const startTimeStr = String(settings.workStartTime ?? "09:00");

	const [now, setNow] = useState(new Date());

	useEffect(() => {
		const interval = setInterval(() => setNow(new Date()), 1000);
		return () => clearInterval(interval);
	}, []);

	const calendar = useProvider<CalendarState>("calendar");
	const calendars = String(settings.holidayCalendars ?? "")
		.split(",")
		.map((key) => key.trim().toLowerCase())
		.filter(Boolean);
	const isHoliday = (day: Date) =>
		calendar?.events.some(
			(event) =>
				event.allDay &&
				event.start <= day.getTime() &&
				day.getTime() < event.end &&
				calendars.some(
					(key) =>
						key === event.calendar.toLowerCase() ||
						key === calendar.calendars.find((entry) => entry.key === event.calendar)?.name.toLowerCase(),
				),
		) ?? false;
	const { shift, elapsed, remaining, progress, weekend } = workSchedule(
		now,
		startTimeStr,
		offTimeStr,
		String(settings.workDays ?? "1,2,3,4,5"),
		isHoliday,
	);
	const isOffWork = !shift || remaining <= 0;
	const beforeWork = Boolean(shift && now < shift.startAt);
	const seconds = beforeWork && shift ? Math.ceil((+shift.startAt - +now) / 1000) : remaining;
	const remHours = Math.floor(seconds / 3600);
	const remMinutes = Math.floor((seconds % 3600) / 60);
	const remSecs = seconds % 60;

	const clampedProgress = Math.max(0, Math.min(100, progress));
	const ringRadius = 22;
	const ringCircumference = 2 * Math.PI * ringRadius;
	const ringOffset = ringCircumference * (1 - (isOffWork ? 100 : clampedProgress) / 100);
	const accentColor = !shift ? "#94A3B8" : isOffWork || remaining <= 900 ? "#34D399" : "#F59E0B";

	return (
		<div className="flex h-full min-h-0 flex-col justify-between gap-2.5 px-2 py-1 select-none">
			{/* Top Bar: Schedule & Status Summary */}
			<div className="flex items-center justify-between gap-2 border-b border-white/8 pb-2">
				<div className="flex min-w-0 items-center gap-2.5">
					<motion.div
						whileHover={{ rotate: 12 }}
						transition={{ type: "spring", stiffness: 400, damping: 20 }}
						className="flex size-8.5 shrink-0 items-center justify-center rounded-2xl border border-amber-400/25 bg-amber-500/14 text-amber-400"
					>
						{isOffWork ? <PartyPopperIcon size={17} /> : <CoffeeIcon size={17} />}
					</motion.div>
					<div className="min-w-0">
						<div className="flex items-center gap-2">
							<span className="truncate text-[13px] font-semibold text-text">
								{isOffWork
									? t("marketplace.widgets.workCountdown.freeTime")
									: t("marketplace.widgets.workCountdown.title")}
							</span>
							<span className="shrink-0 rounded-full bg-amber-400/18 px-2 py-0.5 text-[10px] font-medium text-amber-300">
								{isOffWork
									? t(!shift ? "pluginQuality.nonWorkDay" : "marketplace.widgets.workCountdown.offWork")
									: t(beforeWork ? "pluginQuality.beforeWork" : "marketplace.widgets.workCountdown.chilling")}
							</span>
						</div>
						{shift && (
							<p className="truncate text-[11px] text-text-faint">
								{t("marketplace.widgets.workCountdown.target", { start: startTimeStr, end: offTimeStr })}
							</p>
						)}
					</div>
				</div>

				{settings.weekendCountdown !== false && (
					<motion.span
						whileHover={{ scale: 1.04 }}
						transition={{ type: "spring", stiffness: 450, damping: 22 }}
						className="flex shrink-0 items-center gap-1.5 rounded-full border border-white/8 bg-white/[0.06] px-3 py-1 text-[11px] font-medium text-amber-300/90"
					>
						<SparklesIcon size={11} />
						<span>
							{weekend === 0
								? t("marketplace.widgets.workCountdown.weekendParty")
								: t("marketplace.widgets.workCountdown.weekendInDays", { n: weekend })}
						</span>
					</motion.span>
				)}
			</div>

			{/* Center 3-Zone Hero Row (Pomodoro-style ring + tabular countdown + 3 metric pills) */}
			<div className="flex flex-1 min-h-0 items-center justify-between gap-4">
				<div className="flex min-w-0 items-center gap-3.5">
					<div className="relative flex size-14 shrink-0 items-center justify-center">
						<svg className="size-14 -rotate-90" viewBox="0 0 56 56" aria-hidden="true">
							<circle cx="28" cy="28" r={ringRadius} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="4" />
							<circle
								cx="28"
								cy="28"
								r={ringRadius}
								fill="none"
								stroke={accentColor}
								strokeWidth="4"
								strokeLinecap="round"
								strokeDasharray={ringCircumference}
								strokeDashoffset={ringOffset}
								style={{ transition: "stroke-dashoffset 0.6s ease" }}
							/>
						</svg>
						<span className="absolute font-mono text-[11px] font-bold text-text tabular-nums">
							{isOffWork ? "100%" : `${clampedProgress}%`}
						</span>
					</div>

					<div className="flex min-w-0 flex-col">
						{shift && (
							<span className="text-[10.5px] font-medium text-text-faint">
								{t(beforeWork ? "pluginQuality.untilWork" : "marketplace.widgets.workCountdown.remainingTitle")}
							</span>
						)}
						<div className="font-mono text-[28px]/[1.1] font-bold tracking-tight text-text tabular-nums">
							{isOffWork ? (
								<span className="text-[20px] text-emerald-300">
									{t(!shift ? "pluginQuality.nonWorkDay" : "marketplace.widgets.workCountdown.achieved")}
								</span>
							) : (
								`${String(remHours).padStart(2, "0")}:${String(remMinutes).padStart(2, "0")}:${String(remSecs).padStart(2, "0")}`
							)}
						</div>
					</div>
				</div>

				{/* 3 Metric Pills */}
				<div className="grid shrink-0 grid-cols-3 gap-2">
					<motion.div
						whileHover={{ scale: 1.04 }}
						transition={{ type: "spring", stiffness: 450, damping: 25 }}
						className="flex min-w-[70px] flex-col items-center rounded-2xl border border-white/8 bg-white/[0.04] px-3 py-2"
					>
						<span className="text-[10px] text-text-faint">{t("marketplace.widgets.workCountdown.progress")}</span>
						<span className="mt-0.5 font-mono text-xs font-bold text-amber-300 tabular-nums">{progress}%</span>
					</motion.div>
					<motion.div
						whileHover={{ scale: 1.04 }}
						transition={{ type: "spring", stiffness: 450, damping: 25 }}
						className="flex min-w-[78px] flex-col items-center rounded-2xl border border-white/8 bg-white/[0.04] px-3 py-2"
					>
						<span className="text-[10px] text-text-faint">{t("marketplace.widgets.workCountdown.worked")}</span>
						<span className="mt-0.5 font-mono text-xs font-bold text-text tabular-nums">
							{t("pluginQuality.workedTime", { h: Math.floor(elapsed / 3600), m: Math.floor((elapsed % 3600) / 60) })}
						</span>
					</motion.div>
					<motion.div
						whileHover={{ scale: 1.04 }}
						transition={{ type: "spring", stiffness: 450, damping: 25 }}
						className="flex min-w-[76px] flex-col items-center rounded-2xl border border-white/8 bg-white/[0.04] px-3 py-2"
					>
						<span className="text-[10px] text-text-faint">{t("marketplace.widgets.workCountdown.status")}</span>
						<span className="mt-0.5 truncate text-xs font-semibold text-emerald-400">
							{t(
								!shift
									? "pluginQuality.nonWorkDay"
									: isOffWork
										? "marketplace.widgets.workCountdown.offWork"
										: beforeWork
											? "pluginQuality.beforeWork"
											: "marketplace.widgets.workCountdown.stableChilling",
							)}
						</span>
					</motion.div>
				</div>
			</div>

			{shift && (
				<div className="flex shrink-0 items-center gap-2.5 px-0.5">
					<div className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
						<div
							className="h-full rounded-full transition-[width] duration-500"
							style={{
								width: `${clampedProgress}%`,
								background: "linear-gradient(90deg, #F59E0B, #34D399)",
							}}
						/>
					</div>
					<span className="font-mono text-[10px] font-semibold text-text-dim tabular-nums">{progress}%</span>
				</div>
			)}
		</div>
	);
}
