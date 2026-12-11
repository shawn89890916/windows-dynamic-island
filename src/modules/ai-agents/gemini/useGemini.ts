import { useProvider } from "../../../core/bridge";
import { useT } from "../../../core/i18n";
import type { AgentSnapshot, UsageLimit } from "../common/types";

export interface GeminiState {
	available?: boolean;
	connected?: boolean;
	installed?: boolean;
	running?: boolean;
	error?: string;
	limits?: UsageLimit[];
}
export const PROVIDER = "gemini";

/** The backend only publishes verified quota data, never invented sessions/tokens. */
export function useGemini(): AgentSnapshot {
	const state = useProvider<GeminiState>(PROVIDER);
	const t = useT();
	return {
		available: state?.available === true || state?.installed === true || state?.running === true,
		installed: state?.installed ?? state?.available,
		running: state?.running,
		connection: state?.connected ? "connected" : "disconnected",
		limits: state?.connected ? (state.limits ?? []) : [],
		limitsHint:
			state?.error ||
			t(
				state?.connected
					? "agents.noLimits"
					: !state
						? "pluginQuality.providerChecking"
						: state.running
							? "pluginQuality.antigravityConnect"
							: (state.installed ?? state.available)
								? "pluginQuality.antigravityStart"
								: "pluginQuality.antigravityMissing",
			),
		sessions: [],
	};
}
