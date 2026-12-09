import { describe, expect, test } from "bun:test";
import { mergeVisibleAgentOrder, normalizeAgentOrder, orderAgents, pickPrimary } from "./primary";
import type { AgentDefinition } from "./types";

const agent = (id: string) => ({ id, name: id, color: "#fff" }) as AgentDefinition;
const claude = agent("claude");
const codex = agent("codex");
const gemini = agent("gemini");

describe("AI agent ordering", () => {
	test("uses the first configured available agent as idle primary", () => {
		expect(pickPrimary([codex, claude])).toBe(codex);
		expect(pickPrimary([])).toBeUndefined();
	});

	test("keeps saved order, including temporarily unavailable agents, and appends new agents", () => {
		expect(normalizeAgentOrder(["claude", "codex", "gemini"], ["codex", "temporarily-unavailable", "codex"])).toEqual([
			"codex",
			"temporarily-unavailable",
			"claude",
			"gemini",
		]);
		expect(normalizeAgentOrder(["codex", "gemini", "new-agent"], ["gemini"])).toEqual(["gemini", "codex", "new-agent"]);
	});

	test("reorders visible agents without dropping unavailable ids or their slots", () => {
		expect(
			mergeVisibleAgentOrder(["codex", "offline-agent", "claude", "gemini"], ["claude", "codex", "gemini"]),
		).toEqual(["claude", "offline-agent", "codex", "gemini"]);
	});

	test("prioritizes active agents without changing the user's rank within each group", () => {
		expect(orderAgents([claude, codex, gemini], ["gemini", "claude", "codex"], new Set(["claude", "codex"]))).toEqual([
			claude,
			codex,
			gemini,
		]);
	});

	test("keeps the configured order when active prioritization is disabled", () => {
		expect(orderAgents([claude, codex, gemini], ["gemini", "claude", "codex"], new Set(["claude"]), false)).toEqual([
			gemini,
			claude,
			codex,
		]);
	});
});
