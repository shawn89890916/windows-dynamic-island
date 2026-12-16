import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";
import { listen, parse } from "../src-tauri/coopanion-runtime/host/island.cjs";
import { chooseIslandCue, magnet } from "../src-tauri/coopanion-runtime/web/island.js";
import {
	clipForWolfAction,
	knownPoses,
	makeWolfMotion,
	stockExpressions,
	stockMotions,
	wolfFile,
} from "../src-tauri/coopanion-runtime/web/ruian-wolf/wolf-motion.js";

const root = new URL("../src-tauri/coopanion-runtime/web/ruian-wolf/", import.meta.url);
const json = async (path) => JSON.parse(await readFile(new URL(path, root), "utf8"));
const catalog = await json("island-actions.json");
const figure = await json("figure.json");
const source = "dynamic-island";

test("every official action points to real native Wolf words and a distinct useful cue where appropriate", () => {
	const vocabulary = new Set(figure.vocab.map(({ id }) => id));
	assert.equal(stockExpressions.length, 19);
	assert.equal(stockMotions.length, 18);
	for (const [event, [state, word, fallback, wolfWord]] of Object.entries(catalog.events)) {
		assert.deepEqual(parse("/island/event", { event, source, motion: "low" }), {
			type: "event",
			state,
			word,
			fallback,
			wolfWord,
			motion: "low",
			priority:
				/^(hydration|timer|ai|calendar)\./.test(event) || event === "power.low_battery"
					? 3
					: event.startsWith("music.") || event === "notification.received"
						? 2
						: 1,
		});
		assert(vocabulary.has(wolfWord));
		assert(clipForWolfAction(wolfWord));
	}
	for (const { id, zh, en } of catalog.preview) {
		assert(vocabulary.has(id) && zh.length && en.length);
		assert(clipForWolfAction(id));
		assert.deepEqual(parse("/island/preview", { word: id, source, motion: "high" }), {
			type: "preview",
			word: id,
			motion: "high",
		});
	}
});

test("action channel carries categories only; preview and visibility reject unrelated input", () => {
	for (const request of [
		{ event: "illegal", source, motion: "high" },
		{ event: "notification.received", source, motion: "extreme" },
		{ event: "notification.received", source, motion: "high", text: "synthetic private text" },
		{ event: "calendar.upcoming", source: "different", motion: "high" },
	]) {
		assert.equal(parse("/island/event", request), undefined);
	}
	assert.equal(parse("/island/preview", { word: "invalid", source, motion: "high" }), undefined);
	assert.equal(parse("/island/visibility", { mode: "show", arbitrary: true }), undefined);
	assert.deepEqual(parse("/island/visibility", { mode: "hide" }), { type: "visibility", mode: "hide" });
});

test("automatic actions require the same verified loopback channel, with no downgrade", async () => {
	const token = "6".repeat(64);
	const actions = [];
	const bridge = listen({ token, callback: 49113, control: 0 }, (action) => !!actions.push(action));
	bridge.start();
	try {
		await new Promise((resolve, reject) => bridge.server.once("listening", resolve).once("error", reject));
		// A fixed synthetic fixture validates headers using the actual port and same parser.
		const port = bridge.server.address().port;
		// The server cannot use port=0 in its Host allowlist. Create a second one on the
		// now-unused ephemeral port to exercise the actual authenticated production form.
		await new Promise((resolve) => bridge.server.close(resolve));
		const authenticated = listen({ token, callback: 49113, control: port }, (action) => !!actions.push(action));
		authenticated.start();
		try {
			await new Promise((resolve, reject) => authenticated.server.once("listening", resolve).once("error", reject));
			const body = JSON.stringify({ event: "calendar.upcoming", source, motion: "low" });
			const call = (key) =>
				fetch(/* no data leaves the isolated process */ `http://127.0.0.1:${port}/island/event`, {
					method: "POST",
					headers: { "X-Island-Token": key },
					body,
				});
			assert.equal((await call("7".repeat(64))).status, 403);
			assert.equal(actions.length, 0);
			assert.equal((await call(token)).status, 204);
			assert.equal(actions[0].wolfWord, "wolf-calendar");
		} finally {
			await new Promise((resolve) => authenticated.server.close(resolve));
		}
	} finally {
		if (bridge.server.listening) await new Promise((resolve) => bridge.server.close(resolve));
	}
});

test("drag, airtime, landing, native conversation and idle hold distinct stage poses", () => {
	const motion = makeWolfMotion();
	const read = (frame) => motion.pose(frame);
	assert.equal(read({ mode: "idle" }), "idle");
	assert.equal(read({ mode: "drag", modeT: 0.05 }), "grab");
	assert.equal(read({ mode: "drag", modeT: 0.4 }), "dangle");
	assert.equal(read({ mode: "drag", modeT: 0.4, tilt: 24 }), "swing");
	assert.equal(read({ mode: "air", modeT: 0.12 }), "flight");
	assert.equal(read({ mode: "air", modeT: 0.41 }), "fall");
	assert.equal(read({ mode: "land", modeT: 0.03 }), "brace");
	assert.equal(read({ mode: "land", modeT: 0.2 }), "land");
	motion.signal({ listening: true });
	assert.equal(read({ mode: "idle" }), "listen");
	motion.signal({ listening: false, thinking: true });
	assert.equal(read({ mode: "idle" }), "think");
	motion.signal({ thinking: false });
	assert.equal(read({ mode: "idle", talk: 1 }), "talk-open");
	motion.update(0.12);
	assert.equal(read({ mode: "idle", talk: 1 }), "talk");
});

