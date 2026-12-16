import catalog from "../../../src-tauri/coopanion-runtime/web/ruian-wolf/island-actions.json";

export const PET_REACTION_CHANNEL = "coopanion:action";
export type PetReaction = keyof typeof catalog.events;
export type PetMotion = "low" | "medium" | "high";
export const wolfPreviewActions = catalog.preview;

export function isPetReaction(value: unknown): value is PetReaction {
	return typeof value === "string" && Object.hasOwn(catalog.events, value);
}

export function petMotion(value: unknown, reduced: boolean): PetMotion {
	if (reduced || value === "low") return "low";
	return value === "medium" ? "medium" : "high";
}

/** Producers send an allowlisted category only; never alert, music or calendar text. */
export function reactPet(detail: PetReaction) {
	window.dispatchEvent(new CustomEvent(PET_REACTION_CHANNEL, { detail }));
}

export function petEventData(value: unknown, motion: PetMotion) {
	return isPetReaction(value) ? { event: value, motion, source: "dynamic-island" as const } : null;
}

/** Classify only known, live Island alerts; no payload text crosses the bridge. */
export function activityPetReaction(
	alert: { id: string; source: string; expand: boolean; expiresAt: number | null; icon?: string | null } | undefined,
): PetReaction | null {
	if (!alert || alert.expiresAt === null) return null;
	if (alert.id === "system.battery" && alert.source === "battery") {
		if (alert.expand) return "power.low_battery";
		if (alert.icon === "charging") return "power.charging";
	}
	if (alert.id === "system.volume" && alert.source === "volume")
		return alert.icon === "mute" ? "system.muted" : "system.volume";
	if (alert.id === "system.brightness" && alert.source === "brightness") return "system.brightness";
	if ((alert.id === "system.input" || alert.id === "system.caps") && alert.source === "systemInput")
		return "system.input";
	if (alert.source === "systemNetwork") {
		if (alert.id === "system.network") return "system.network";
		if (alert.id === "system.network.offline") return "system.offline";
	}
	if (alert.id.startsWith("system.bluetooth.") && alert.source === "bluetooth")
		return alert.id.startsWith("system.bluetooth.disconnected:") ? "system.audio_disconnected" : "system.audio_device";
	if (alert.id.startsWith("system.monitor.") && alert.source === "monitor") return "system.resource";
	if (alert.source === "notification") return "notification.received";
	return null;
}
