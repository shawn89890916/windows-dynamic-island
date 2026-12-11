import { CheckIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "../../../../core/cn";
import { useT } from "../../../../core/i18n";
import { useIsland } from "../../../../core/island";
import { playIslandSound } from "../../../../core/sound";
import { formatAgo } from "../format";
import { PERMISSION_BUTTON_CONFIRM_MS, type PermissionFeedback } from "../permissionFeedback";
import type { AgentSessionRef, PermissionDecision } from "../types";
import { StatusGlyph } from "./StatusGlyph";

/**
 * A permission request answered from the island: what the agent wants to do
 * and Allow / Always / Deny. Answering in the terminal or the editor still
 * works; the request then just goes away.
 */
export function PermissionPrompt({
	item,
	now,
	more,
	onDecided,
}: {
	item: AgentSessionRef;
	now: number;
	more: number;
	onDecided?: (feedback: PermissionFeedback) => void;
}) {
	const t = useT();
	const island = useIsland();
	const { agent, session } = item;
	// biome-ignore lint/style/noNonNullAssertion: only rendered for sessions with a pending permission
	const request = session.permission!;
	const [busy, setBusy] = useState<PermissionDecision | null>(null);
	const [confirmed, setConfirmed] = useState<PermissionDecision | null>(null);
	const [error, setError] = useState<string | null>(null);
	const timerRef = useRef<number | null>(null);

	useEffect(() => {
		return () => {
			if (timerRef.current !== null) window.clearTimeout(timerRef.current);
		};
	}, []);

	const decide = async (decision: PermissionDecision) => {
		if (!agent.decide || busy || confirmed) return;
		setBusy(decision);
		setError(null);
		try {
			await agent.decide(session, decision);
			setConfirmed(decision);
			playIslandSound("confirm");
			if (timerRef.current !== null) window.clearTimeout(timerRef.current);
			timerRef.current = window.setTimeout(() => {
				onDecided?.({
					id: request.id,
					project: session.title || agent.name,
					decision,
					color: agent.color,
					decidedAt: Date.now(),
				});
				if (more === 0) island.collapse();
			}, PERMISSION_BUTTON_CONFIRM_MS);
		} catch (e) {
			setError(String(e));
			setBusy(null);
		}
	};

	const locked = !!busy || !!confirmed;

	return (
		<div
			className="agent-permission-card relative flex max-h-full min-h-0 flex-col gap-2 rounded-[var(--island-inset-radius,16px)] bg-card px-3 py-2 shadow-[inset_0_0_0_1px_rgba(255,189,46,0.35)]"
			style={{ "--agent": agent.color } as React.CSSProperties}
		>
			<div className="agent-permission-stage flex min-w-0 shrink-0 items-center gap-2">
				<StatusGlyph agent={agent} status="waiting" size={16} />
				<span className="min-w-0 flex-1 truncate text-[14px] font-[650]">
					{t("agents.permission.title", { project: session.title || agent.name, tool: request.tool })}
				</span>
				{more > 0 && (
					<span className="flex-none rounded-full bg-[rgba(255,189,46,0.16)] px-2 py-px text-[11px] font-bold text-warn">
						{t("agents.permission.more", { n: more })}
					</span>
				)}
				<span className="flex-none text-[11px] text-text-faint">{formatAgo(t, request.since, now)}</span>
			</div>
			{request.detail && (
				<pre
					className="agent-permission-stage agent-permission-detail max-h-36 min-h-0 overflow-y-auto rounded-[10px] bg-black/35 px-2.5 py-2 font-[Cascadia_Code,Consolas,monospace] text-[11.5px]/[1.45] break-all whitespace-pre-wrap text-text [scrollbar-width:none]"
					data-scroll
				>
					{request.detail}
				</pre>
			)}
			<div
				className={cn(
					"agent-permission-stage agent-permission-actions flex shrink-0 flex-wrap items-center gap-2",
					request.detail && "agent-permission-actions-delayed",
				)}
			>
				<button
					type="button"
					className={cn(
						"inline-flex h-7 items-center justify-center rounded-[14px] px-3.5 text-[12px] font-bold transition-[filter,background,transform,color] duration-150 active:scale-95 disabled:opacity-55",
						confirmed === "allow"
							? "bg-ok text-[#04210d] disabled:opacity-100"
							: "bg-(--agent) text-white enabled:hover:brightness-112",
					)}
					disabled={locked}
					onClick={() => decide("allow")}
				>
					{confirmed === "allow" ? (
						<CheckIcon size={14} strokeWidth={3} />
					) : busy === "allow" ? (
						"…"
					) : (
						t("agents.permission.allow")
					)}
				</button>
				{request.always && (
					<button
						type="button"
						className={cn(
							"inline-flex h-7 items-center justify-center rounded-[14px] px-3.5 text-[12px] font-bold transition-[filter,background,transform,color] duration-150 active:scale-95 disabled:opacity-55",
							confirmed === "always"
								? "bg-ok text-[#04210d] disabled:opacity-100"
								: "bg-white/10 text-text enabled:hover:bg-white/18",
						)}
						disabled={locked}
						title={t("agents.permission.alwaysTitle", { rule: request.always })}
						onClick={() => decide("always")}
					>
						{confirmed === "always" ? (
							<CheckIcon size={14} strokeWidth={3} />
						) : busy === "always" ? (
							"…"
						) : (
							t("agents.permission.always")
						)}
					</button>
				)}
				<button
					type="button"
					className={cn(
						"inline-flex h-7 items-center justify-center rounded-[14px] px-3.5 text-[12px] font-bold transition-[filter,background,transform,color] duration-150 active:scale-95 disabled:opacity-55",
						confirmed === "deny"
							? "bg-[rgba(255,69,58,0.22)] text-[#ff453a] disabled:opacity-100"
							: "text-[#ff453a] enabled:hover:bg-[rgba(255,69,58,0.14)]",
					)}
					disabled={locked}
					onClick={() => decide("deny")}
				>
					{confirmed === "deny" ? (
						<XIcon size={14} strokeWidth={2.5} />
					) : busy === "deny" ? (
						"…"
					) : (
						t("agents.permission.deny")
					)}
				</button>
				{error ? (
					<span className="ml-auto truncate text-[11px] text-[#ff453a]">{error}</span>
				) : (
					<span className="ml-auto truncate text-[11px] text-text-faint">
						{t("agents.permission.hintAgent", { agent: agent.name })}
					</span>
				)}
			</div>
		</div>
	);
}
