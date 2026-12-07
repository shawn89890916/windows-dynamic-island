/**
 * Island look: the visual style (`dynamic` / `windows`) and, in the Windows
 * Island style, the colored rim around the black island.
 */

import type { MessageKey } from "./i18n";
import { appearanceSettings, type IslandStyle, readSetting, type SplitIslandStyle, useSettings } from "./settings";

export interface BorderPreset {
	id: string;
	name: MessageKey;
	colors: string[];
}

/** "none" is the classic, barely-there hairline. */
export const BORDER_PRESETS: BorderPreset[] = [
	{ id: "none", name: "appearance.preset.none", colors: [] },
	{ id: "intelligence", name: "appearance.preset.intelligence", colors: ["#0894FF", "#C959DD", "#FF2E54", "#FF9004"] },
	{ id: "aurora", name: "appearance.preset.aurora", colors: ["#7F5AF0", "#2CB1FF", "#2CFF9E"] },
	{ id: "sunset", name: "appearance.preset.sunset", colors: ["#FF5F6D", "#FFC371"] },
	{ id: "ocean", name: "appearance.preset.ocean", colors: ["#00C6FF", "#0072FF"] },
	{ id: "claude", name: "appearance.preset.claude", colors: ["#D97757", "#F2B880"] },
	{ id: "neon", name: "appearance.preset.neon", colors: ["#FF00CC", "#3333FF"] },
	{ id: "mono", name: "appearance.preset.mono", colors: ["#FFFFFF", "#6E6E73"] },
	{ id: "cottonCandy", name: "appearance.preset.cottonCandy", colors: ["#F472B6", "#A78BFA"] },
	{ id: "forest", name: "appearance.preset.forest", colors: ["#34D399", "#0F766E"] },
	{ id: "ice", name: "appearance.preset.ice", colors: ["#A5F3FC", "#3B82F6"] },
	{ id: "ember", name: "appearance.preset.ember", colors: ["#F97316", "#DC2626"] },
	{ id: "citrus", name: "appearance.preset.citrus", colors: ["#FDE047", "#22C55E"] },
];

/** Colors offered for the custom two-color gradient. */
export const PALETTE = [
	"#FF453A",
	"#FF9F0A",
	"#FFD60A",
	"#30D158",
	"#22C55E",
	"#34D399",
	"#06B6D4",
	"#64D2FF",
	"#A5F3FC",
	"#0A84FF",
	"#3B82F6",
	"#5E5CE6",
	"#BF5AF2",
	"#A78BFA",
	"#F472B6",
	"#FF375F",
	"#F97316",
	"#DC2626",
	"#FFFFFF",
];

export const THICKNESSES = [1, 2, 3] as const;

export type BlurEffect = "none" | "subtle" | "moderate" | "ambient";

export interface Appearance {
	style: IslandStyle;
	splitStyle: SplitIslandStyle;
	tabsPosition: "top" | "bottom";
	/** Gradient stops; empty = classic hairline. */
	rim: string[];
	thickness: number;
	animate: boolean;
	glow: boolean;
	compactRim: boolean;
	idleClock: boolean;
	blurEffect: BlurEffect;
}

export function borderColors(border: string, custom: string[]): string[] {
	if (border === "custom") return custom.length >= 2 ? custom.slice(0, 2) : ["#BF5AF2", "#64D2FF"];
	return BORDER_PRESETS.find((p) => p.id === border)?.colors ?? [];
}

export function useAppearance(): Appearance {
	const s = useSettings();
	const style = readSetting(s, appearanceSettings.style) === "windows" ? "windows" : "dynamic";
	const splitStyle = readSetting(s, appearanceSettings.splitStyle) === "minimal" ? "minimal" : "detail";
	const tabsPosition = readSetting(s, appearanceSettings.tabsPosition) === "top" ? "top" : "bottom";
	const rawBlur = readSetting(s, appearanceSettings.blurEffect);
	const blurEffect: BlurEffect =
		rawBlur === "subtle" || rawBlur === "moderate" || rawBlur === "ambient" ? rawBlur : "none";
	return {
		style,
		splitStyle,
		tabsPosition,
		rim: borderColors(readSetting(s, appearanceSettings.border), readSetting(s, appearanceSettings.customColors)),
		thickness: Math.min(3, Math.max(1, Number(readSetting(s, appearanceSettings.thickness)) || 2)),
		animate: readSetting(s, appearanceSettings.animate),
		glow: readSetting(s, appearanceSettings.glow),
		compactRim: readSetting(s, appearanceSettings.compactRim),
		idleClock: readSetting(s, appearanceSettings.idleClock),
		blurEffect,
	};
}

/** CSS for the rim: a conic gradient (first color repeated, so it can spin seamlessly). */
export function rimBackground(colors: string[]) {
	if (!colors.length) return undefined;
	const stops = colors.length === 1 ? [colors[0], colors[0]] : [...colors, colors[0]];
	return `conic-gradient(from var(--rim-angle), ${stops.join(", ")})`;
}

/** Swatch fill for a preset in the settings. */
export function swatchBackground(colors: string[]) {
	if (!colors.length) return "#000";
	if (colors.length === 1) return colors[0];
	return `linear-gradient(135deg, ${colors.join(", ")})`;
}
