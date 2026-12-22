import { expect, test } from "bun:test";
import { fitGeometry, variantOf } from "../components/island/geometry";
import { expandedDimensions, minimum, overrides, sizeKey, updatedSizes } from "./moduleSizes";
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
	expect(get({ ...s, [on]: false })).toMatchObject({ width: 600, height: 247 });
	expect(get(s)).toMatchObject({ width: 720, height: 330 });
	s[sizeKey] = updatedSizes(s, "music", { width: undefined });
	expect(get(s)).toMatchObject({ width: 520, height: 330 });
	s[sizeKey] = updatedSizes(s, "music", { height: undefined });
	expect(s[sizeKey]).toEqual({ "third.party": { height: 318 } });
	expect(get({ ...s, [sizeKey]: {} }, "third.party")).toMatchObject(auto);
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