test("OS reduced motion wins, per-cue motion does not change the native setting", () => {
	const motion = makeWolfMotion(() => true);
	motion.signal({ motion: "high" });
	motion.word("wolf-music");
	const readings = Array.from({ length: 12 }, () => {
		motion.update(0.12);
		return motion.pose({ mode: "idle" });
	});
	assert.deepEqual([...new Set(readings)], ["music"]);

	const control = makeWolfMotion();
	control.signal({ motion: "high", islandMotion: "low" });
	control.word("dance");
	for (let i = 0; i < 10; i++) {
		control.update(0.1);
		assert.equal(control.pose({ mode: "idle" }), "dance-a");
	}
	control.word("dance");
	for (let i = 0; i < 5; i++) control.update(0.09);
	assert.equal(control.pose({ mode: "idle" }), "dance-b");
	assert(knownPoses.every((pose) => !wolfFile(pose).includes("/")));
});

test("host suppression abandons old flight, but a restored fresh target catches the next toss", () => {
	const rect = { x: 100, y: 70, width: 48, height: 40 };
	const fresh = { ...rect, x: 220 };
	const output = [];
	const tracker = magnet((value) => output.push(value));
	tracker.update({ type: "connected", rect });
	tracker.step("drag", { x: 124, y: 172 }, 3);
	tracker.release({ x: 124, y: 153 }, 7);
	tracker.update({ type: "visibility", armed: false, docked: false });
	tracker.step("air", { x: 124, y: 60, rx: 25, ry: 25 }, 43);
	tracker.update({ type: "bounds", rect: fresh });
	tracker.update({ type: "visibility", armed: true, docked: false, rect: fresh });
	tracker.step("air", { x: 244, y: 60, rx: 25, ry: 25 }, 50);
	assert(!output.includes("dock"));
	tracker.step("drag", { x: 244, y: 172 }, 80);
	tracker.release({ x: 244, y: 153 }, 90);
	tracker.step("air", { x: 244, y: 43, rx: 25, ry: 25 }, 135);
	assert.equal(output.filter((e) => e === "dock").length, 1);
});

test("an explicit preview outranks passive activity without queueing obsolete reactions", () => {
	const intentional = { word: "wolf-focus", priority: 4, until: 5000 };
	const notices = { word: "wolf-calendar", priority: 3, until: 5000 };
	const noisy = { word: "wolf-volume", priority: 1, until: 5400 };
	const otherNotice = { word: "wolf-finish", priority: 3, until: 5400 };
	assert.equal(chooseIslandCue(intentional, noisy, 1000), intentional);
	assert.equal(chooseIslandCue(noisy, intentional, 1000), intentional);
	assert.equal(chooseIslandCue(notices, noisy, 2000), notices);
	assert.equal(chooseIslandCue(notices, otherNotice, 2000), otherNotice);
	assert.equal(chooseIslandCue(intentional, noisy, 5010), noisy);
});

test("signed release embeds each real transparent Wolf pose and no unreviewed extras", {
	skip: process.env.STARRY_WOLF_REQUIRE_ART !== "1",
}, async () => {
	const actual = (await readdir(root)).filter((name) => /^wolf-[a-z0-9-]+\.webp$/.test(name)).sort();
	const expected = [...new Set(knownPoses.map(wolfFile).filter((name) => name.startsWith("wolf-")))].sort();
	assert.deepEqual(actual, expected);
	const provision = await readFile(new URL("../src-tauri/src/coopanion/provision.rs", import.meta.url), "utf8");
	assert(!provision.includes("PENDING_EXACT_REVIEWED_TREE"), "the verified portable tree must be pinned");
	let total = 0;
	for (const name of actual) {
		const pixels = await readFile(new URL(name, root));
		assert.equal(pixels.subarray(0, 4).toString(), "RIFF", name);
		assert.equal(pixels.subarray(8, 16).toString(), "WEBPVP8L", name);
		assert.equal(pixels[20], 0x2f, name);
		const frame = pixels.readUInt32LE(21);
		assert.equal((frame & 0x3fff) + 1, 512, name);
		assert.equal(((frame >>> 14) & 0x3fff) + 1, 512, name);
		assert.equal((frame >>> 28) & 1, 1, name);
		assert(provision.includes(`include_bytes!("../../coopanion-runtime/web/ruian-wolf/${name}")`), name);
		total += pixels.length;
	}
	assert(total <= 16 * 1024 * 1024, "Wolf pose budget");
});
