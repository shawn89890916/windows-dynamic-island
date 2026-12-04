import { CoffeeIcon, PartyPopperIcon, SparklesIcon } from "lucide-react";
import { useEffect, useState } from "react";
import type { CalendarState } from "../../../modules/clock/types";
import { useProvider } from "../../bridge";
import { useT } from "../../i18n";
import { workSchedule } from "./workSchedule";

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

	const heading = isOffWork
		? "marketplace.widgets.workCountdown.title"
		: beforeWork
			? "pluginQuality.untilWork"
			: "marketplace.widgets.workCountdown.remainingTitle";
	const metrics = [
		[t("marketplace.widgets.workCountdown.progress"), `${progress}%`],
		[
			t("marketplace.widgets.workCountdown.worked"),
			t("pluginQuality.workedTime", {
				h: Math.floor(elapsed / 3600),
				m: Math.floor((elapsed % 3600) / 60),
			}),
		],
		...(!isOffWork && !beforeWork
			? [[t("marketplace.widgets.workCountdown.status"), t("marketplace.widgets.workCountdown.stableChilling")]]
			: []),
	];

	return (
		<section
			className="flex h-full min-h-0 flex-col gap-1.5 overflow-y-auto px-1 select-none"
			aria-label={t("marketplace.widgets.workCountdown.title")}
		>
			<header className="flex items-center justify-between gap-2 border-b border-white/8 pb-1.5">
				<div className="flex min-w-0 items-center gap-2">
					<div className="shrink-0 text-text-dim" aria-hidden="true">
						{isOffWork ? <PartyPopperIcon size={16} /> : <CoffeeIcon size={16} />}
					</div>
					<strong className="text-[13px]/tight font-semibold text-text">{t(heading)}</strong>
				</div>
				{settings.weekendCountdown !== false && (
					<span className="flex max-w-[38%] shrink-0 items-center gap-1 text-[11px]/tight text-text-dim">
						<SparklesIcon size={12} className="shrink-0" aria-hidden="true" />
						{weekend === 0
							? t("marketplace.widgets.workCountdown.weekendParty")
							: t("marketplace.widgets.workCountdown.weekendInDays", { n: weekend })}
					</span>
				)}
			</header>

			<div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1.5">
				<div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
					<p className="text-[30px]/none font-bold tracking-tight text-text tabular-nums">
						{isOffWork ? (
							<span className="text-[20px] text-amber-300">
								{t(!shift ? "pluginQuality.nonWorkDay" : "marketplace.widgets.workCountdown.achieved")}
							</span>
						) : (
							[remHours, remMinutes, remSecs].map((part) => String(part).padStart(2, "0")).join(":")
						)}
					</p>
					{shift && (
						<p className="text-[11px]/tight text-text-dim">
							<span className="sr-only">
								{t("marketplace.widgets.workCountdown.target", { start: startTimeStr, end: offTimeStr })}
							</span>
							<span aria-hidden="true">
								{startTimeStr}–{offTimeStr}
							</span>
						</p>
					)}
				</div>
				<dl className="flex min-w-0 gap-2">
					{metrics.map(([label, value]) => (
						<div key={label} className="min-w-0 border-s border-white/10 ps-2">
							<dt className="text-[11px]/tight text-text-dim">{label}</dt>
							<dd className="text-xs/tight font-semibold text-text tabular-nums">{value}</dd>
						</div>
					))}
				</dl>
			</div>
		</section>
	);
}
