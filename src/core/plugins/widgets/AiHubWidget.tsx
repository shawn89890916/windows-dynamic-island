import { ArrowUpRightIcon, PanelsTopLeftIcon, SendIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { command, openExternal, providerAction } from "../../../core/bridge";
import { useT } from "../../../core/i18n";
import { useIsland } from "../../../core/island";
import { ChatGptIcon } from "../../../modules/ai-agents/chatgpt/ChatGptIcon";
import { useChatGpt } from "../../../modules/ai-agents/chatgpt/useChatGpt";
import { ClaudeIcon } from "../../../modules/ai-agents/claude/ClaudeIcon";
import { useClaude } from "../../../modules/ai-agents/claude/useClaude";
import { CodexIcon } from "../../../modules/ai-agents/codex/CodexIcon";
import { useCodex } from "../../../modules/ai-agents/codex/useCodex";
import { AgentPicker } from "../../../modules/ai-agents/common/components/AgentPicker";
import { formatTokens } from "../../../modules/ai-agents/common/format";
import { useAgentSelection } from "../../../modules/ai-agents/common/selection";
import { AntigravityIcon } from "../../../modules/ai-agents/gemini/AntigravityIcon";
import { useGemini } from "../../../modules/ai-agents/gemini/useGemini";
import { usePanelSummary } from "./usePanelSummary";

const launch = {
	gemini: () => providerAction("gemini", "launch"),
	claude: () => openExternal("claude://"),
	codex: () => openExternal("codex://"),
	chatgpt: () => openExternal("chatgpt://"),
};

type Feedback = "copied" | "copyError" | "launchError";

export function AiHubWidget({ settings }: { settings: Record<string, unknown> }) {
	const t = useT();
	const { keepOpen, expand } = useIsland();
	const opts = [
		{ id: "gemini", name: "Antigravity", color: "#83B3FF", Icon: AntigravityIcon, snapshot: useGemini() },
		{ id: "claude", name: "Claude Code", color: "#E7A084", Icon: ClaudeIcon, snapshot: useClaude() },
		{ id: "codex", name: "Codex", color: "#ABB8FF", Icon: CodexIcon, snapshot: useCodex() },
		{ id: "chatgpt", name: "ChatGPT", color: "#7EDDBF", Icon: ChatGptIcon, snapshot: useChatGpt() },
	] as const;
	const { selected, preference, choose } = useAgentSelection([...opts], String(settings.defaultAgent ?? "gemini"));
	const current = opts.find(({ id }) => id === selected) ?? opts[0];
	const snapshot = current.snapshot;
	const session =
		snapshot.sessions.find(({ status }) => status === "working" || status === "waiting") ?? snapshot.sessions[0];
	const tokens = snapshot.tokensToday;
	const hasData = Boolean(session || snapshot.limits.length || tokens || snapshot.usage);
	const [input, setInput] = useState("");
	const [busy, setBusy] = useState(false);
	const [feedback, setFeedback] = useState<Feedback>();
	usePanelSummary("com.island.ai-hub", !hasData);

	useEffect(() => () => keepOpen(false, "ai-hub-input"), [keepOpen]);
	useEffect(() => {
		if (!feedback) return;
		const timer = window.setTimeout(() => setFeedback(undefined), 3000);
		return () => window.clearTimeout(timer);
	}, [feedback]);

	const status = t(
		session?.status === "waiting"
			? "agents.status.waiting"
			: session?.status === "working"
				? "agents.status.working"
				: snapshot.connection === "connected"
					? "agents.status.connected"
					: snapshot.running
						? "pluginQuality.providerRunning"
						: snapshot.installed
							? "pluginQuality.providerInstalled"
							: snapshot.available
								? "agents.status.idle"
								: "agents.status.disconnected",
	);
	const activity = session?.activity || session?.prompt || session?.summary;
	const note = snapshot.limitsHint ?? t("marketplace.widgets.pluginExtras.aiHub.idle");
	const launchCurrent = async () => {
		try {
			await launch[selected]();
			return true;
		} catch {
			setFeedback("launchError");
			return false;
		}
	};
	const dispatch = async (event: React.FormEvent) => {
		event.preventDefault();
		const value = input.trim();
		if (!value || busy) return;
		setBusy(true);
		try {
			await navigator.clipboard.writeText(value);
			if (await launchCurrent()) {
				setInput("");
				setFeedback("copied");
			}
		} catch {
			setFeedback("copyError");
		} finally {
			setBusy(false);
		}
	};

	return (
		<section className="flex h-full min-h-0 flex-col gap-2 text-text" data-panel-fill data-no-drag>
			<header className="relative z-10 flex shrink-0 items-center justify-between gap-2">
				<AgentPicker options={[...opts]} selected={selected} preference={preference} choose={choose} />
				<div className="flex shrink-0 items-center gap-1">
					{selected !== "chatgpt" && (
						<button
							type="button"
							onClick={() => expand("ai-agents")}
							aria-label={t("marketplace.widgets.pluginExtras.aiHub.openInIsland")}
							title={t("marketplace.widgets.pluginExtras.aiHub.openInIsland")}
							className="grid size-7 place-items-center rounded-lg text-text-dim hover:bg-white/10 hover:text-text"
						>
							<PanelsTopLeftIcon size={14} />
						</button>
					)}
					<button
						type="button"
						onClick={() => void launchCurrent()}
						aria-label={t("marketplace.widgets.pluginExtras.aiHub.openClient")}
						title={t("marketplace.widgets.pluginExtras.aiHub.openClient")}
						className="grid size-7 place-items-center rounded-lg text-text-dim hover:bg-white/10 hover:text-text"
					>
						<ArrowUpRightIcon size={15} />
					</button>
				</div>
			</header>
			<div
				className="min-h-0 flex-1 overflow-y-auto rounded-[var(--island-inset-radius)] bg-white/5 px-3 py-2"
				data-scroll
			>
				<div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1 text-[11px]">
					<strong className="min-w-0 grow wrap-anywhere text-[13px] font-semibold">{session?.title || status}</strong>
					{session && (
						<span className="shrink-0" style={{ color: current.color }}>
							{status}
						</span>
					)}
				</div>
				{snapshot.model && <p className="mt-0.5 wrap-anywhere text-[11px] text-text-dim">{snapshot.model}</p>}
				<p className="mt-1 whitespace-pre-wrap wrap-anywhere text-[12px]/[1.4] text-text-dim">{activity || note}</p>
				{(tokens || snapshot.limits.length > 0) && (
					<dl className="mt-2 grid min-w-0 gap-1.5 border-t border-white/8 pt-2 text-[11px]">
						{tokens && (
							<div className="flex justify-between gap-2">
								<dt className="text-text-dim">
									{snapshot.tokenLabel ?? t("marketplace.widgets.pluginExtras.aiHub.tokensToday")}
								</dt>
								<dd className="font-semibold tabular-nums">
									{formatTokens(tokens.input + tokens.output + tokens.cacheRead + tokens.cacheWrite)}
								</dd>
							</div>
						)}
						{snapshot.limits.map((limit) => (
							<div key={limit.id} className="grid min-w-0 grid-cols-[1fr_auto] gap-x-2 gap-y-1">
								<dt className="wrap-anywhere text-text-dim" title={snapshot.limitDetail}>
									{snapshot.limitScope && `${snapshot.limitScope} · `}
									{limit.label}
								</dt>
								<dd className="font-medium tabular-nums">{Math.round(limit.usedPct)}%</dd>
								<progress
									aria-label={limit.label}
									max={100}
									value={limit.usedPct}
									className="col-span-2 h-1 w-full appearance-none overflow-hidden rounded-full bg-white/10 [&::-webkit-progress-bar]:bg-white/10 [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-current"
									style={{ color: current.color }}
								/>
							</div>
						))}
					</dl>
				)}
			</div>
			<form
				onSubmit={dispatch}
				className="relative flex shrink-0 items-center gap-1 rounded-full bg-white/8 py-0.5 pr-1 pl-3 focus-within:bg-white/12"
			>
				<input
					type="text"
					value={input}
					onChange={(event) => setInput(event.target.value)}
					onFocus={() => keepOpen(true, "ai-hub-input")}
					onBlur={() => keepOpen(false, "ai-hub-input")}
					onMouseDown={() => void command("focus_island")}
					aria-label={t("marketplace.widgets.pluginExtras.aiHub.prompt", { name: current.name })}
					placeholder={t("marketplace.widgets.pluginExtras.aiHub.prompt", { name: current.name })}
					className="h-7 min-w-0 flex-1 bg-transparent text-xs text-text placeholder:text-text-faint focus:outline-none"
				/>
				<button
					type="submit"
					disabled={!input.trim() || busy}
					aria-label={t("marketplace.widgets.pluginExtras.aiHub.dispatch")}
					title={t("marketplace.widgets.pluginExtras.aiHub.dispatch")}
					className="grid size-7 shrink-0 place-items-center rounded-full bg-white/10 hover:bg-white/16 disabled:opacity-35"
				>
					<SendIcon size={13} />
				</button>
				{feedback && (
					<span
						role="status"
						className="absolute right-0 bottom-full z-10 mb-1 rounded-lg bg-[#232429] px-2 py-1 text-[11px]"
					>
						{t(
							feedback === "copied"
								? "marketplace.widgets.pluginExtras.aiHub.dispatched"
								: feedback === "copyError"
									? "pluginQuality.providerClipboardFailed"
									: "pluginQuality.providerLaunchFailed",
						)}
					</span>
				)}
			</form>
		</section>
	);
}
