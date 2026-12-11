import { CoffeeIcon, PartyPopperIcon } from "lucide-react";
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
	const compactMode = String(settings.compactMode ?? "off");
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
				const shortValue =
					hrs > 0
						? `${hrs}h${String(mins).padStart(2, "0")}`
						: `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
				setPluginActivity(WORK_PLUGIN_ID, {
					active: true,
					priority: 40,
					left: t("marketplace.widgets.workCountdown.compactLeft"),
					right: `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`,
					shortValue,
					pulse: remaining <= 900,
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

	const status = t(
		!shift
			? "pluginQuality.nonWorkDay"
			: isOffWork
				? "marketplace.widgets.workCountdown.offWork"
				: beforeWork
					? "pluginQuality.beforeWork"
					: "marketplace.widgets.workCountdown.stableChilling",
	);
	const countdown = [remHours, remMinutes, remSecs].map((value) => String(value).padStart(2, "0")).join(":");
	const Icon = isOffWork ? PartyPopperIcon : CoffeeIcon;

	return (
		<section className="flex flex-col gap-1.5 px-1 py-1 select-none text-text">
			<header className="flex items-center justify-between gap-2 text-[11px]">
				<h2 className="flex min-w-0 items-center gap-1.5 font-semibold">
					<Icon size={14} className="shrink-0 text-amber-300" />
					{t("marketplace.widgets.workCountdown.title")}
				</h2>
				{settings.weekendCountdown !== false && (
					<span className="text-right text-amber-300">
						{weekend === 0
							? t("marketplace.widgets.workCountdown.weekendParty")
							: t("marketplace.widgets.workCountdown.weekendInDays", { n: weekend })}
					</span>
				)}
			</header>

			<div className="flex items-end justify-between gap-2">
				<div>
					{!isOffWork && (
						<div className="text-[10px] text-text-dim">
							{t(beforeWork ? "pluginQuality.untilWork" : "marketplace.widgets.workCountdown.remainingTitle")}
						</div>
					)}
					<div className="text-[23px]/none font-semibold tabular-nums">
						{isOffWork
							? t(!shift ? "pluginQuality.nonWorkDay" : "marketplace.widgets.workCountdown.achieved")
							: countdown}
					</div>
				</div>
				{shift && (
					<span className="shrink-0 pb-0.5 text-[11px] text-text-dim tabular-nums">
						{startTimeStr}–{offTimeStr}
					</span>
				)}
			</div>

			{shift && (
				<progress
					value={progress}
					max={100}
					aria-label={t("marketplace.widgets.workCountdown.progress")}
					className="h-1 w-full appearance-none overflow-hidden rounded-full bg-white/10 [&::-webkit-progress-bar]:bg-white/10 [&::-webkit-progress-value]:bg-amber-300"
				/>
			)}
			<dl className="grid grid-cols-3 gap-2 text-[11px]/tight">
				<div>
					<dt className="text-text-dim">{t("marketplace.widgets.workCountdown.progress")}</dt>
					<dd className="font-semibold text-amber-300 tabular-nums">{progress}%</dd>
				</div>
				<div>
					<dt className="text-text-dim">{t("marketplace.widgets.workCountdown.worked")}</dt>
					<dd className="font-semibold tabular-nums">
						{t("pluginQuality.workedTime", { h: Math.floor(elapsed / 3600), m: Math.floor((elapsed % 3600) / 60) })}
					</dd>
				</div>
				<div>
					<dt className="text-text-dim">{t("marketplace.widgets.workCountdown.status")}</dt>
					<dd className="font-semibold text-emerald-300">{status}</dd>
				</div>
			</dl>
		</section>
	);
}
