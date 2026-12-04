import { Card, Row } from "../../components/ui/card";
import { useLocale, useT } from "../../core/i18n";
import type { PomodoroHistoryEntry } from "../../core/plugins/pluginActivityStore";

export function PomodoroStatistics({ snapshot }: { snapshot: unknown }) {
	const t = useT();
	const locale = useLocale();
	const entries =
		snapshot && typeof snapshot === "object" && "history" in snapshot && Array.isArray(snapshot.history)
			? snapshot.history.filter((entry): entry is PomodoroHistoryEntry =>
					Boolean(
						entry &&
							typeof entry === "object" &&
							Number.isFinite(entry.startedAt) &&
							Number.isFinite(entry.durationSeconds) &&
							entry.durationSeconds > 0,
					),
				)
			: [];
	const now = Date.now();
	const day = new Date();
	day.setHours(0, 0, 0, 0);
	const week = new Date(day);
	week.setDate(day.getDate() - ((day.getDay() + 6) % 7));
	const month = new Date(day.getFullYear(), day.getMonth(), 1);
	const sumSince = (date: Date) =>
		entries.reduce(
			(sum, entry) => sum + (entry.startedAt >= date.getTime() && entry.startedAt <= now ? entry.durationSeconds : 0),
			0,
		);
	const format = (seconds: number) =>
		t("pluginQuality.workedTime", { h: Math.floor(seconds / 3600), m: Math.floor((seconds % 3600) / 60) });
	const history = [...entries].sort((a, b) => b.startedAt - a.startedAt).slice(0, 8);

	return (
		<section className="flex flex-col gap-1.5" aria-labelledby="pomodoro-history-heading">
			<h2 id="pomodoro-history-heading" className="px-1 text-xs font-bold tracking-wider text-text-faint uppercase">
				{t("marketplace.widgets.pomodoro.history")} · {entries.length}
			</h2>
			<Card>
				<Row label={t("marketplace.widgets.pomodoro.today")}>{format(sumSince(day))}</Row>
				<Row label={t("marketplace.widgets.pomodoro.week")}>{format(sumSince(week))}</Row>
				<Row label={t("marketplace.widgets.pomodoro.month")}>{format(sumSince(month))}</Row>
			</Card>
			{history.length > 0 && (
				<Card>
					{history.map((entry) => (
						<Row
							key={`${entry.startedAt}-${entry.durationSeconds}`}
							label={entry.task || t("marketplace.widgets.pomodoro.focus")}
							desc={new Date(entry.startedAt).toLocaleString(locale)}
						>
							{format(entry.durationSeconds)}
						</Row>
					))}
				</Card>
			)}
		</section>
	);
}
