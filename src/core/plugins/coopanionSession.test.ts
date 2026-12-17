import { expect, mock, test } from "bun:test";
import type { Snapshot } from "./coopanionModel";
import { resumePetSession } from "./coopanionSession";

function connection(snapshot: Snapshot | null) {
	let revision = 0;
	let current = true;
	return {
		start: mock(async () => {}),
		read: mock(async () => snapshot),
		current: () => current,
		revision: () => revision,
		apply: mock((_snapshot: Snapshot) => {}),
		change: () => {
			revision++;
		},
		remove: () => {
			current = false;
		},
	};
}

test("reads current placement when companion was already connected", async () => {
	const session = connection({ docked: true, nativeDock: true, hidden: true, figure: "ruian-wolf" });
	await resumePetSession(session);
	expect(session.start).toHaveBeenCalledTimes(1);
	expect(session.read).toHaveBeenCalledTimes(1);
	expect(session.apply).toHaveBeenCalledWith({ docked: true, nativeDock: true, hidden: true, figure: "ruian-wolf" });
});

test("a newer state event wins over the initial cached snapshot", async () => {
	const session = connection({ docked: true });
	session.read.mockImplementationOnce(async () => {
		session.change();
		return { docked: false };
	});
	await resumePetSession(session);
	expect(session.apply).not.toHaveBeenCalled();
});

test("never carries old state across bridge unmount or opt out", async () => {
	const session = connection({ docked: true });
	session.start.mockImplementationOnce(async () => {
		session.remove();
	});
	await resumePetSession(session);
	expect(session.read).not.toHaveBeenCalled();
	expect(session.apply).not.toHaveBeenCalled();
});

test("does not treat an absent or partial snapshot as a connected companion", async () => {
	for (const snapshot of [null, { offline: true }, { magnet: true }]) {
		const session = connection(snapshot);
		await resumePetSession(session);
		expect(session.apply).not.toHaveBeenCalled();
	}
});

test("preserves the distinct unsupported standalone-installation result", async () => {
	const session = connection(null);
	session.start.mockRejectedValueOnce(new Error("standalone-running"));
	await expect(resumePetSession(session)).rejects.toThrow("standalone-running");
	expect(session.read).not.toHaveBeenCalled();
});

test("waits out a component update, then automatically reads the saved placement", async () => {
	const session = connection({ docked: true });
	const onUpdating = mock(() => {});
	const wait = mock(async () => {});
	session.start.mockRejectedValueOnce(new Error("pet-update-in-progress"));
	await resumePetSession({ ...session, onUpdating, wait });
	expect(onUpdating).toHaveBeenCalledTimes(1);
	expect(wait).toHaveBeenCalledTimes(1);
	expect(session.start).toHaveBeenCalledTimes(2);
	expect(session.apply).toHaveBeenCalledWith({ docked: true });
});

test("revoking permission during an update prevents the next start attempt", async () => {
	const session = connection(null);
	session.start.mockRejectedValueOnce(new Error("pet-update-in-progress"));
	await resumePetSession({ ...session, wait: async () => session.remove() });
	expect(session.start).toHaveBeenCalledTimes(1);
	expect(session.read).not.toHaveBeenCalled();
});
