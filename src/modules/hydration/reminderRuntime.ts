export const HYDRATION_STORAGE_KEY = "island_hydration_runtime";
const MAX_PAUSED_REMAINING = 48 * 60 * 60 * 1000;

export interface ReminderRuntime {
	config: string;
	earliest: number | null;
	pausedRemaining: number | null;
}

function safeTime(value: unknown, max: number): value is number {
	return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= max;
}

export function parseReminderRuntime(value: unknown): ReminderRuntime | undefined {
	if (!value || typeof value !== "object") return undefined;
	const state = value as Partial<ReminderRuntime>;
	if (typeof state.config !== "string" || !/^\d+(?:\.\d+)?:(?:true|false):(?:true|false)$/.test(state.config))
		return undefined;
	if (state.earliest !== null && !safeTime(state.earliest, 8.64e15)) return undefined;
	if (state.pausedRemaining !== null && !safeTime(state.pausedRemaining, MAX_PAUSED_REMAINING)) return undefined;
	if (state.earliest !== null && state.pausedRemaining !== null) return undefined;
	return { config: state.config, earliest: state.earliest, pausedRemaining: state.pausedRemaining };
}

export function restoreReminderRuntime(
	value: unknown,
	config: string,
	autoStart: boolean,
	enabled: boolean,
	intervalMs: number,
	now: number,
): ReminderRuntime {
	const saved = parseReminderRuntime(value);
	if (enabled && saved?.config === config) return saved;
	return {
		config,
		earliest: enabled && autoStart ? now + intervalMs : null,
		pausedRemaining: null,
	};
}
