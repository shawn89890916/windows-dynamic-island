export const SETTINGS_NAVIGATION_KEY = "settings_navigate";
export const SETTINGS_HOME_EVENT = "settings://navigate-home";

export function resolveSettingsRoute(currentPath: string, requestedPath: string | null, resetToHome = false) {
	if (resetToHome) return "/";
	return requestedPath ?? currentPath;
}

// Explicit plugin navigation is a one-shot request, not a route to restore
// after closing the program. Clearing it does not touch timer data.
export function discardSettingsNavigation(storage: Pick<Storage, "removeItem"> = localStorage) {
	storage.removeItem(SETTINGS_NAVIGATION_KEY);
}

export function consumeSettingsNavigation(storage: Pick<Storage, "getItem" | "removeItem"> = localStorage) {
	const target = storage.getItem(SETTINGS_NAVIGATION_KEY);
	if (target !== null) discardSettingsNavigation(storage);
	return target;
}
