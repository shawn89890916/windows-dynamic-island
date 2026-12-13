import type { IslandMode } from "./types";

export type IslandOpenSource = "touch";

export function pointerOpenSource(pointerType: string | undefined): IslandOpenSource | undefined {
	return pointerType === "touch" || pointerType === "pen" ? "touch" : undefined;
}

/** A reminder may take over a panel that was already opened with a finger. */
export function canDismissTouchOpenedPanel(mode: IslandMode, touchOpened: boolean, automaticPopup: boolean) {
	return mode === "expanded" && touchOpened && !automaticPopup;
}
