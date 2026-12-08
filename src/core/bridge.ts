/**
 * Frontend side of the provider hub (see `src-tauri/src/hub.rs`).
 *
 * Every provider publishes its state under an id; `useProvider(id)` returns the
 * latest value and re-renders on change. Outside Tauri (plain `bun run dev` in a
 * browser) a mock feed is used so the UI can be designed without the backend.
 */

import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { useEffect, useRef, useSyncExternalStore } from "react";

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

type Listener = () => void;
const state = new Map<string, unknown>();
const listeners = new Set<Listener>();
const localEvents = new Map<string, Set<(payload: unknown) => void>>();

function notify() {
	for (const l of listeners) l();
}

function subscribe(listener: Listener) {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

/** Set a provider's state locally (used by the browser mock). */
export function publishLocal(id: string, data: unknown) {
	state.set(id, data);
	notify();
}

/** Emit an event locally (used by the browser mock). */
export function emitLocal(event: string, payload: unknown) {
	for (const h of localEvents.get(event) ?? []) h(payload);
}

let started = false;
let diagnosticsHandlersInstalled = false;

function installDiagnosticsHandlers() {
	if (diagnosticsHandlersInstalled || !isTauri) return;
	diagnosticsHandlersInstalled = true;
	window.addEventListener("error", () => {
		void command("diagnostics_frontend_error", {
			category: "rendering",
			message: "A frontend WebView rendering error occurred.",
		}).catch(() => {});
	});
	window.addEventListener("unhandledrejection", () => {
		void command("diagnostics_frontend_error", {
			category: "rendering",
			message: "An unhandled frontend WebView error occurred.",
		}).catch(() => {});
	});
}

export async function startBridge() {
	if (started) return;
	started = true;

	if (!isTauri) {
		const { startMock } = await import("./mock");
		startMock();
		return;
	}
	installDiagnosticsHandlers();

	await listen<{ id: string; data: unknown }>("provider://update", (e) => {
		state.set(e.payload.id, e.payload.data);
		notify();
	});
	const snapshot = await invoke<Record<string, unknown>>("get_snapshot");
	for (const [id, data] of Object.entries(snapshot)) {
		if (!state.has(id)) state.set(id, data);
	}
	notify();
}

export function useProvider<T>(id: string): T | undefined {
	return useSyncExternalStore(subscribe, () => state.get(id) as T | undefined);
}

export function providerAction<T = unknown>(id: string, action: string, payload?: unknown) {
	if (!isTauri) return Promise.resolve(undefined as T);
	return invoke<T>("provider_action", { id, action, payload: payload ?? null });
}

export function command<T = unknown>(cmd: string, args?: Record<string, unknown>) {
	if (!isTauri) {
		if (cmd === "open_settings") {
			window.location.hash = "settings";
		}
		return Promise.resolve(undefined as T);
	}
	return invoke<T>(cmd, args);
}

/** Open any external URL or application protocol (claude://, chatgpt://, obsidian://, https://, etc.) via Tauri/Windows Shell */
export function openExternal(url: string): Promise<void> {
	if (isTauri) {
		return command("open_external", { url })
			.then(() => undefined)
			.catch((err) => {
				console.error("Failed to open external url:", url, err);
			});
	}
	if (typeof window !== "undefined") {
		window.open(url, "_blank");
	}
	return Promise.resolve();
}

/** Open containing folder and select file in Windows Explorer */
export function openInFolder(path: string): Promise<void> {
	if (isTauri) {
		return command("open_in_folder", { path })
			.then(() => undefined)
			.catch((err) => {
				console.error("Failed to open folder for path:", path, err);
			});
	}
	return Promise.resolve();
}

/** Subscribe to a backend event for the component's lifetime. */
export function useTauriEvent<T>(event: string, handler: (payload: T) => void) {
	const ref = useRef(handler);
	ref.current = handler;

	useEffect(() => {
		const h = (p: unknown) => ref.current(p as T);
		if (!isTauri) {
			const set = localEvents.get(event) ?? new Set();
			set.add(h);
			localEvents.set(event, set);
			return () => void set.delete(h);
		}
		let unlisten: UnlistenFn | undefined;
		let disposed = false;
		listen<T>(event, (e) => h(e.payload)).then((fn) => {
			if (disposed) fn();
			else unlisten = fn;
		});
		return () => {
			disposed = true;
			unlisten?.();
		};
	}, [event]);
}
