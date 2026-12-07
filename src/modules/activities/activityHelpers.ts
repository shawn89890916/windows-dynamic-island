import type { Activity } from "./types";

/** Whether a card should render a circular battery ring instead of a linear progress bar. */
export function shouldRenderBatteryRing(activity: Pick<Activity, "progress" | "source" | "icon">): boolean {
	if (activity.progress == null) return false;
	return activity.source === "bluetooth" || activity.icon === "headphones" || activity.icon === "battery";
}

/** Whether an activity card exposes interactive system volume controls. */
export function isInteractiveVolumeActivity(activity: Pick<Activity, "source" | "style" | "progress">): boolean {
	return activity.source === "volume" && activity.style === "level" && activity.progress != null;
}

/** Resolve the trailing subtle tag shown on the right side of an expanded activity card. */
export function resolveActivityTag(
	activity: Pick<Activity, "tag" | "source">,
	apiPort?: number | null,
	compact = false,
): string | null {
	const explicit = activity.tag?.trim();
	if (explicit) return explicit;
	if (!compact && activity.source === "api" && apiPort) return `:${apiPort}`;
	return null;
}
