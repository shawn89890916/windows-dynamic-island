import { petStartupIssue, type Snapshot } from "./coopanionModel";

const UPDATE_WAIT_MS = 11 * 60_000; // Component fetching can take up to 10 minutes.
const waitForUpdate = () => new Promise<void>((resolve) => setTimeout(resolve, 2400));

type Session = {
	start: () => Promise<unknown>;
	read: () => Promise<Snapshot | null>;
	current: () => boolean;
	revision: () => number;
	apply: (snapshot: Snapshot) => void;
	onUpdating?: () => void;
	wait?: typeof waitForUpdate;
};

/** Called after listening for updates. Start is idempotent and never replaces a healthy worker. */
export async function resumePetSession({
	start,
	read,
	current,
	revision,
	apply,
	onUpdating,
	wait = waitForUpdate,
}: Session) {
	const deadline = performance.now() + UPDATE_WAIT_MS;
	while (current()) {
		try {
			await start();
			break;
		} catch (error) {
			if (petStartupIssue(error) !== "petUpdateInProgress" || performance.now() >= deadline) throw error;
			if (!current()) return;
			onUpdating?.();
			await wait();
		}
	}
	if (!current()) return;
	const beforeRead = revision();
	const snapshot = await read().catch(() => null);
	// A WebView can restart after the first native event. Use the authenticated
	// cached state only if a newer event hasn't already arrived during the read.
	if (typeof snapshot?.docked === "boolean" && current() && revision() === beforeRead) apply(snapshot);
}
