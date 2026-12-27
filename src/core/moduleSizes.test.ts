import { expect, test } from "bun:test";
import { fitGeometry, variantOf } from "../components/island/geometry";
import { expandedDimensions, minimum, overrides, sizeKey, suggestedSize, updatedSizes } from "./moduleSizes";
import { generalSettings, type Values } from "./settings";

const on = generalSettings.adaptiveWidth.key;
const auto = { width: 520, height: 247 };
const get = (s: Values, id = "music") => expandedDimensions(s, id, auto);
test("independent overrides survive switching, disabling and reload", () => {
	let s: Values = { [on]: true };
	for (const width of [undefined, 720])
		for (const height of [undefined, 330]) {
			s[sizeKey] = updatedSizes(s, "music", { width, height });
			expect(get(s)).toMatchObject({ width: width ?? 520, height: height ?? 247 });
			expect(get(s, "other")).toMatchObject(auto);
		}
	s[sizeKey] = updatedSizes(s, "third.party", { height: 318 });
	s = JSON.parse(JSON.stringify(s));
	expect(get({ ...s, [on]: false })).toMatchObject({ width: 720, height: 330 });
	expect(get(s)).toMatchObject({ width: 720, height: 330 });
	s[sizeKey] = updatedSizes(s, "music", { width: undefined });
	expect(get(s)).toMatchObject({ width: 520, height: 330 });
	s[sizeKey] = updatedSizes(s, "music", { height: undefined });
	expect(s[sizeKey]).toEqual({ "third.party": { height: 318 } });
	expect(get({ ...s, [sizeKey]: {} }, "third.party")).toMatchObject(auto);
});
test("custom dimensions are independent of automatic width and preserve the user's layout", () => {
	const sizes = {
		music: { width: 400, height: 250 },
		"ai-agents": { width: 500, height: 330 },
		activities: { width: 400 },
		hydration: { width: 400 },
		monitor: { width: 400, height: 200 },
		launcher: { width: 500, height: 400 },
		"com.island.timer": { width: 470, height: 200 },
		"com.island.pomodoro": { width: 470 },
		"com.island.navopath": { width: 400, height: 300 },
		"com.island.schedule-assistant": { width: 400, height: 300 },
		"com.island.weather": { width: 400 },
		"third.party": { height: 210 },
	};
	for (const enabled of [false, true]) {
		const values = { [on]: enabled, [sizeKey]: sizes };
		for (const [id, axes] of Object.entries(sizes)) {
			expect(get(values, id)).toEqual({
				width: enabled ? 520 : 600,
				height: 247,
				...axes,
				fixedHeight: "height" in axes,
			});
		}
	}
});

test("plugin hints are bounded, per-axis and subordinate to user settings", () => {
	const hint = suggestedSize(auto, { width: 473.6, height: 215 });
	expect(hint).toEqual({ width: 474, height: 215 });
	expect(suggestedSize(auto, { width: NaN, height: -1 })).toEqual(auto);
	expect(suggestedSize(auto, { width: 1, height: 99999 })).toEqual({ width: 320, height: 380 });
	expect(suggestedSize(auto, { width: 99999 })).toEqual({ width: 640, height: 247 });
	expect(expandedDimensions({}, "plugin", hint)).toEqual({ ...hint, fixedHeight: false });
	expect(expandedDimensions({ [on]: false }, "plugin", hint)).toMatchObject({ width: 600, height: 215 });
	expect(expandedDimensions({ [sizeKey]: { plugin: { width: 400 } } }, "plugin", hint)).toMatchObject({
		width: 400,
		height: 215,
	});
});

test("invalid sizes fall back and minimums apply", () => {
	expect(overrides({ [sizeKey]: { music: { width: -2, height: NaN } } }, "music")).toEqual({});
	expect(overrides({ [sizeKey]: { music: { width: 1, height: 1 } } }, "music")).toEqual(minimum("music"));
});
test("fitting either appearance never changes saved logical dimensions", () => {
	const s = { [on]: true, [sizeKey]: { music: { width: 900, height: 600 } } };
	for (const style of ["windows", "dynamic"] as const) {
		const v = variantOf({ style, tabsPosition: "top" });
		for (const dpi of [1, 1.25, 1.5, 1.75, 2]) {
			const fit = fitGeometry(
				{ ...v.expanded, ...get(s) },
				{
					widthPercent: 100,
					heightPercent: 100,
					maxWidth: 800 / dpi,
					maxHeight: 500 / dpi,
					attachedNotch: style === "dynamic",
				},
			);
			expect(fit.width).toBeLessThanOrEqual(800 / dpi);
			expect(fit.height).toBeLessThanOrEqual(500 / dpi);
			expect(get(s)).toMatchObject({ width: 900, height: 600 });
		}
	}
});
