import { isTauri, providerAction } from "../bridge";
import { createStore } from "../island";

export interface PluginActivity {
	active?: boolean;
	/** Show in the persistent left split-island slot even when not owning the compact pill. */
	ambient?: boolean;
	priority?: number;
	left?: string;
	right?: string;
	/** Short text (<= 5 chars) rendered inside Apple Minimal circular orbs. */
	shortValue?: string;
	/** Secondary context shown below the primary value in Detailed Split pills. */
	sub?: string;
	activityKey?: string;
	peekDuration?: number;
	forceExpanded?: boolean;
	/** @deprecated The host selects a semantic panel preset. */
	panelSize?: { width: number; height: number };
	standalonePanel?: boolean;
	swipeActivityKey?: string;
	/** Percentage. Minimal compact activities report remaining progress for the ring. */
	progress?: number;
	/** Opt in to the ring and readout. Other activities retain their existing progress bars. */
	compactMinimal?: boolean;
	/** Capsule width in pixels at the default scale for the appearance style. */
	compactWidth?: number;
	paused?: boolean;
	accent?: string;
	icon?: string;
	useActivityIconInTabs?: boolean;
	sideLabel?: string;
	pulse?: boolean;
	compactControl?: "play" | "pause";
	sports?: {
		home: string;
		away: string;
		homeShort?: string;
		awayShort?: string;
		state?: "scheduled" | "live" | "half" | "finished" | "stopped" | "paused" | "penalties";
		score: string;
		clock: string;
		phase: string;
		sport: string;
		homeBadge: string;
		awayBadge: string;
	};
}

export interface PluginAlertPayload {
	id: string;
	title: string;
	subtitle?: string;
	caption?: string;
	icon?: string;
	color?: string;
	badge?: string;
	metric?: string;
	tag?: string;
	progress?: number;
	durationSecs?: number;
	priority?: number;
	expand?: boolean;
	action?: string;
}

export interface PluginAlertOptions {
	dedupeKey?: string;
	cooldownMs?: number;
}

const alertCooldowns = new Map<string, number>();

export function normalizePluginAlertId(id: string): string {
	const trimmed = id.trim();
	if (!trimmed) return "plugin.alert";
	const prefixed = trimmed.startsWith("plugin.") ? trimmed : `plugin.${trimmed}`;
	return prefixed.slice(0, 80);
}

export function resetPluginAlertCooldowns() {
	alertCooldowns.clear();
}

export async function pushPluginAlert(payload: PluginAlertPayload, options?: PluginAlertOptions): Promise<boolean> {
	const title = payload.title.trim();
	if (!title) return false;
	const dedupeKey = options?.dedupeKey?.trim();
	const cooldownMs = Math.max(0, options?.cooldownMs ?? 0);
	const now = Date.now();
	if (dedupeKey && cooldownMs > 0) {
		const last = alertCooldowns.get(dedupeKey);
		if (last !== undefined && now - last < cooldownMs) return false;
	}
	if (!isTauri) return false;
	const normalized: PluginAlertPayload = {
		...payload,
		id: normalizePluginAlertId(payload.id),
		title,
	};
	try {
		await providerAction("activities", "upsertPluginAlert", normalized);
		if (dedupeKey && cooldownMs > 0) alertCooldowns.set(dedupeKey, now);
		return true;
	} catch {
		return false;
	}
}
/** A reset/idle Pomodoro can change its persisted stage key during startup without starting a session. */
export function pluginAttentionKey(id: string, activity?: PluginActivity): string | undefined {
	if (id === "com.island.pomodoro" && !activity?.active) return undefined;
	return activity?.activityKey;
}

export const pluginActivities = createStore<Record<string, PluginActivity>>({});
export function setPluginActivity(id: string, value: PluginActivity | null) {
	const previous = pluginActivities.get()[id];
	if (!value && !previous) return;
	if (
		value &&
		previous &&
		(
			[
				"active",
				"ambient",
				"priority",
				"left",
				"right",
				"shortValue",
				"sub",
				"activityKey",
				"peekDuration",
				"forceExpanded",
				"standalonePanel",
				"swipeActivityKey",
				"progress",
				"compactMinimal",
				"compactWidth",
				"paused",
				"accent",
				"icon",
				"useActivityIconInTabs",
				"sideLabel",
				"pulse",
				"compactControl",
			] as const
		).every((key) => Object.is(previous[key], value[key])) &&
		previous.panelSize?.width === value.panelSize?.width &&
		previous.panelSize?.height === value.panelSize?.height &&
		JSON.stringify(previous.sports) === JSON.stringify(value.sports)
	)
		return;
	pluginActivities.set((s) => {
		const next = { ...s };
		if (value) next[id] = value;
		else delete next[id];
		return next;
	});
}
