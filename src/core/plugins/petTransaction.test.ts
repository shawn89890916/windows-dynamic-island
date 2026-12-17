import { expect, test } from "bun:test";
import { completePetSetup, type PetChange } from "./petTransaction";
import type { InstalledPlugin } from "./types";

const pet = {
	manifest: {
		id: "pet",
		name: "Pet",
		version: "1",
		description: "",
		author: { name: "Test" },
		category: "tools",
		icon: "PawPrint",
	},
	enabled: false,
	source: "marketplace",
	installedAt: 100,
	customSettings: { motion: "low", allowSidecar: false },
} as InstalledPlugin;
const other = { ...pet, manifest: { ...pet.manifest, id: "other" } };
const ok = async () => {};
const fail = async () => {
	throw Error("offline");
};
test("no persistent plugin or launch permission after failed provisioning", async () => {
	let rows: InstalledPlugin[] = [];
	const save = async (fn: PetChange) => {
		rows = fn(rows);
	};
	await expect(
		completePetSetup(
			undefined,
			pet,
			save,
			async () => {
				expect(rows[0]?.enabled).toBe(false);
				expect(rows[0]?.customSettings.allowSidecar).toBe(false);
				rows.push(other);
				await fail();
			},
			ok,
		),
	).rejects.toThrow("offline");
	expect(rows).toEqual([other]);
});
test("new and existing pets restore their exact prior state on startup failure", async () => {
	for (const old of [undefined, pet]) {
		let rows = old ? [old] : [];
		const save = async (fn: PetChange) => {
			rows = fn(rows);
		};
		await expect(completePetSetup(old, pet, save, ok, fail)).rejects.toThrow("offline");
		expect(rows).toEqual(old ? [old] : []);
	}
});
test("never revert concurrent user decisions", async () => {
	let rows = [pet];
	const save = async (fn: PetChange) => {
		rows = fn(rows);
	};
	const user = { ...pet, settingsRevision: 77 };
	await expect(
		completePetSetup(pet, pet, save, ok, async () => {
			rows = [user];
			await fail();
		}),
	).rejects.toThrow("pluginSettingsConflict");
	expect(rows).toEqual([user]);
});
test("explicit Pet setup starts after provisioning and keeps custom settings", async () => {
	let rows = [pet];
	const save = async (fn: PetChange) => {
		rows = fn(rows);
	};
	await completePetSetup(
		pet,
		pet,
		save,
		async () => {
			expect(rows[0]?.enabled).toBe(false);
		},
		async () => {
			expect(rows[0]?.enabled).toBe(true);
		},
	);
	expect(rows[0]?.customSettings).toEqual({ motion: "low", allowSidecar: true });
});
