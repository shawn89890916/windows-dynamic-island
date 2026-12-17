import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { command } from "../../../../core/bridge";
import { cn } from "../../../../core/cn";
import { useT } from "../../../../core/i18n";
import { formatTokens } from "../format";
import type { AgentDefinition, AgentSnapshot } from "../types";
import { AnimatedNumber } from "./AnimatedNumber";
import { LimitBar } from "./LimitBar";

const LIMITS_REFRESH_MS = 2 * 60_000;

/** One agent's summary: plan limits on the left, today's tokens on the right. */
export function AgentCard({
	agent,
	snapshot,
	now,
	summary = false,
}: {
	agent: AgentDefinition;
	snapshot: AgentSnapshot;
	now: number;
	summary?: boolean;
}) {
	const tr = useT();
	const t = snapshot.tokensToday;
	const total = t ? t.input + t.output + t.cacheRead + t.cacheWrite : 0;
	const responses = snapshot.usage?.daily.at(-1)?.responses ?? t?.messages;
	const limits = summary ? snapshot.limits.slice(0, 2) : snapshot.limits;

	// The card is only mounted while the panel is visible.
	const { refreshLimits } = snapshot;
	useEffect(() => {
		if (!refreshLimits) return;
		refreshLimits();
		const id = setInterval(refreshLimits, LIMITS_REFRESH_MS);
		return () => clearInterval(id);
	}, [refreshLimits]);

	return (
		<div
			className={cn("grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-2", !t && "grid-cols-1")}
			style={{ "--agent": agent.color } as React.CSSProperties}
		>
			<div className="flex min-w-0 flex-col gap-1.5 rounded-2xl border border-white/8 bg-white/5 px-3 py-3">
				<div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-(--agent)">
					<agent.Icon size={18} />
					{!summary && <span className="min-w-0 wrap-anywhere text-[13px] font-[650] text-text">{agent.name}</span>}
					{snapshot.limitScope && (
						<span className="text-[11px] font-semibold text-text" title={snapshot.limitDetail}>
							{snapshot.limitScope}
						</span>
					)}
					{snapshot.model && (
						<span
							className={cn(
								"min-w-0 text-[11px] text-text-dim",
								snapshot.limitScope ? "flex-1 truncate" : "wrap-anywhere",
							)}
							title={snapshot.model}
						>
							{snapshot.model}
						</span>
					)}
				</div>
				{limits.length ? (
					<button
						type="button"
						className="-m-1.5 flex w-[calc(100%+12px)] flex-col gap-1.5 rounded-[10px] p-1.5 text-left transition-[background] duration-200 enabled:hover:bg-white/5 disabled:cursor-default"
						style={snapshot.limitScope && limits.length === 1 ? { flexGrow: 1, justifyContent: "center" } : undefined}
						disabled={!agent.usageUrl}
						onClick={(e) => {
							e.stopPropagation();
							if (agent.usageUrl) command("open_external", { url: agent.usageUrl });
						}}
					>
						{limits.map((l) => (
							<LimitBar key={l.id} limit={l} color={agent.color} now={now} />
						))}
					</button>
				) : (
					<p className="text-[12px] text-text-faint">{snapshot.limitsHint ?? tr("agents.noLimits")}</p>
				)}
				{snapshot.setup && <SetupButton setup={snapshot.setup} color={agent.color} />}
			</div>

			{t &&
				(summary ? (
					<div className="flex min-w-0 flex-col rounded-2xl border border-white/8 bg-white/5 px-3 py-3">
						<div className="relative min-h-[38px] flex-1 [container-type:size]" data-token-summary>
							<div className="absolute inset-0 flex min-w-0 flex-col items-center justify-center gap-0.5 text-center">
								<span className="max-w-full truncate text-[12px] font-medium text-text-dim">
									{snapshot.tokenLabel ?? tr("agents.tokensToday")}
								</span>
								<AnimatedNumber
									value={total}
									format={formatTokens}
									tight
									className="text-[min(40px,24cqw,calc(100cqh_-_19px))]/none font-[700] tracking-[-0.055em] text-white tabular-nums"
								/>
								{responses != null && (
									<span className="max-w-full truncate text-[11px] text-text-faint">
										{tr(responses === 1 ? "agents.usage.response" : "agents.usage.responses", { n: responses })}
									</span>
								)}
							</div>
						</div>
					</div>
				) : (
					<div
						className="flex min-h-0 min-w-0 flex-col rounded-2xl border border-white/8 bg-white/5 px-3 py-3"
						data-token-card-details
					>
						<div className="relative min-h-[40px] min-w-0 flex-1 [container-type:size]" data-token-summary>
							<div className="absolute inset-0 flex min-w-0 flex-col items-center justify-center gap-0 text-center">
								<span className="max-w-full truncate text-[11px] font-medium text-text-dim">
									{snapshot.tokenLabel ?? tr("agents.tokensToday")}
								</span>
								<AnimatedNumber
									value={total}
									format={formatTokens}
									tight
									className="text-[min(34px,23cqw,calc(100cqh_-_32px))]/none font-[700] tracking-[-0.055em] text-white tabular-nums"
								/>
								{responses != null && (
									<span className="max-w-full truncate text-[10px] text-text-faint">
										{tr(responses === 1 ? "agents.usage.response" : "agents.usage.responses", { n: responses })}
									</span>
								)}
							</div>
						</div>
						<TokenBreakdown tokens={t} />
					</div>
				))}
		</div>
	);
}

function TokenBreakdown({ tokens }: { tokens: NonNullable<AgentSnapshot["tokensToday"]> }) {
	const tr = useT();
	return (
		<dl className="mt-1 grid shrink-0 grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-0 text-[10px]/[1.2] [&_dd]:text-right [&_dd]:text-text-dim [&_dd]:tabular-nums [&_dt]:min-w-0 [&_dt]:truncate [&_dt]:text-text-faint">
			<dt>{tr("agents.tokens.input")}</dt>
			<dd>
				<AnimatedNumber value={tokens.input} format={formatTokens} />
			</dd>
			<dt>{tr("agents.tokens.output")}</dt>
			<dd>
				<AnimatedNumber value={tokens.output} format={formatTokens} />
			</dd>
			<dt>{tr("agents.tokens.cacheRead")}</dt>
			<dd>
				<AnimatedNumber value={tokens.cacheRead} format={formatTokens} />
			</dd>
			<dt>{tr("agents.tokens.cacheWrite")}</dt>
			<dd>
				<AnimatedNumber value={tokens.cacheWrite} format={formatTokens} />
			</dd>
		</dl>
	);
}

function SetupButton({ setup, color }: { setup: NonNullable<AgentSnapshot["setup"]>; color: string }) {
	const t = useT();
	const [state, setState] = useState<"idle" | "busy" | "error">("idle");
	return (
		<div>
			<p className="mb-2 text-[11.5px]/[1.4] text-text-dim">{setup.message}</p>
			<motion.button
				className="h-7 rounded-[14px] px-3.5 text-[12px] font-bold text-white disabled:opacity-60"
				style={{ background: color }}
				whileTap={{ scale: 0.94 }}
				disabled={state === "busy"}
				onClick={async (e) => {
					e.stopPropagation();
					setState("busy");
					try {
						await setup.action();
						setState("idle");
					} catch {
						setState("error");
					}
				}}
			>
				{state === "busy" ? t("agents.setup.busy") : state === "error" ? t("agents.setup.failed") : setup.actionLabel}
			</motion.button>
		</div>
	);
}
