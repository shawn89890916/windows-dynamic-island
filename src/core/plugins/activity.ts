import { createStore } from "../island";

export interface PluginActivity {
	active?: boolean;
	priority?: number;
	left?: string;
	right?: string;
	activityKey?: string;
	peekDuration?: number;
	swipeActivityKey?: string;
	progress?: number;
	accent?: string;
	icon?: string;
	useActivityIconInTabs?: boolean;
	sideLabel?: string;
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
				"priority",
				"left",
				"right",
				"activityKey",
				"peekDuration",
				"swipeActivityKey",
				"progress",
				"accent",
				"icon",
				"useActivityIconInTabs",
				"sideLabel",
			] as const
		).every((key) => Object.is(previous[key], value[key])) &&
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
