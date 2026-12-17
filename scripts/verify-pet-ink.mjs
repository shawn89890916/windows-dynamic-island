import assert from "node:assert/strict";
import { test } from "node:test";
import {
	alphaBounds,
	boundedRasterHeader,
	bundledInk,
	importedInk,
	verifiedInkAspect,
} from "../src-tauri/coopanion-runtime/web/dock-ink.js";
import { dockSizeLimit, nativeDockScale, parkedPoint } from "../src-tauri/coopanion-runtime/web/native-dock.js";

const screen = { x: 0, y: 0, width: 900, height: 600 };

for (const figure of ["ruian-wolf", "lxk", "yyq"]) {
	test(`${figure} has stable ink, peeking head and aligned feet on a 27px capsule`, () => {
		const pack = { id: figure, base: `/web/${figure}/` };
		const ink = bundledInk(pack);
		assert(ink);
		const rect = { x: 400, y: 32, width: 32, height: 27 };
		const nativeScale = dockSizeLimit(rect, screen, pack, 0.42, ink);
		const placement = parkedPoint(
			rect,
			screen,
			{ x: 390, y: 50, facing: 1, box: { x: 380, y: 24, w: 20, h: 26 } },
			ink,
			nativeScale,
		);
		const foot = placement.y - ink.foot * nativeScale;
		const head = foot - ink.height * nativeScale;
		assert(Math.abs(foot - (rect.y + rect.height - 1)) < 1e-6);
		assert(head <= rect.y - 1 && head >= rect.y - 6, `${figure} head at ${head}`);
		assert(ink.width * nativeScale < rect.width);
		assert(nativeDockScale(0.42, 0.5, nativeScale) < nativeScale, "user's small size stays small");
		assert.equal(dockSizeLimit({ ...rect, x: 550 }, screen, pack, 0.42, ink), nativeScale);
	});
}

test("a wide custom silhouette reserves width without breaking the anchor or stretching the sprite", () => {
	const ink = { width: 220, height: 102, fullHeight: 108, center: -10, foot: 4 };
	const aspect = verifiedInkAspect(ink);
	assert(aspect >= 2.3 && aspect <= 2.65);
	const rect = { x: 440, y: 32, width: Math.round(27 * aspect), height: 27 };
	const scale = dockSizeLimit(rect, screen, {}, 0.42, ink);
	assert(ink.width * scale < rect.width);
	assert(ink.height * scale > rect.height);
	assert.equal(verifiedInkAspect(null), null);
});

test("empty, tiny, or invalid alpha cannot determine stage geometry", () => {
	const transparent = new Uint8ClampedArray(128 * 128 * 4);
	assert.equal(alphaBounds(transparent, 128, 128), null);
	transparent[3] = 255;
	assert.equal(alphaBounds(transparent, 128, 128), null);
	for (let y = 20; y < 100; y++) for (let x = 25; x < 95; x++) transparent[(y * 128 + x) * 4 + 3] = 255;
	assert.deepEqual(alphaBounds(transparent, 128, 128), [25, 20, 95, 100]);
	assert.equal(alphaBounds(transparent, 132, 128), null);
	assert.equal(bundledInk({ id: "yyq", base: "/packs/yyq/" }), null);
});

test("unbounded images are rejected before decoding and non-local images are never fetched", async () => {
	const png = new Uint8Array(30);
	png[0] = 137;
	png.set(new TextEncoder().encode("PNG"), 1);
	png.set(new TextEncoder().encode("IHDR"), 12);
	const bytes = new DataView(png.buffer);
	bytes.setUint32(16, 512);
	bytes.setUint32(20, 512);
	assert.equal(boundedRasterHeader(png), true);
	bytes.setUint32(20, 24000);
	assert.equal(boundedRasterHeader(png), false);
	const loc = new URL("http://127.0.0.1:1550/pet");
	const refuse = () => {
		throw new Error("remote fetch should never be called");
	};
	assert.equal(
		await importedInk(
			{ base: "/packs/local/", dockGeometry: { idle: "https://other.example/idle.png" } },
			loc,
			{},
			refuse,
		),
		null,
	);
});
