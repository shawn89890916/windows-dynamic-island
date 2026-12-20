import type { AgentDefinition, AgentSession } from "./types";

/** Activity updates during one approval must not restart the automatic peek. */
export function peekEvent(session: AgentSession) {
	if (session.status === "waiting") return session.permission?.id ?? session.turnStartedAt ?? "waiting";
	return session.finishedAt ?? session.lastEventAt;
}

/** Merge saved ids with the current integrations so newly added agents appear automatically. */
export function normalizeAgentOrder(agentIds: string[], saved: unknown): string[] {
	// Keep ids for integrations that are temporarily unavailable or removed from
	// this build. Their saved positions remain intact if they return later.
	const ordered = Array.isArray(saved) ? saved.filter((id): id is string => typeof id === "string") : [];
	return [...new Set([...ordered, ...agentIds])];
}

/** Replace only the visible ids in a stored order, leaving unavailable ids in place. */
export function mergeVisibleAgentOrder(fullOrder: string[], visibleOrder: string[]): string[] {
	const visible = new Set(visibleOrder);
	let nextVisible = 0;
	const merged = fullOrder.map((id) => {
		if (!visible.has(id)) return id;
		return visibleOrder[nextVisible++];
	});
	return [...merged, ...visibleOrder.slice(nextVisible)];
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
