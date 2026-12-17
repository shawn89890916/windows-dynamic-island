import type { Pet } from "../coopanionModel";

export type PanelPet = Pet & { hidden?: boolean };
export function nativePetControls(pet: PanelPet | null) {
	if (!pet || pet.place === "starting")
		return { state: pet?.updateInProgress ? "petUpdateInProgress" : "petConnecting", action: null } as const;
	if (pet.place === "offline") {
		return {
			state: pet.managedReconnectBlocked
				? "petManagedReconnectBlocked"
				: pet.standaloneOpen
					? "petStandaloneOpen"
					: "petOffline",
			action: "retry",
		} as const;
	}
	if (pet.busy) return { state: "petMoving", action: null } as const;
	if (pet.hidden)
		return {
			state: pet.retry ? "petRetry" : "petHidden",
			action: "show",
		} as const;
	const away = pet.place === "desktop";
	return {
		state: pet.retry ? "petRetry" : away ? "petOnDesktop" : "petOnIsland",
		action: away ? "dock" : "release",
	} as const;
}
