import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";

export async function verifyPublishedGeometry({ view, invoke, waitFor, sleep, edition }) {
	assert.equal(process.env.GITHUB_ACTIONS, "true");
	assert.equal(process.env.ISLAND_QA_PUBLISHED_GEOMETRY, "true");
	await invoke(view, "set_setting", { key: "module.monitor.enabled", value: true });
	await invoke(view, "set_setting", { key: "appearance.style", value: "windows" });
	const read = () =>
		view.evalCode(`(() => {
			const a=document.querySelector("[data-island-surface]"),b=document.querySelector("[data-pet-native-target]");
			if(!a||!b||!b.hasAttribute("data-hit-visual"))return null;
			const pos=(el)=>{const r=el.getBoundingClientRect();return {x:r.x+screenX,y:r.y+screenY,w:r.width,h:r.height};};
			return {main:pos(a),pet:pos(b),physicalScale:devicePixelRatio,title:a.textContent};
		})()`);
	await sleep(900);
	const before = await waitFor(async () => {
		const old = await read();
		return old && Math.abs(old.main.y + old.main.h - old.pet.y - old.pet.h) < 0.6 && old;
	}, "published resting native island geometry");
	const activities = (await invoke(view, "get_snapshot")).activities;
	const title = "Published native geometry witness";
	const alert = {
		id: "system.monitor.memory",
		source: "monitor",
		title,
		subtitle: "Synthetic only",
		icon: "warning",
		progress: 0.93,
		priority: 75,
		color: "#FFAA57",
		style: "standard",
		expand: true,
		updatedAt: Date.now(),
		expiresAt: Date.now() + 30000,
	};
	const push = (data) =>
		invoke(view, "plugin:event|emit", { event: "provider://update", payload: { id: "activities", data } });
	let open;
	try {
		open = await waitFor(async () => {
			await push({ ...activities, items: [alert] });
			await sleep(375);
			const a = await read();
			return (
				a?.title.includes(title) &&
				a.main.h > before.main.h + 16 &&
				Math.abs(a.main.y + a.main.h - a.pet.y - a.pet.h) < 0.6 &&
				a
			);
		}, "published expanded native island geometry");
	} finally {
		await push(activities);
	}
	assert(open.pet.y - before.pet.y > 12, "expected released 0.9.70 regression: pet descends");
	const jump = { x: open.pet.x - before.pet.x, y: open.pet.y - before.pet.y };
	const diag = {
		version: "0.9.70",
		edition,
		closed: { main: before.main, pet: before.pet },
		expanded: { main: open.main, pet: open.pet },
		physicalScale: before.physicalScale,
		jump,
	};
	console.log("Published installer geometry", JSON.stringify(diag));
	await writeFile(`official-0970-${edition}-geometry.json`, `${JSON.stringify(diag, null, 2)}\n`);
}
