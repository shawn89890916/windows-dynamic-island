import { PANEL_PRESETS, panelPresetFor, SPECIAL_PANEL_PRESETS } from "../components/island/panelPresets";
import { readExpandedPanelWidth, type Values } from "./settings";

export const sizeKey = "island.expanded.moduleSizes";
export type Dimensions = { width: number; height: number };
export type Overrides = Partial<Dimensions>;
export function defaults(id: string) {
	return id === "music" ? SPECIAL_PANEL_PRESETS.music : PANEL_PRESETS[panelPresetFor(id)];
}
export function minimum(id: string) {
	const preset = defaults(id);
	return {
		width: Math.max(320, Math.round(preset.width * 0.625)),
		height: Math.max(144, Math.round(preset.height * 0.5)),
	};
}
function records(values: Values) {
	const map = values[sizeKey];
	return map && typeof map === "object" && !Array.isArray(map) ? (map as Record<string, Overrides>) : {};
}
export function overrides(values: Values, id: string): Overrides {
	const map = records(values);
	if (!Object.hasOwn(map, id)) return {};
	const result: Overrides = {};
	for (const axis of ["width", "height"] as const) {
		const n = map[id]?.[axis];
		if (typeof n === "number" && Number.isFinite(n) && n > 0) result[axis] = Math.max(minimum(id)[axis], Math.round(n));
	}
	return result;
}
export function updatedSizes(values: Values, id: string, patch: Overrides) {
	const map = { ...records(values) };
	const next = { ...overrides(values, id), ...patch };
	if (next.width === undefined && next.height === undefined) delete map[id];
	else map[id] = next;
	return map;
}
// Manifest dimensions are hints, never a fixed height for measured content.
export function suggestedSize(preset: Dimensions, hint?: Overrides): Dimensions {
	const axis = (value: number | undefined, fallback: number, min: number, max: number) =>
		typeof value === "number" && Number.isFinite(value) && value > 0
			? Math.max(min, Math.min(max, Math.round(value)))
			: fallback;
	return {
		width: axis(hint?.width, preset.width, 320, PANEL_PRESETS.spacious.width),
		height: axis(hint?.height, preset.height, 116, PANEL_PRESETS.spacious.height),
	};
}
export function expandedDimensions(values: Values, id: string | null, requested: Dimensions) {
	const custom = id ? overrides(values, id) : {};
	return {
		width: custom.width ?? readExpandedPanelWidth(values, requested.width),
		height: custom.height ?? requested.height,
		fixedHeight: custom.height !== undefined,
	};
}
