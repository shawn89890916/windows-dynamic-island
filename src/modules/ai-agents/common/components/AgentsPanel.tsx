import { CheckIcon, ExternalLinkIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { SectionLabel } from "../../../../components/ui/text";
import { cn } from "../../../../core/cn";
import { useT } from "../../../../core/i18n";
import { useNow } from "../format";
import { feedbackCopyKey, type PermissionFeedback } from "../permissionFeedback";
import type { AgentDefinition, AgentSessionRef, AgentSnapshot, UsageAlert as UsageAlertData } from "../types";
import { AgentCard } from "./AgentCard";
import { PermissionPrompt } from "./PermissionPrompt";
import { SessionList } from "./SessionList";
import { UsageAlertBanner } from "./UsageAlert";
import { UsageChart } from "./UsageChart";

/** Expanded "AI Agents" dashboard. */
export function AgentsPanel({
	agents,
	snapshots,
	sessions,
	usageAlert,
	permissionFeedback,
	onPermissionDecided,
	defaultAgentId,
}: {
	agents: AgentDefinition[];
	snapshots: AgentSnapshot[];
	sessions: AgentSessionRef[];
	usageAlert?: UsageAlertData | null;
	permissionFeedback?: PermissionFeedback | null;
	onPermissionDecided?: (feedback: PermissionFeedback) => void;
	defaultAgentId?: string;
}) {
	const busy = sessions.some((s) => s.session.status === "working" || s.session.status === "waiting");
	const now = useNow(busy ? 1000 : 30_000);
	const t = useT();
	const asking = sessions.filter((s) => s.session.permission && s.agent.decide);
	// A deliberate tab selection stays put for this expanded interaction. Otherwise,
	// follow the configured default (which already reflects active-agent priority).
	const [picked, setPicked] = useState<string | null>(null);

	const preferredId = picked && agents.some((a) => a.id === picked) ? picked : defaultAgentId;
	const preferredIndex = agents.findIndex((a) => a.id === preferredId);
	const index = Math.max(0, preferredIndex);
	const agent = agents[index];
	const usage = snapshots[index]?.usage;

	const agentSession = sessions.find((s) => s.agent.id === agent.id)?.session;
	const statusKey = agentSession?.status ?? "idle";
	const statusText =
		snapshots[index]?.connection === "disconnected"
			? t("agents.status.disconnected")
			: snapshots[index]?.connection === "connected"
				? t("agents.status.connected")
				: statusKey === "working"
					? t("agents.status.working")
					: statusKey === "waiting"
						? t("agents.status.waiting")
						: statusKey === "done"
							? t("agents.status.done")
							: t("agents.status.idle");

	// Something to answer: just that, and the sessions.
	if (asking.length) {
		return (
			<div className="flex flex-col gap-3">
				<PermissionPrompt
					key={asking[0].session.permission?.id}
					item={asking[0]}
					now={now}
					more={asking.length - 1}
					onDecided={onPermissionDecided}
				/>
				<div className="flex min-h-0 flex-col gap-1.5">
					<SectionLabel>{t("agents.now")}</SectionLabel>
					<SessionList items={sessions} now={now} showAgent={agents.length > 1} />
				</div>
			</div>
		);
	}

	return (
		<div className="flex flex-col gap-2.5">
			{/* Top Bar: Agents Tab List & Status/App Launch Action */}
			<div className="flex items-center justify-between gap-2">
				{agents.length > 1 && (
					<div className="flex gap-1.5" role="tablist">
						{agents.map((a) => (
							<button
								type="button"
								key={a.id}
								role="tab"
								aria-selected={a === agent}
								className={cn(
									"inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-full bg-white/5 px-2.5 text-[12px] font-[650] text-text-faint transition-colors duration-150 hover:bg-white/9 hover:text-text-dim",
									a === agent &&
										"bg-[color-mix(in_srgb,var(--agent)_18%,transparent)] text-(--agent) hover:bg-[color-mix(in_srgb,var(--agent)_18%,transparent)] hover:text-(--agent)",
								)}
								style={{ "--agent": a.color } as React.CSSProperties}
								onClick={(e) => {
									e.stopPropagation();
									setPicked(a.id);
								}}
							>
								<a.Icon size={14} />
								{a.name}
							</button>
						))}
					</div>
				)}

				<div className="ml-auto flex items-center gap-2">
					<span className="flex items-center gap-1.5 rounded-full bg-white/6 px-2 py-0.5 text-[11px] font-medium text-text-dim">
						<span
							className={cn("size-1.5 rounded-full", statusKey === "working" && "animate-pulse")}
							style={{ background: agent.color }}
						/>
						{statusText}
					</span>
					{agent.launchApp && (
						<button
							type="button"
							className="flex h-6 cursor-pointer items-center gap-1 rounded-full bg-white/8 px-2 text-[11px] font-semibold text-text-dim hover:bg-white/14 hover:text-text transition-colors"
							onClick={(e) => {
								e.stopPropagation();
								agent.launchApp?.();
							}}
							title={t("agents.launchApp")}
						>
							<ExternalLinkIcon size={11} />
							<span>{t("agents.launchApp")}</span>
						</button>
					)}
				</div>
			</div>

			{usageAlert && <UsageAlertBanner alert={usageAlert} />}
			{permissionFeedback && !usageAlert && <PermissionFeedbackBanner feedback={permissionFeedback} />}

			<AgentCard key={agent.id} agent={agent} snapshot={snapshots[index]} now={now} />

			{usage?.daily.length ? <UsageChart usage={usage} color={agent.color} /> : null}

			<div className="flex min-h-0 flex-col gap-1.5">
				<SectionLabel>{t("agents.now")}</SectionLabel>
				<SessionList items={sessions} now={now} showAgent={agents.length > 1} />
			</div>
		</div>
	);
}

function PermissionFeedbackBanner({ feedback }: { feedback: PermissionFeedback }) {
	const t = useT();
	const denied = feedback.decision === "deny";
	return (
		<div
			className={cn(
				"flex items-center gap-2.5 rounded-[14px] px-3 py-2 text-[12.5px]",
				denied
					? "bg-[rgba(255,69,58,0.12)] shadow-[inset_0_0_0_1px_rgba(255,69,58,0.28)]"
					: "bg-[rgba(48,209,88,0.12)] shadow-[inset_0_0_0_1px_rgba(48,209,88,0.3)]",
			)}
		>
			<span
				className={cn(
					"grid size-5 flex-none place-items-center rounded-full",
					denied ? "bg-[rgba(255,69,58,0.2)] text-[#ff453a]" : "bg-ok text-[#04210d]",
				)}
			>
				{denied ? <XIcon size={12} strokeWidth={2.5} /> : <CheckIcon size={12} strokeWidth={3} />}
			</span>
			<span className="font-bold text-text">{t(feedbackCopyKey(feedback.decision))}</span>
			<span className="min-w-0 truncate text-text-dim">
				{denied ? feedback.project : t("agents.permission.resuming", { project: feedback.project })}
			</span>
		</div>
	);
}
