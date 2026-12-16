import assert from "node:assert/strict";
import test from "node:test";
import { intersects, magnet } from "../src-tauri/coopanion-runtime/web/island.js";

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
