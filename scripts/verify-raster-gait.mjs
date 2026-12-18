import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const root = new URL("../src-tauri/coopanion-runtime/web/", import.meta.url);
const load = (name) => readFile(new URL(name, root), "utf8");
const code = await load("raster-gait.js");
const { FOOT_CONTACT, chooseGaitPose, footingTransform, groundedTilt, yyqFootMotion } = await import(
	"data:text/javascript;base64," + Buffer.from(code).toString("base64")
);

test("each raster skin opts into its own measured shoe-width shadow", async () => {
	assert.deepEqual(
		Object.values(FOOT_CONTACT).map((m) => m.width),
		[74, 60, 39],
	);
	for (const [dir, skin] of [
		["ruian-wolf", "wolf"],
		["lxk", "lxk"],
		["yyq", "yyq"],
	]) {
		assert.match(await load(dir + "/figure.js"), new RegExp("FOOT_CONTACT\\." + skin));
	}
});

test("stride phase alternates images, and low speed or reduced motion returns to rest", () => {
	for (const mode of ["walk", "run"]) {
		const frame = (phase, speed = 50) => ({ mode, gait: { phase, speed } });
		assert.equal(chooseGaitPose(frame(0), false, "rest", ["a", "b"]), "a");
		assert.equal(chooseGaitPose(frame(Math.PI), false, "rest", ["a", "b"]), "b");
		assert.equal(chooseGaitPose(frame(Math.PI, 3), false, "rest", ["a", "b"]), "rest");
		assert.equal(chooseGaitPose(frame(Math.PI), true, "rest", ["a", "b"]), "rest");
	}
	assert.notEqual(yyqFootMotion(0, false, 65)[0].lift, yyqFootMotion(0, false, 65)[1].lift);
	assert.equal(yyqFootMotion(Math.PI, false, 65)[0].lift, 0);
});

test("fixes only desktop footing, retaining docked transforms unchanged", () => {
	assert.match(footingTransform("wolf", "step-a"), /scale\(-1 1\)/);
	assert.equal(footingTransform("wolf", "step-a", true), "");
	assert.equal(groundedTilt("walk", 5, 2, true), 7);
	assert.equal(groundedTilt("walk", 5, 2, false), 0);
	assert.equal(groundedTilt("land", 5, 2, false), 7);
});
