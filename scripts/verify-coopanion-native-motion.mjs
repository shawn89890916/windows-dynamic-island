import assert from "node:assert/strict";
import test from "node:test";
import { intersects, magnet } from "../src-tauri/coopanion-runtime/web/island.js";
import {
	completesNativeDockGrab,
	dockFit,
	dockSizeLimit,
	fitIslandDialog,
	nativeDockScale,
	needsNativeParkPlacement,
	parkedPoint,
	startsNativeDockDrag,
} from "../src-tauri/coopanion-runtime/web/native-dock.js";

const rect = { x: 100, y: 70, width: 48, height: 40 };
function free() {
	const events = [];
	const m = magnet((value) => events.push(value));
	m.update({ type: "connected", rect });
	return { m, events };
}
const docks = (events) => events.filter((value) => value === "dock").length;

test("a real toss outside the capsule docks after the pet sweeps through the target", () => {
	const { m, events } = free();
	m.step("drag", { x: 125, y: 159 }, 5);
	m.release({ x: 125, y: 158 }, 6);
	assert.equal(docks(events), 0);
	m.step("drag", { x: 125, y: 158 }, 7); // the iframe can send the previous held frame
	m.step("air", { x: 125, y: 28, rx: 25, ry: 25 }, 40);
	assert.equal(docks(events), 1);
	m.step("air", { x: 124, y: 91 }, 55);
	assert.equal(docks(events), 1);
});
test("away, missed, unattended and stale trajectories stay off the island", () => {
	for (const frames of [
		[
			[125, 180, 20],
			[125, 222, 40],
		],
		[
			[192, 135, 20],
			[202, 70, 40],
		],
		[[125, 71, 999]],
	]) {
		const { m, events } = free();
		m.step("drag", { x: 125, y: 159 }, 5);
		m.release({ x: 125, y: 158 }, 6);
		for (const [x, y, t] of frames) m.step("air", { x, y }, t);
		assert.equal(docks(events), 0);
	}
	const { m, events } = free();
	m.step("air", { x: 125, y: 120 }, 20);
	m.step("air", { x: 125, y: 89 }, 40);
	assert.equal(docks(events), 0);
});
test("valid direct drop docks, but input lost or cancelled never docks", () => {
	const { m, events } = free();
	m.step("drag", { x: 125, y: 162 }, 5, { x: 125, y: 95 });
	m.release({ x: 125, y: 95 }, 6, true);
	assert.deepEqual(events, [true, false]);
	m.step("drag", { x: 125, y: 162 }, 7, { x: 125, y: 95 });
	m.release({ x: 125, y: 95 }, 8);
	assert.equal(docks(events), 1);
});
test("swept tests handle both directions and zero-length boundary samples", () => {
	assert(intersects(rect, { x: 124, y: 155 }, { x: 124, y: 42 }));
	assert(intersects(rect, { x: 189, y: 90 }, { x: 35, y: 90 }));
	assert(!intersects(rect, { x: 189, y: 49 }, { x: 35, y: 49 }));
	assert(intersects(rect, { x: rect.x, y: rect.y }));
});

test("skipped frames do not tunnel a fast real throw through the capsule", () => {
	const { m, events } = free();
	m.step("drag", { x: 125, y: 328, rx: 38, ry: 48 }, 5);
	m.release({ x: 125, y: 305 }, 6);
	m.step("air", { x: 125, y: 32, rx: 40, ry: 49 }, 65);
	assert.equal(docks(events), 1);
});
test("a real shape can reach a moving capsule, but an old or moving-only target never catches", () => {
	const next = { x: 100, y: 120, width: 48, height: 40 };
	{
		const { m, events } = free();
		m.step("drag", { x: 125, y: 320, rx: 32, ry: 55 }, 5);
		m.release({ x: 125, y: 300 }, 8);
		m.step("air", { x: 125, y: 221, rx: 34, ry: 56 }, 35);
		m.update({ type: "bounds", rect: next });
		m.step("air", { x: 125, y: 199, rx: 34, ry: 56 }, 50);
		assert.equal(docks(events), 1);
	}
	for (const sample of [
		{ x: 125, y: 55, rx: 22, ry: 24 },
		{ x: 125, y: 235, rx: 22, ry: 24 },
	]) {
		const { m, events } = free();
		m.step("drag", { x: 125, y: 235, rx: 22, ry: 24 }, 5);
		m.release({ x: 125, y: 228 }, 7);
		m.update({ type: "bounds", rect: { ...next, x: 320 } });
		m.step("air", sample, 45);
		assert.equal(docks(events), 0);
	}
});
test("land is a valid last swept frame only after real flight has started", () => {
	for (const mode of ["land", "idle"]) {
		const { m, events } = free();
		m.step("drag", { x: 125, y: 230 }, 5);
		m.release({ x: 125, y: 207 }, 6);
		m.step("air", { x: 125, y: 180 }, 45);
		m.step(mode, { x: 125, y: 35 }, 92);
		assert.equal(docks(events), mode === "land" ? 1 : 0);
	}
});

