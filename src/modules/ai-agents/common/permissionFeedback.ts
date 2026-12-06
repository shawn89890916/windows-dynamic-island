import type { MessageKey } from "../../../core/i18n";
import type { PermissionDecision } from "./types";

export interface PermissionFeedback {
	id: string;
	project: string;
	decision: PermissionDecision;
	color: string;
	decidedAt: number;
}

export const PERMISSION_BUTTON_CONFIRM_MS = 260;
export const PERMISSION_FEEDBACK_TTL_MS = 1600;

/** Localized confirmation copy key for a completed permission decision. */
export function feedbackCopyKey(decision: PermissionDecision): MessageKey {
	switch (decision) {
		case "allow":
			return "agents.permission.allowed";
		case "always":
			return "agents.permission.alwaysAllowed";
		case "deny":
			return "agents.permission.denied";
	}
}
