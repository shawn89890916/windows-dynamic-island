import { expect, test } from "bun:test";
import type { Translate } from "../../../core/i18n";
import { codexWindows } from "./windows";

const t = ((key: string, args?: { time: string }) => args?.time ?? key) as Translate;
const w = (windowMinutes: number | null, usedPct = 0) => ({ windowMinutes, usedPct, resetsAt: 500 });
test("weekly in either slot keeps zero and reset time", () => {
	const weekly = codexWindows(t, w(10080), null);
	expect(weekly).toEqual(codexWindows(t, null, w(10080)));
	expect(weekly).toEqual([
		{ id: "codex-10080", label: "agents.limit.sevenDay", usedPct: 0, windowMinutes: 10080, resetsAt: 500000 },
	]);
});
test("order follows duration, never slot or subscription", () => {
	expect(codexWindows(t, w(10080), w(300, 35))).toEqual(codexWindows(t, w(300, 35), w(10080)));
	expect(codexWindows(t, w(90), w(2880), w(360), w(null)).map((v) => v.label)).toEqual([
		"90 min",
		"6h",
		"2d",
		"codex.unknownWindow",
	]);
	expect(codexWindows(t, null, undefined, w(300, -1), w(300, NaN))).toEqual([]);
});
