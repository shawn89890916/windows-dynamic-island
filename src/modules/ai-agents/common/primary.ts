import type { AgentDefinition } from "./types";

/** Merge saved ids with the current integrations so newly added agents appear automatically. */
export function normalizeAgentOrder(agentIds: string[], saved: unknown): string[] {
	const supported = new Set(agentIds);
	const ordered = Array.isArray(saved)
		? saved.filter((id): id is string => typeof id === "string" && supported.has(id))
		: [];
	return [...new Set([...ordered, ...agentIds])];
}

/** Keep the user's order stable, optionally moving agents with live work to the front. */
export function orderAgents<T extends { id: string }>(
	agents: T[],
	savedOrder: unknown,
	activeIds: ReadonlySet<string> = new Set(),
	prioritizeActive = true,
): T[] {
	const order = normalizeAgentOrder(
		agents.map(({ id }) => id),
		savedOrder,
	);
	const rank = (agent: T) => order.indexOf(agent.id);
	return [...agents].sort((left, right) => {
		if (prioritizeActive) {
			const activeDifference = Number(activeIds.has(right.id)) - Number(activeIds.has(left.id));
			if (activeDifference) return activeDifference;
		}
		return rank(left) - rank(right);
	});
}

/** Idle display always follows the first currently available agent in display order. */
export function pickPrimary<T extends AgentDefinition>(agents: T[]): T | undefined {
	return agents[0];
}
