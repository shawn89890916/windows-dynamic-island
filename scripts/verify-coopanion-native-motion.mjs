import assert from "node:assert/strict";
import test from "node:test";
import { intersects, magnet } from "../src-tauri/coopanion-runtime/web/island.js";
import {
	completesNativeDockGrab,
	dockFit,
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
