import type { Translate } from "../../../core/i18n";
import type { UsageLimit } from "../common/types";

export interface LimitWindow {
	usedPct: number;
	windowMinutes: number | null;
	resetsAt: number | null;
}

export function codexWindows(t: Translate, ...slots: (LimitWindow | null | undefined)[]): UsageLimit[] {
	return slots
		.flatMap((w, i) => {
			if (!w || !Number.isFinite(w.usedPct) || w.usedPct < 0 || w.usedPct > 100) return [];
			const m = w.windowMinutes && w.windowMinutes > 0 ? w.windowMinutes : null;
			const label =
				m === 300
					? t("agents.limit.fiveHour")
					: m === 10080
						? t("agents.limit.sevenDay")
						: m == null
							? t("codex.unknownWindow")
							: t("codex.limitWindow", {
									time: m % 1440 === 0 ? `${m / 1440}d` : m % 60 === 0 ? `${m / 60}h` : `${m} min`,
								});
			return [
				{
					id:
						"codex-" +
						(m ?? "unknown") +
						(slots.slice(0, i).some((prev) => prev && (prev.windowMinutes || null) === m) ? `-${i}` : ""),
					label,
					usedPct: w.usedPct,
					windowMinutes: m,
					resetsAt: w.resetsAt ? w.resetsAt * 1000 : null,
				},
			];
		})
		.sort((a, b) => (a.windowMinutes ?? Infinity) - (b.windowMinutes ?? Infinity));
}
