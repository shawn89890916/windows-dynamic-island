import { getCurrentWindow } from "@tauri-apps/api/window";
import { command, isTauri } from "./bridge";

type Kind = "hydration" | "timer";
const pending = new Map<Kind, Promise<unknown>>();

/** Preserve action order when several timer actions arrive in one render. */
export function saveNativeTimerRuntime(kind: Kind, value: object): Promise<unknown> {
	if (!isTauri) return Promise.resolve();
	const write = () => command("save_timer_runtime", { kind, value });
	const operation = (pending.get(kind) ?? Promise.resolve()).then(write, write);
	pending.set(kind, operation);
	return operation;
}

export async function loadNativeTimerRuntime(kind: Kind): Promise<unknown> {
	if (!isTauri) return undefined;
	return command<unknown>("load_timer_runtime", { kind }).catch(() => undefined);
}

export function readLocalTimerValue(key: string): unknown {
	try {
		return JSON.parse(localStorage.getItem(key) ?? "null");
	} catch {
		return null;
	}
}

export function writeLocalTimerValue(key: string, value: object): boolean {
	try {
		localStorage.setItem(key, JSON.stringify(value));
		return true;
	} catch {
		return false;
	}
}

const TIMER_KEY = "island_timer_state";
const FLUSH_EVENT = "island://flush-timer-runtime";

/** Both the tray and About flow wait for the native checkpoint before installing. */
export async function startTimerRuntimeFlushListener() {
	if (!isTauri) return;
	const current = getCurrentWindow();
	if (current.label !== "island") return;
	await current.listen<number>(FLUSH_EVENT, async ({ payload: request }) => {
		const timer = readLocalTimerValue(TIMER_KEY);
		const timerWrite = isInstalledTimerSnapshot(timer) ? saveNativeTimerRuntime("timer", timer) : pending.get("timer");
		const results = await Promise.allSettled([timerWrite, pending.get("hydration")]);
		const saved = results.every((result) => result.status === "fulfilled");
		await command("confirm_timer_runtime_flush", { request, saved }).catch(() => {});
	});
}

let installedTimerPersistence: Promise<void> | undefined;

function isInstalledTimerSnapshot(value: unknown): value is object {
	if (!value || typeof value !== "object") return false;
	const timer = value as { timers?: unknown; durationSeconds?: unknown };
	return (Array.isArray(timer.timers) && timer.timers.length > 0) || typeof timer.durationSeconds === "number";
}

/**
 * Syncs the existing independently installed Timer package without requiring a
 * plugin upgrade. Restore before executing the package, which reads its
 * established WebView key as soon as it loads. Only changed snapshots touch
 * disk (the package itself does not save mere display ticks).
 */
export function startInstalledTimerPersistence(): Promise<void> {
	if (!isTauri || getCurrentWindow().label !== "island") return Promise.resolve();
	installedTimerPersistence ??= (async () => {
		let synchronized = "";
		let writing = false;
		const sync = () => {
			const state = readLocalTimerValue(TIMER_KEY);
			if (writing || !isInstalledTimerSnapshot(state)) return;
			const fingerprint = JSON.stringify(state);
			if (fingerprint === synchronized) return;
			writing = true;
			void saveNativeTimerRuntime("timer", state).then(
				() => {
					synchronized = fingerprint;
					writing = false;
				},
				() => {
					writing = false;
				},
			);
		};
		const durable = await loadNativeTimerRuntime("timer");
		// Normal reloads share WebView storage, which may contain an action that
		// happened just before shutdown. Native is the fallback if that profile
		// is unavailable or a new updater launch starts with an empty profile.
		if (isInstalledTimerSnapshot(durable)) {
			synchronized = JSON.stringify(durable);
			if (!isInstalledTimerSnapshot(readLocalTimerValue(TIMER_KEY))) writeLocalTimerValue(TIMER_KEY, durable);
		}
		sync();
		window.setInterval(sync, 250);
		window.addEventListener("pagehide", sync);
		document.addEventListener("visibilitychange", sync);
	})();
	return installedTimerPersistence;
}

/** The independent Pomodoro package already writes its revision to native
 * settings. Seed its legacy origin key before its first mount so applying
 * configured durations cannot win a race against that saved session. */
export async function restoreInstalledPomodoroBeforeLoad() {
	if (!isTauri || getCurrentWindow().label !== "island") return;
	const key = "island_pomodoro_state";
	const settings = await command<Record<string, unknown>>("get_settings").catch(() => undefined);
	const native = readPomodoroCheckpoint(settings?.["pomodoro.state"]);
	const local = readPomodoroCheckpoint(readLocalTimerValue(key));
	if (native && (!local || native.revision > local.revision)) writeLocalTimerValue(key, native);
}

function readPomodoroCheckpoint(value: unknown) {
	if (!value || typeof value !== "object") return undefined;
	const state = value as { mode?: unknown; revision?: unknown; timeLeft?: unknown };
	if (state.mode !== "work" && state.mode !== "break" && state.mode !== "longBreak") return undefined;
	if (typeof state.revision !== "number" || !Number.isSafeInteger(state.revision) || state.revision < 0)
		return undefined;
	if (typeof state.timeLeft !== "number" || !Number.isFinite(state.timeLeft) || state.timeLeft < 0) return undefined;
	return { ...state, revision: state.revision };
}
