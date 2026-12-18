import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";

const file = (name) => readFileSync(new URL(`../src-tauri/coopanion-runtime/host/${name}`, import.meta.url), "utf8");
const supervisor = file("managed-main.cjs");
const start = supervisor.indexOf("if (process.env.ISLAND_OWNER_QUIT_PIPE");
const listener = supervisor.slice(start, supervisor.indexOf("app.on('before-quit'", start));
const key = "a".repeat(64);
const wire = `ISLAND-QUIT-V1 ${key}\n`;

function launch({ allowed = true, stops = [true] } = {}) {
	const stdin = new EventEmitter();
	stdin.pause = () => {};
	stdin.resume = () => {};
	let quits = 0;
	const core = {
		stop: async (...params) => {
			assert.deepEqual(params, [9000, 0, false]);
			return stops.shift();
		},
	};
	vm.runInNewContext(listener, {
		core,
		Buffer,
		process: { env: { ISLAND_OWNER_QUIT_PIPE: allowed ? "1" : "", ISLAND_BRIDGE_TOKEN: key }, stdin },
		app: {
			quit() {
				quits += 1;
			},
		},
	});
	return {
		write(data) {
			stdin.emit("data", Buffer.from(data));
		},
		count() {
			return quits;
		},
	};
}

test("private pipe accepts the exact authenticated command once even across chunks", async () => {
	const app = launch();
	for (const chunk of wire) app.write(chunk);
	await Promise.resolve();
	await Promise.resolve();
	assert.equal(app.count(), 1);
	app.write(wire);
	assert.equal(app.count(), 1);
});

test("unmanaged, truncated, and wrong commands do not quit", async () => {
	for (const [app, data] of [
		[launch({ allowed: false }), wire],
		[launch(), wire.slice(0, -1)],
		[launch(), `${wire}bad`],
		[launch(), wire.replace("a", "b")],
	]) {
		app.write(data);
		await Promise.resolve();
		assert.equal(app.count(), 0);
	}
});

test("a busy Core stays open and an authorized updater can retry", async () => {
	const app = launch({ stops: [false, true] });
	app.write(wire);
	await Promise.resolve();
	await Promise.resolve();
	assert.equal(app.count(), 0);
	app.write(wire);
	await Promise.resolve();
	await Promise.resolve();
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
