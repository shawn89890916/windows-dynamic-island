import type { InstalledPlugin } from "./types";

export type PetChange = (snapshot: InstalledPlugin[]) => InstalledPlugin[];
type Step = (next: PetChange) => Promise<void>;

// Only the exact entry installed by this operation can be rolled back. The
// registry's CAS retry refreshes unrelated edits instead of restoring a snapshot.
export async function completePetSetup(
	previous: InstalledPlugin | undefined,
	candidate: InstalledPlugin,
	save: Step,
	provision: () => Promise<void>,
	start: () => Promise<void>,
) {
	const id = candidate.manifest.id;
	let owned = previous;
	async function change(next: InstalledPlugin | undefined) {
		const before = owned;
		await save((plugins) => {
			const entries = plugins.filter((p) => p.manifest.id === id);
			const current = entries[0];
			if (entries.length > 1 || JSON.stringify(current) !== JSON.stringify(before))
				throw Error("pluginSettingsConflict");
			if (!next) return plugins.filter((p) => p !== current);
			return current ? plugins.map((p) => (p === current ? next : p)) : [...plugins, next];
		});
		owned = next;
	}
	try {
		if (!previous)
			await change({
				...candidate,
				enabled: false,
				customSettings: { ...candidate.customSettings, allowSidecar: false },
			});
		await provision();
		if (!owned) throw Error("pluginSettingsConflict");
		if (!owned.enabled || owned.customSettings.allowSidecar !== true)
			await change({
				...owned,
				enabled: true,
				customSettings: { ...owned.customSettings, allowSidecar: true },
				settingsRevision: (owned.settingsRevision ?? 0) + 1,
			});
		await start();
	} catch (error) {
		if (owned !== previous) await change(previous);
		throw error;
	}
}
