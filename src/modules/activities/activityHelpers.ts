import type { NotificationPreset } from "../../core/types";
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

/** Windows toasts belong to the transient peek and notification history, never a compact slot. */
export function pickActivitySlots<T extends Pick<Activity, "source" | "expiresAt" | "expand">>(items: readonly T[]) {
	const ongoing = items.filter((item) => item.expiresAt == null && item.source !== "notification");
	const alert =
		items.find((item) => item.expiresAt != null && item.expand) ?? items.find((item) => item.expiresAt != null);
	const compactAlert = items.find((item) => item.expiresAt != null && item.source !== "notification");
	return { alert, ongoing, top: compactAlert ?? ongoing[0] };
}

type PopupActivity = Pick<Activity, "id" | "icon" | "source" | "expand" | "expiresAt" | "progress">;

/** Only native transient activities receive event-specific visuals. */
export function activityPopupKind(a: PopupActivity) {
	if (a.expiresAt == null) return null;
	if (a.source === "notification") return "notification";
	if (a.source === "bluetooth" && a.icon === "headphones") {
		if (a.id.startsWith("system.bluetooth.disconnected:")) return "headphones-off";
		if (a.id.startsWith("system.bluetooth.low:")) return "headphones-low";
		if (a.id.startsWith("system.bluetooth.connected:")) return "headphones-on";
	}
	if (a.source === "battery" && a.id === "system.battery") {
		if (a.expand) return "battery-low";
		if (a.icon === "charging") return "charging";
		if (a.icon === "battery") return "unplugged";
	}
	return null;
}

/** Short system signals and full-text previews have different reading space. */
export function activityNotificationPreset(activity: PopupActivity): NotificationPreset {
	const kind = activityPopupKind(activity);
	const meter = ["volume", "brightness", "systemInput", "systemNetwork"].includes(activity.source);
	return (kind !== null && kind !== "notification") || meter ? "brief" : "message";
}

export function batteryWarningColor(progress: number | null, fallback: string) {
	return progress == null ? fallback : progress <= 0.1 ? "#FF453A" : progress <= 0.2 ? "#FF9F0A" : fallback;
}
