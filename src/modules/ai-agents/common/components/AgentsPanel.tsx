import { ChartNoAxesColumnIncreasingIcon, CheckIcon, ExternalLinkIcon, ListIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { SectionLabel } from "../../../../components/ui/text";
import { cn } from "../../../../core/cn";
import { useT } from "../../../../core/i18n";
import { useNow } from "../format";
import { feedbackCopyKey, type PermissionFeedback } from "../permissionFeedback";
import { useAgentSelection } from "../selection";
import type { AgentDefinition, AgentSessionRef, AgentSnapshot, UsageAlert as UsageAlertData } from "../types";
import { AgentCard } from "./AgentCard";
import { AgentPicker } from "./AgentPicker";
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
	const options = agents.map((agent, index) => ({ ...agent, snapshot: snapshots[index] }));
	const { selected, preference, choose } = useAgentSelection(options, defaultAgentId);
	const [details, showDetails] = useState(false);
	const agent = options.find(({ id }) => id === selected) ?? options[0];
	const snapshot = agent.snapshot;
	const usage = snapshot.usage;
	const ownSessions = sessions.filter((item) => item.agent.id === agent.id);
	const status = ownSessions[0]?.session.status;
	const statusText = t(
		status === "working"
			? "agents.status.working"
			: status === "waiting"
				? "agents.status.waiting"
				: snapshot.connection === "connected"
					? "agents.status.connected"
					: snapshot.running
						? "pluginQuality.providerRunning"
						: snapshot.installed
							? "pluginQuality.providerInstalled"
							: snapshot.connection === "disconnected"
								? "agents.status.disconnected"
								: "agents.status.idle",
	);

	if (asking.length) {
		return (
			<div className="flex h-full min-h-0 flex-col gap-2" data-panel-fill>
				<PermissionPrompt
					key={asking[0].session.permission?.id}
					item={asking[0]}
					now={now}
					more={asking.length - 1}
					onDecided={onPermissionDecided}
				/>
				{sessions.length > 1 && (
					<div className="min-h-0 flex-1 overflow-y-auto" data-scroll>
						<SectionLabel>{t("agents.now")}</SectionLabel>
						<SessionList items={sessions} now={now} showAgent={agents.length > 1} />
					</div>
				)}
			</div>
		);
	}

	return (
		<section className="flex h-full min-h-0 flex-col gap-2" data-panel-fill>
			<header className="relative z-10 flex shrink-0 items-center justify-between gap-2">
				<AgentPicker options={options} selected={selected} preference={preference} choose={choose} />
				<div className="flex shrink-0 items-center gap-1.5">
					<span className="flex items-center gap-1.5 text-[11px] text-text-dim">
						<span className="size-1.5 rounded-full" style={{ background: agent.color }} />
						{statusText}
					</span>
					<button
						type="button"
						aria-label={t(details ? "pluginQuality.providerOverview" : "pluginQuality.providerUsage")}
						title={t(details ? "pluginQuality.providerOverview" : "pluginQuality.providerUsage")}
						aria-pressed={details}
						onClick={() => showDetails(!details)}
						className="grid size-7 place-items-center rounded-lg text-text-dim hover:bg-white/10 hover:text-text"
					>
						{details ? <ListIcon size={15} /> : <ChartNoAxesColumnIncreasingIcon size={15} />}
					</button>
					{agent.launchApp && (
						<button
							type="button"
							aria-label={t("agents.launchApp")}
							title={t("agents.launchApp")}
							onClick={() => agent.launchApp?.()}
							className="grid size-7 place-items-center rounded-lg text-text-dim hover:bg-white/10 hover:text-text"
						>
							<ExternalLinkIcon size={14} />
						</button>
					)}
				</div>
			</header>
			<div className="min-h-0 flex-1 space-y-2 overflow-y-auto" data-scroll>
				{usageAlert && <UsageAlertBanner alert={usageAlert} />}
				{permissionFeedback && !usageAlert && <PermissionFeedbackBanner feedback={permissionFeedback} />}
				<AgentCard key={agent.id} agent={agent} snapshot={snapshot} now={now} summary={!details} />
				{details ? (
					usage?.daily.length ? (
						<UsageChart usage={usage} color={agent.color} />
					) : null
				) : (
					<section>
						<SectionLabel>{t("agents.now")}</SectionLabel>
						<SessionList items={ownSessions} now={now} showAgent={false} />
					</section>
				)}
			</div>
		</section>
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
