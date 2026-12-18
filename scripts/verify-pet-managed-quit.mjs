import assert from "node:assert/strict";
import crypto, { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import nodePath from "node:path";
import test from "node:test";
import vm from "node:vm";

const file = (name) => readFileSync(new URL(`../src-tauri/coopanion-runtime/host/${name}`, import.meta.url), "utf8");
const supervisor = file("managed-main.cjs");
const start = supervisor.indexOf("// One-shot");
const listener = supervisor.slice(start, supervisor.indexOf("app.on('before-quit'", start));
const key = "a".repeat(64);
const proof = createHash("sha256").update(`island-owner-quit/v1:${key}`).digest("hex");

function launch({ allowed = true, stops = [true] } = {}) {
	let tick = () => {};
	let value = "";
	let quits = 0;
	const core = {
		stop: async (...params) => {
			assert.deepEqual(params, [9000, 0, false]);
			return stops.shift();
		},
	};
	const fixtures = {
		"node:path": nodePath,
		"node:crypto": crypto,
		"node:fs": {
			openSync: () => 1,
			readSync: (_, buffer) => {
				return Buffer.from(value).copy(buffer);
			},
			closeSync: () => {},
			unlinkSync: () => {
				value = "";
			},
		},
	};
	vm.runInNewContext(listener, {
		core,
		Buffer,
		require: (name) => fixtures[name],
		process: {
			env: { ISLAND_OWNER_QUIT_PATH: allowed ? "/local/.island-owner-aBc012/quit.v1" : "", ISLAND_BRIDGE_TOKEN: key },
		},
		app: {
			quit() {
				quits += 1;
			},
		},
		setInterval: (callback) => {
			tick = callback;
			return { unref() {} };
		},
		clearInterval: () => {
			tick = () => {};
		},
	});
	return {
		write: async (data) => {
			value = data;
			tick();
			await Promise.resolve();
			await Promise.resolve();
		},
		count: () => quits,
	};
}

test("private request accepts the precise proof once and retries a partial file", async () => {
	const app = launch();
	await app.write(proof.slice(0, -1));
	assert.equal(app.count(), 0);
	await app.write(proof);
	assert.equal(app.count(), 1);
	await app.write(proof);
	assert.equal(app.count(), 1);
});

test("unmanaged, oversized, and wrong requests do not quit", async () => {
	for (const [app, data] of [
		[launch({ allowed: false }), proof],
		[launch(), `${proof}bad`],
		[launch(), "0".repeat(64)],
	]) {
		await app.write(data);
		assert.equal(app.count(), 0);
	}
});

test("a busy Core stays open and an authorized updater can retry", async () => {
	const app = launch({ stops: [false, true] });
	await app.write(proof);
	assert.equal(app.count(), 0);
	await app.write(proof);
	assert.equal(app.count(), 1);
});

test("the real Core supervisor defers a timed-out cooperative quit without killing", async () => {
	const require = createRequire(import.meta.url);
	const module = { exports: {} };
	vm.runInNewContext(file("managed-core-host.cjs"), {
		clearTimeout,
		setTimeout,
		module,
		require: (path) => (path === "./core-env.cjs" ? {} : require(path)),
	});
	const { CoreHost } = module.exports;
	const supervisor = new CoreHost({});
	const child = new EventEmitter();
	let requested = 0;
	child.send = (message) => {
		assert.equal(message.type, "companion:shutdown");
		requested += 1;
	};
	child.kill = () => assert.fail("cooperative updater must never kill the process");
	supervisor.child = child;
	assert.equal(await supervisor.stop(1, 0, false), false);
	assert.equal(supervisor.child, child);
	assert.equal(supervisor.stopping, false);
	assert.equal(requested, 1);
	child.send = () => setImmediate(() => child.emit("exit"));
	assert.equal(await supervisor.stop(60, 0, false), true);
});