test("late iframe drag frames do not unpark a pet after pointer-up", () => {
	assert.equal(startsNativeDockDrag("drag", false, null), false);
	assert.equal(startsNativeDockDrag("drag", false, 1), false);
	assert.equal(startsNativeDockDrag("drag", true, 1), true);
	assert.equal(startsNativeDockDrag("land", true, 1), false);
	assert.equal(completesNativeDockGrab(false, 1, 1), true);
	assert.equal(completesNativeDockGrab(false, 1, 2), false);
	assert.equal(completesNativeDockGrab(false, null, null), false);
});

test("the native pet follows the capsule baseline and has only a small ear overhang", () => {
	const screen = { x: 0, y: 0, width: 1500, height: 900 };
	const capsule = { x: 246, y: 8, width: 64, height: 54 };
	const target = { ...capsule, y: 108 };
	assert.equal(dockFit(capsule, screen, 100, 75), dockFit(target, screen, 100, 75));
	const height = dockFit(capsule, screen, 100, 75) * 100;
	assert(height > 55 && height < 61);
	assert(dockFit({ ...capsule, y: 0 }, screen, 100, 75) * 100 < capsule.height);
	const point = parkedPoint(capsule, screen, { x: 790, y: 650, box: { x: 765, y: 596, w: 45, h: 56 } });
	assert.equal(point.x, 280.5);
	assert.equal(point.y + 2, capsule.y + capsule.height - 1);
});

test("island fit is absolute; the same saved size survives three rethrows, desktop and restart", () => {
	const screen = { x: 0, y: 0, width: 1500, height: 900 };
	const capsule = { x: 123, y: 4, width: 32, height: 27 };
	const base = 0.42;
	const profiles = [0.5, 1, 10].map((scale) => ({ scale }));
	for (const id of ["coo", "ruian-wolf", "local-custom"]) {
		const pack = { id, intrinsicScale: id === "local-custom" ? 2.5 : 1 };
		const onIsland = (scale, bounds = capsule) =>
			nativeDockScale(base, scale, dockSizeLimit(bounds, screen, pack, base));
		const [small, normal, huge] = profiles.map(({ scale }) => onIsland(scale));
		assert.equal(small, normal * 0.5);
		assert.equal(huge, normal, "the island cap never alters the desktop preference");
		assert(normal > 0.01);
		for (const profile of profiles) {
			const sameSize = onIsland(profile.scale);
			for (let i = 0; i < 3; i++) {
				const unparked = nativeDockScale(base, profile.scale, null);
				assert.equal(unparked, base * profile.scale);
				// Animated hitboxes are only for position and capture. Size has no frame input.
				assert.equal(onIsland(profile.scale, { ...capsule, x: capsule.x + 20 * i }), sameSize);
			}
			assert.equal(onIsland(JSON.parse(JSON.stringify(profile)).scale), sameSize);
		}
	}
});

test("at the largest saved size the native body's footprint still fits small and top-edge docks", () => {
	const screen = { x: -960, y: 0, width: 960, height: 720 };
	const base = 0.42;
	for (const y of [0, 4, 120]) {
		for (const [width, height] of [
			[16, 14],
			[32, 27],
			[64, 54],
		]) {
			const capsule = { x: -400, y, width, height };
			const pack = { id: "ruian-wolf", intrinsicScale: 1 };
			const s = nativeDockScale(base, 10, dockSizeLimit(capsule, screen, pack, base));
			assert(216 * s <= width - 4 + 0.001);
			assert(244 * s <= y + height - screen.y - 2 + 0.001);
			assert(244 * s <= height + Math.min(7, height * 0.12) - 1 + 0.001);
		}
	}
});

test("a settled toss is centered by the observed position, not a request ignored in flight", () => {
	const anchor = { x: 115, y: 73 };
	assert.equal(needsNativeParkPlacement({ mode: "air", x: 111.38, y: 69.5 }, anchor), false);
	assert.equal(needsNativeParkPlacement({ mode: "land", x: 111.38, y: 69.5 }, anchor), true);
	assert.equal(needsNativeParkPlacement({ mode: "idle", x: 115.05, y: 73.1 }, anchor), false);
	assert.equal(needsNativeParkPlacement({ mode: "drag", x: 83, y: 121 }, anchor), false);
});

test("tall managed dialogs leave the whole pet accessible at 200% zoom", () => {
	const desktop = fitIslandDialog(360, { y: 257, h: 101 }, 240);
	assert.deepEqual(desktop, { under: false, edge: 240, maxHeight: 232 });
	assert(desktop.edge < 257, "the dialog finishes above the real detached sprite");
	const docked = fitIslandDialog(360, { y: 2, h: 28 }, 0);
	assert.deepEqual(docked, { under: true, edge: 44, maxHeight: 308 });
	assert(docked.edge > 2 + 28 && docked.edge + docked.maxHeight === 352, "the full dock stays accessible");
	const large = fitIslandDialog(765, { y: 615, h: 101 }, 603);
	assert.deepEqual(large, { under: false, edge: 603, maxHeight: 595 });
	assert.equal(fitIslandDialog(360, null, 240), null);
	assert.equal(fitIslandDialog(360, { y: Number.NaN, h: 101 }, 240), null);
});
