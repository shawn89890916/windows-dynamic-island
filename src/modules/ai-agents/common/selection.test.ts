import { expect, test } from "bun:test";
import { selectAgent } from "./selection";
import type { AgentSnapshot } from "./types";

function provider(id: string, status?: "working" | "waiting", running = false) {
	const snapshot: AgentSnapshot = {
		available: true,
		running,
		limits: [],
		sessions: status
			? [{ id, title: id, status, activity: null, turnStartedAt: null, finishedAt: null, lastEventAt: 0 }]
			: [],
	};
	return { id, snapshot };
}

test("provider selection remembers manual choices and otherwise follows live work", () => {
	const claude = provider("claude");
	const codex = provider("codex", "working");
	const gemini = provider("gemini", undefined, true);
	const waiting = provider("claude", "waiting");
	expect(selectAgent([claude, codex, gemini], "claude", "gemini")).toBe("claude");
	expect(selectAgent([claude, codex, gemini], "auto", "gemini")).toBe("codex");
	expect(selectAgent([waiting, codex, gemini], "auto", "gemini")).toBe("claude");
	expect(selectAgent([claude, gemini], "auto", "claude")).toBe("gemini");
	expect(selectAgent([claude, provider("codex")], "unknown", "claude")).toBe("claude");
});
