type PetPortrait = { figure?: string; portrait?: string; state?: string; ai?: boolean };

/** Prefer the selected model's verified bridge portrait, including figures installed with the sidecar. */
export function dockedCompanionPortrait(pet: PetPortrait, previewPoses: Record<string, string>) {
	if (pet.portrait) return pet.portrait;
	if (pet.figure !== "ruian-wolf" || !previewPoses.idle) return undefined;
	const pose = pet.ai ? "waiting_approval" : pet.state === "sleepy" ? "low_battery" : (pet.state ?? "idle");
	return previewPoses[pose] ?? previewPoses.idle;
}
