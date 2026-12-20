import { useProvider } from "../../../core/bridge";
import { type MessageKey, type Translate, useT } from "../../../core/i18n";
import type { AgentSnapshot, AgentStatus, PendingPermission } from "../common/types";

import { codexWindows, type LimitWindow } from "./windows";

/** Mirrors `CodexState` in `src-tauri/src/providers/codex/mod.rs`. */
export interface CodexState {
	available: boolean;
	limitsFailed?: boolean | null;
	limitsFailure?: "missing" | "timeout" | "unavailable" | null;
	sessions: {
		id: string;
		project: string;
		cwd: string;
		status: Exclude<AgentStatus, "limitsReset">;
		activity: { kind: string; arg?: string } | null;
		turnStartedAt: number | null;
		finishedAt: number | null;
		lastEventAt: number;
		model: string | null;
		contextPct: number | null;
		summary: string | null;
		prompt: string | null;
		permission?: PendingPermission | null;
	}[];
	limits: {
		primary: LimitWindow | null;
		secondary: LimitWindow | null;
		updatedAt: number;
		source?: "account" | "local" | "shared";
	} | null;
	model: string | null;
	tokensToday: { input: number; output: number; cacheRead: number; cacheWrite: number; messages: number };
	usage: { daily: { date: string; tokens: number; responses: number }[]; last5hTokens: number };
}

export const PROVIDER = "codex";

export function useCodex(): AgentSnapshot {
	const state = useProvider<CodexState>(PROVIDER);
	const t = useT();

	if (!state || (!state.available && state.limitsFailed == null)) {
		return {
			available: true,
			model: "OpenAI Codex",
			limits: [],
			limitsHint: t("codex.limitsHint"),
			sessions: [],
		};
	}

	const { primary, secondary, source, updatedAt } = state.limits ?? {};
	const limits = codexWindows(t, primary, secondary);
	const failure = state.limitsFailure ? t(`codex.refresh.${state.limitsFailure}`) : undefined;
	const detail = updatedAt ? t("codex.scopeNote", { time: new Date(updatedAt).toLocaleString() }) : undefined;

	return {
		available: true,
		model: state.model,
		tokenLabel: t("codex.localTokens"),
		limitScope: limits.length
			? t(
					source === "shared"
						? "codex.shared"
						: source === "account"
							? "codex.account"
							: state.limitsFailed
								? "codex.failedLocal"
								: "codex.local",
				)
			: undefined,
		limitDetail: [failure, detail].filter(Boolean).join(" ") || undefined,
		tokensToday: state.tokensToday,
		usage: state.usage,
		limits,
		limitsHint: limits.length
			? undefined
			: (failure ?? t(state.limitsFailed === false ? "agents.noLimits" : "codex.limitsHint")),
		sessions: state.sessions.map((s) => ({
			id: s.id,
			title: s.project,
			status: s.status,
			activity: s.activity && describe(t, s.activity),
			turnStartedAt: s.turnStartedAt,
			finishedAt: s.finishedAt,
			lastEventAt: s.lastEventAt,
			model: s.model,
			contextPct: s.contextPct,
			summary: s.summary,
			prompt: s.prompt,
			cwd: s.cwd,
			permission: s.permission ?? null,
		})),
	};
}

function describe(t: Translate, a: { kind: string; arg?: string }) {
	const key = `activity.${a.kind}` as MessageKey;
	const text = t(key, { arg: a.arg ?? "" });
	return text === key ? (a.arg ?? a.kind) : text; // unknown kind from a newer backend
}
