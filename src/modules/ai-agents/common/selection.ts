import { useSyncExternalStore } from "react";
import type { AgentSnapshot } from "./types";

const KEY = "island.ai.agents.selection";
const EVENT = "island-agent-selection";

export interface ProviderChoice<T extends string = string> {
	id: T;
	snapshot: AgentSnapshot;
}

function livePriority(snapshot: AgentSnapshot): number {
	if (snapshot.sessions.some(({ status }) => status === "waiting")) return 3;
	if (snapshot.sessions.some(({ status }) => status === "working")) return 2;
	return snapshot.running || snapshot.connection === "connected" ? 1 : 0;
}

export function selectAgent<T extends string>(agents: ProviderChoice<T>[], preference: string, fallback?: string): T {
	const picked = agents.find(({ id }) => id === preference);
	if (picked) return picked.id;
	const suggested = agents.find(({ id }) => id === fallback) ?? agents[0];
	let best = suggested;
	for (const agent of agents) {
		if (livePriority(agent.snapshot) > livePriority(best.snapshot)) best = agent;
	}
	return best.id;
}

function readPreference() {
	try {
		return localStorage.getItem(KEY) || "auto";
	} catch {
		return "auto";
	}
}

function subscribe(notify: () => void) {
	const storage = (event: StorageEvent) => {
		if (event.key === KEY || event.key === null) notify();
	};
	window.addEventListener(EVENT, notify);
	window.addEventListener("storage", storage);
	return () => {
		window.removeEventListener(EVENT, notify);
		window.removeEventListener("storage", storage);
	};
}

export function useAgentSelection<T extends string>(agents: ProviderChoice<T>[], fallback?: string) {
	const saved = useSyncExternalStore(subscribe, readPreference, () => "auto");
	const preference = agents.some(({ id }) => id === saved) ? saved : "auto";
	const choose = (value: T | "auto") => {
		localStorage.setItem(KEY, value);
		window.dispatchEvent(new Event(EVENT));
	};
	return { selected: selectAgent(agents, preference, fallback), preference, choose };
}
