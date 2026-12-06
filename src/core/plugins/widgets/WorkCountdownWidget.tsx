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

			if (showCompact) {
				const hrs = Math.floor(remaining / 3600);
				const mins = Math.floor((remaining % 3600) / 60);
				const secs = remaining % 60;
				setPluginActivity(WORK_PLUGIN_ID, {
					active: true,
					priority: 40,
					left: t("marketplace.widgets.workCountdown.compactLeft"),
					right: `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`,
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

	return (
		<div className="flex h-full min-h-0 flex-col gap-2 overflow-y-auto px-1 select-none">
			{/* Top Bar: Schedule & Status Summary */}
			<div className="flex items-center justify-between border-b border-white/8 pb-1.5">
				<div className="flex items-center gap-3 min-w-0">
					<motion.div
						whileHover={{ rotate: 15 }}
						transition={{ type: "spring", stiffness: 400, damping: 20 }}
						className="flex size-9 shrink-0 items-center justify-center rounded-2xl bg-amber-500/18 text-amber-400"
					>
						{isOffWork ? <PartyPopperIcon size={19} /> : <CoffeeIcon size={19} />}
					</motion.div>
					<div className="min-w-0">
						<div className="flex items-center gap-2">
							<span className="text-[13px] font-semibold text-text">
								{isOffWork
									? t("marketplace.widgets.workCountdown.freeTime")
									: t("marketplace.widgets.workCountdown.title")}
							</span>
							<span className="rounded-full bg-amber-400/18 px-2 py-0.2 text-[10.5px] font-medium text-amber-300 shrink-0">
								{isOffWork
									? t(!shift ? "pluginQuality.nonWorkDay" : "marketplace.widgets.workCountdown.offWork")
									: t(beforeWork ? "pluginQuality.beforeWork" : "marketplace.widgets.workCountdown.chilling")}
							</span>
						</div>
						{shift && (
							<p className="text-[11px] text-text-faint">
								{t("marketplace.widgets.workCountdown.target", { start: startTimeStr, end: offTimeStr })}
							</p>
						)}
					</div>
				</div>

				{settings.weekendCountdown !== false && (
					<motion.span
						whileHover={{ scale: 1.05 }}
						transition={{ type: "spring", stiffness: 450, damping: 22 }}
						className="flex shrink-0 items-center gap-1.5 rounded-full bg-white/8 px-3 py-1 text-xs font-medium text-amber-300/90 border border-white/6 ml-2"
					>
						<SparklesIcon size={12} />
						<span>
							{weekend === 0
								? t("marketplace.widgets.workCountdown.weekendParty")
								: t("marketplace.widgets.workCountdown.weekendInDays", { n: weekend })}
						</span>
					</motion.span>
				)}
			</div>

			{/* Center & Sub-metrics Row (Desktop Enhanced) */}
			<div className="flex items-center justify-between pt-0.5">
				<div className="flex flex-col min-w-0 pr-4">
					{shift && (
						<span className="text-[10.5px] text-text-faint">
							{t(beforeWork ? "pluginQuality.untilWork" : "marketplace.widgets.workCountdown.remainingTitle")}
						</span>
					)}
					<div className="font-mono text-[28px]/[1.1] font-bold tracking-tight text-text tabular-nums">
						{isOffWork ? (
							<span className="text-[20px] text-amber-300">
								{t(!shift ? "pluginQuality.nonWorkDay" : "marketplace.widgets.workCountdown.achieved")}
							</span>
						) : (
							`${String(remHours).padStart(2, "0")}:${String(remMinutes).padStart(2, "0")}:${String(remSecs).padStart(2, "0")}`
						)}
					</div>
				</div>

				{/* 3 Metric Pills Side by Side with Tactile Hover */}
				<div className="flex items-center min-w-0 flex-wrap gap-1.5">
					<motion.div
						whileHover={{ scale: 1.05 }}
						transition={{ type: "spring", stiffness: 450, damping: 25 }}
						className="flex flex-col items-center rounded-xl bg-white/4 border border-white/5 px-3 py-1.5 min-w-[72px]"
					>
						<span className="text-[10px] text-text-faint">{t("marketplace.widgets.workCountdown.progress")}</span>
						<span className="font-mono text-xs font-bold text-amber-300 tabular-nums">{progress}%</span>
					</motion.div>
					<motion.div
						whileHover={{ scale: 1.05 }}
						transition={{ type: "spring", stiffness: 450, damping: 25 }}
						className="flex flex-col items-center rounded-xl bg-white/4 border border-white/5 px-3 py-1.5 min-w-[80px]"
					>
						<span className="text-[10px] text-text-faint">{t("marketplace.widgets.workCountdown.worked")}</span>
						<span className="font-mono text-xs font-bold text-text tabular-nums">
							{t("pluginQuality.workedTime", { h: Math.floor(elapsed / 3600), m: Math.floor((elapsed % 3600) / 60) })}
						</span>
					</motion.div>
					<motion.div
						whileHover={{ scale: 1.05 }}
						transition={{ type: "spring", stiffness: 450, damping: 25 }}
						className="flex flex-col items-center rounded-xl bg-white/4 border border-white/5 px-3 py-1.5 min-w-[76px]"
					>
						<span className="text-[10px] text-text-faint">{t("marketplace.widgets.workCountdown.status")}</span>
						<span className="text-xs font-semibold text-emerald-400">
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
				<div className="mt-0.5 flex items-center gap-2.5 px-0.5">
					<div className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
						<div
							className="h-full rounded-full transition-[width] duration-500"
							style={{
								width: `${Math.max(0, Math.min(100, progress))}%`,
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
