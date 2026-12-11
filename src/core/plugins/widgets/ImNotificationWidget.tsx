import {
	BellIcon,
	BellOffIcon,
	CheckCheckIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	CopyIcon,
	ExternalLinkIcon,
	SendIcon,
	ShieldAlertIcon,
	Trash2Icon,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { command, isTauri, providerAction, useProvider } from "../../../core/bridge";
import { useLocale, useT } from "../../../core/i18n";
import { useIsland } from "../../../core/island";
import { setSetting, useSetting } from "../../../core/settings";
import { NOTIFICATIONS_PROVIDER, type NotificationsState } from "../../../modules/notifications/types";
import { setPluginActivity } from "../activity";
import { dispatchQuickReply, type ImAppKind, mapNotificationsToImMessages, openQQ, openWeChat } from "../imClient";
import { usePanelSummary } from "./usePanelSummary";

const IM_DND_SETTING = {
	key: "module.notifications.imDnd",
	label: "marketplace.widgets.im.dndNormal",
	default: false,
} as const;

const IM_PLUGIN_ID = "com.island.im-notifications";

export function WeChatIcon({ size = 16, className = "" }: { size?: number; className?: string }) {
	return (
		<svg
			role="img"
			viewBox="0 0 24 24"
			width={size}
			height={size}
			fill="currentColor"
			className={className}
			xmlns="http://www.w3.org/2000/svg"
		>
			<title>WeChat</title>
			<path d="M8.691 2.188C3.891 2.188 0 5.476 0 9.53c0 2.212 1.17 4.203 3.002 5.55a.59.59 0 0 1 .213.665l-.39 1.48c-.019.07-.048.141-.048.213 0 .163.13.295.29.295a.326.326 0 0 0 .167-.054l1.903-1.114a.864.864 0 0 1 .717-.098 10.16 10.16 0 0 0 2.837.403c.276 0 .543-.027.811-.05-.857-2.578.157-4.972 1.932-6.446 1.703-1.415 3.882-1.98 5.853-1.838-.576-3.583-4.196-6.348-8.596-6.348zM5.785 5.991c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 0 1-1.162 1.178A1.17 1.17 0 0 1 4.623 7.17c0-.651.52-1.18 1.162-1.18zm5.813 0c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 0 1-1.162 1.178 1.17 1.17 0 0 1-1.162-1.178c0-.651.52-1.18 1.162-1.18zm5.34 2.867c-1.797-.052-3.746.512-5.28 1.786-1.72 1.428-2.687 3.72-1.78 6.22.942 2.453 3.666 4.229 6.884 4.229.826 0 1.622-.12 2.361-.336a.722.722 0 0 1 .598.082l1.584.926a.272.272 0 0 0 .14.047c.134 0 .24-.111.24-.247 0-.06-.023-.12-.038-.177l-.327-1.233a.582.582 0 0 1-.023-.156.49.49 0 0 1 .201-.398C23.024 18.48 24 16.82 24 14.98c0-3.21-2.931-5.837-6.656-6.088V8.89c-.135-.01-.27-.027-.407-.03zm-2.53 3.274c.535 0 .969.44.969.982a.976.976 0 0 1-.969.983.976.976 0 0 1-.969-.983c0-.542.434-.982.97-.982zm4.844 0c.535 0 .969.44.969.982a.976.976 0 0 1-.969.983.976.976 0 0 1-.969-.983c0-.542.434-.982.969-.982z" />
		</svg>
	);
}

export function QqIcon({ size = 16, className = "" }: { size?: number; className?: string }) {
	return (
		<svg
			role="img"
			viewBox="0 0 24 24"
			width={size}
			height={size}
			fill="currentColor"
			className={className}
			xmlns="http://www.w3.org/2000/svg"
		>
			<title>QQ</title>
			<path d="M21.395 15.035a40 40 0 0 0-.803-2.264l-1.079-2.695c.001-.032.014-.562.014-.836C19.526 4.632 17.351 0 12 0S4.474 4.632 4.474 9.241c0 .274.013.804.014.836l-1.08 2.695a39 39 0 0 0-.802 2.264c-1.021 3.283-.69 4.643-.438 4.673.54.065 2.103-2.472 2.103-2.472 0 1.469.756 3.387 2.394 4.771-.612.188-1.363.479-1.845.835-.434.32-.379.646-.301.778.343.578 5.883.369 7.482.189 1.6.18 7.14.389 7.483-.189.078-.132.132-.458-.301-.778-.483-.356-1.233-.646-1.846-.836 1.637-1.384 2.393-3.302 2.393-4.771 0 0 1.563 2.537 2.103 2.472.251-.03.581-1.39-.438-4.673" />
		</svg>
	);
}

export function ImNotificationBackground() {
	const notifState = useProvider<NotificationsState>(NOTIFICATIONS_PROVIDER);
	const imDnd = useSetting(IM_DND_SETTING);

	useEffect(() => {
		const messages = mapNotificationsToImMessages(notifState?.items ?? []);
		const unread = messages.filter((m) => m.unread);
		const latest = unread[0] ?? messages[0];
		if (!latest || unread.length === 0 || imDnd) {
			setPluginActivity(IM_PLUGIN_ID, null);
			return;
		}
		setPluginActivity(IM_PLUGIN_ID, {
			active: true,
			priority: 58,
			left: latest.sender,
			right: unread.length > 1 ? `+${unread.length}` : latest.app === "wechat" ? "微信" : "QQ",
			shortValue: unread.length > 1 ? `+${unread.length}` : latest.sender,
			pulse: true,
			accent: latest.app === "wechat" ? "#07C160" : "#12B7F5",
			icon: "MessageSquare",
			activityKey: String(latest.notificationId),
			peekDuration: 4500,
		});
	}, [notifState, imDnd]);

	useEffect(() => () => setPluginActivity(IM_PLUGIN_ID, null), []);
	return null;
}

export function ImNotificationWidget({ settings }: { settings: Record<string, unknown> }) {
	const t = useT();
	const locale = useLocale();
	const island = useIsland();
	const notifState = useProvider<NotificationsState>(NOTIFICATIONS_PROVIDER);
	const imDnd = useSetting(IM_DND_SETTING);

	const defaultApp = settings.defaultApp === "qq" ? "qq" : "wechat";
	const [filter, setFilter] = useState<"all" | ImAppKind>("all");
	const [page, setPage] = useState(0);
	const [replyText, setReplyText] = useState("");
	const [targetApp, setTargetApp] = useState<ImAppKind>(defaultApp);
	const [repliedSuccess, setRepliedSuccess] = useState(false);
	const [enabling, setEnabling] = useState(false);
	const [enableError, setEnableError] = useState<string | null>(null);

	const inputRef = useRef<HTMLInputElement>(null);

	useEffect(() => {
		return () => {
			island.keepOpen(false, "im-notifications");
		};
	}, [island]);

	const messages = mapNotificationsToImMessages(notifState?.items ?? []);
	const unreadCount = messages.filter((m) => m.unread).length;
	const filteredMessages = messages.filter((m) => filter === "all" || m.app === filter);
	const wechatOnline = notifState?.imRunning?.wechat ?? false;
	const qqOnline = notifState?.imRunning?.qq ?? false;
	const access = notifState?.access ?? (isTauri ? "noIdentity" : "allowed");
	const permissionGranted = access === "allowed";
	const isSummary = permissionGranted && messages.length === 0;
	usePanelSummary(IM_PLUGIN_ID, isSummary);
	const pageSize = island.mode === "peek" ? 2 : 3;
	const pageCount = Math.max(1, Math.ceil(filteredMessages.length / pageSize));
	const visiblePage = Math.min(page, pageCount - 1);
	const pageMessages = filteredMessages.slice(visiblePage * pageSize, (visiblePage + 1) * pageSize);
	const chooseFilter = (next: typeof filter) => {
		setFilter(next);
		setPage(0);
	};

	const handleToggleDnd = () => {
		setSetting(IM_DND_SETTING, !imDnd);
	};

	const handleMarkAllRead = (e?: React.MouseEvent) => {
		e?.stopPropagation();
		void providerAction(NOTIFICATIONS_PROVIDER, "markImRead").catch(() => {});
	};

	const handleClear = (e?: React.MouseEvent) => {
		e?.stopPropagation();
		void providerAction(NOTIFICATIONS_PROVIDER, "clearIm").catch(() => {});
	};

	const handleOpenMessage = (notificationId: number, app: ImAppKind, aumid?: string) => {
		if (isTauri && aumid) {
			void providerAction(NOTIFICATIONS_PROVIDER, "open", notificationId).catch(() => {
				if (app === "wechat") openWeChat();
				else openQQ();
			});
			return;
		}
		if (isTauri) {
			void providerAction(NOTIFICATIONS_PROVIDER, "markImRead").catch(() => {});
		}
		if (app === "wechat") openWeChat();
		else openQQ();
	};

	const triggerQuickReply = (text: string) => {
		if (!text.trim()) return;
		dispatchQuickReply(targetApp, text.trim());
		setRepliedSuccess(true);
		setReplyText("");
		setTimeout(() => setRepliedSuccess(false), 2200);
	};

	const handleSendReply = (e: React.FormEvent) => {
		e.preventDefault();
		triggerQuickReply(replyText);
	};

	const handleEnableNotifications = async () => {
		setEnabling(true);
		setEnableError(null);
		try {
			await providerAction(NOTIFICATIONS_PROVIDER, "enable");
		} catch (err) {
			setEnableError(err instanceof Error ? err.message : String(err));
		} finally {
			setEnabling(false);
		}
	};

	const formatAgo = (timestamp: number) => {
		const diffMin = Math.max(1, Math.floor((Date.now() - timestamp) / 60_000));
		const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "short" });
		return diffMin < 60 ? relative.format(-diffMin, "minute") : relative.format(-Math.floor(diffMin / 60), "hour");
	};

	const statusText = (() => {
		if (wechatOnline && qqOnline) return t("marketplace.widgets.im.statusBothOnline");
		if (wechatOnline) return t("marketplace.widgets.im.statusWeChatOnly");
		if (qqOnline) return t("marketplace.widgets.im.statusQqOnly");
		return t("marketplace.widgets.im.statusOffline");
	})();

	const quickPresets = [
		t("marketplace.widgets.im.presetAck"),
		t("marketplace.widgets.im.presetSoon"),
		t("marketplace.widgets.im.presetLater"),
	];

	return (
		<div
			className={`@container flex items-stretch gap-2 px-1 py-0.5 select-none ${isSummary ? "" : "h-full min-h-0"}`}
			data-panel-fill={isSummary ? undefined : ""}
		>
			{/* Left Column: Real Process Presence + Quick Launch */}
			<div className="flex w-32 shrink-0 flex-col justify-between gap-1 border-r border-white/8 pr-2 @max-[360px]:w-28">
				<div className="flex items-center gap-1.5">
					<div className="flex -space-x-2 shrink-0">
						<motion.div
							whileHover={{ scale: 1.08, zIndex: 10 }}
							className="relative flex size-6 items-center justify-center rounded-lg bg-[#07C160]/20 text-[#07C160] p-1.5 shadow-sm border border-[#07C160]/30"
						>
							<WeChatIcon size={16} />
							<span
								className={`absolute -right-0.5 -bottom-0.5 size-2 rounded-full border border-black ${
									wechatOnline ? "bg-[#07C160]" : "bg-white/25"
								}`}
							/>
						</motion.div>
						<motion.div
							whileHover={{ scale: 1.08, zIndex: 10 }}
							className="relative flex size-6 items-center justify-center rounded-lg bg-[#12B7F5]/20 text-[#12B7F5] p-1.5 shadow-sm border border-[#12B7F5]/30"
						>
							<QqIcon size={16} />
							<span
								className={`absolute -right-0.5 -bottom-0.5 size-2 rounded-full border border-black ${
									qqOnline ? "bg-[#12B7F5]" : "bg-white/25"
								}`}
							/>
						</motion.div>
					</div>
					<div className="min-w-0 flex-1">
						<div className="flex items-center gap-1.5">
							<span className="text-[11px] font-semibold leading-tight text-text">
								{t("marketplace.widgets.im.title")}
							</span>
							{unreadCount > 0 && (
								<span className="rounded-full bg-red-500 px-1.5 py-0.5 text-[9.5px] font-bold text-white tabular-nums">
									{unreadCount}
								</span>
							)}
						</div>
						<span className="truncate text-[10px] text-text-faint block" title={statusText}>
							{statusText}
						</span>
					</div>
				</div>

				{/* 1-Click Launch Buttons */}
				<div className="flex flex-col gap-1.5">
					<motion.button
						type="button"
						whileHover={{ scale: 1.02 }}
						whileTap={{ scale: 0.98 }}
						onClick={() => openWeChat()}
						className="flex cursor-pointer items-center justify-between rounded-2xl border border-[#07C160]/25 bg-[#07C160]/14 px-3 py-1.5 text-xs text-[#07C160] transition-colors hover:bg-[#07C160]/22"
					>
						<div className="flex items-center gap-1.5">
							<WeChatIcon size={13} />
							<span className="font-medium text-[11px]">{t("marketplace.widgets.im.openWeChat")}</span>
						</div>
						<ExternalLinkIcon size={11} className="opacity-70" />
					</motion.button>

					<motion.button
						type="button"
						whileHover={{ scale: 1.02 }}
						whileTap={{ scale: 0.98 }}
						onClick={() => openQQ()}
						className="flex cursor-pointer items-center justify-between rounded-2xl border border-[#12B7F5]/25 bg-[#12B7F5]/14 px-3 py-1.5 text-xs text-[#12B7F5] transition-colors hover:bg-[#12B7F5]/22"
					>
						<div className="flex items-center gap-1.5">
							<QqIcon size={13} />
							<span className="font-medium text-[11px]">{t("marketplace.widgets.im.openQQ")}</span>
						</div>
						<ExternalLinkIcon size={11} className="opacity-70" />
					</motion.button>
				</div>

				{/* Real DND Toggle & Mark Read */}
				<div className="flex items-center justify-between border-t border-white/6 pt-1.5 text-[10px] text-text-faint">
					<button
						type="button"
						onClick={handleToggleDnd}
						className={`flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 transition-colors ${
							imDnd ? "bg-amber-500/20 text-amber-300" : "hover:text-text"
						}`}
					>
						{imDnd ? <BellOffIcon size={11} /> : <BellIcon size={11} />}
						<span>{imDnd ? t("marketplace.widgets.im.dndActive") : t("marketplace.widgets.im.dndNormal")}</span>
					</button>

					{unreadCount > 0 && (
						<button
							type="button"
							onClick={handleMarkAllRead}
							className="flex cursor-pointer items-center gap-0.5 text-[10px] text-text-dim transition-colors hover:text-text"
						>
							<CheckCheckIcon size={11} />
							<span>{t("marketplace.widgets.im.markRead")}</span>
						</button>
					)}
				</div>
			</div>

			{/* Right Column: Filter Tabs, Real Notification Stream / Setup Guide, Copy & Jump Reply */}
			<div className="flex min-w-0 flex-1 flex-col justify-between gap-1">
				<div className="flex shrink-0 flex-wrap items-center justify-between gap-x-1 border-b border-white/8 pb-1">
					<div className="flex items-center gap-1">
						<button
							type="button"
							aria-pressed={filter === "all"}
							onClick={() => chooseFilter("all")}
							className={`rounded-lg px-2 py-0.5 text-xs font-medium transition-colors cursor-pointer ${
								filter === "all" ? "bg-white/12 text-white border border-white/20" : "text-text-faint hover:text-text"
							}`}
						>
							{t("marketplace.widgets.im.filterAll")}
						</button>
						<button
							type="button"
							aria-pressed={filter === "wechat"}
							onClick={() => chooseFilter("wechat")}
							className={`flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs font-medium transition-colors cursor-pointer ${
								filter === "wechat"
									? "bg-[#07C160]/20 text-[#07C160] border border-[#07C160]/30"
									: "text-text-faint hover:text-text"
							}`}
						>
							<WeChatIcon size={11} />
							<span>{t("marketplace.widgets.pluginExtras.im.wechat")}</span>
						</button>
						<button
							type="button"
							aria-pressed={filter === "qq"}
							onClick={() => chooseFilter("qq")}
							className={`flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs font-medium transition-colors cursor-pointer ${
								filter === "qq"
									? "bg-[#12B7F5]/20 text-[#12B7F5] border border-[#12B7F5]/30"
									: "text-text-faint hover:text-text"
							}`}
						>
							<QqIcon size={11} />
							<span>QQ</span>
						</button>
					</div>

					<div className="flex flex-wrap items-center gap-1">
						{quickPresets.map((preset) => (
							<button
								key={preset}
								type="button"
								onClick={() => triggerQuickReply(preset)}
								title={t("marketplace.widgets.im.presetTitle", { text: preset })}
								className="shrink-0 whitespace-nowrap rounded-md bg-white/5 px-1 py-0.5 text-[10px] text-text-dim hover:bg-white/12 hover:text-text transition-colors cursor-pointer"
							>
								{preset}
							</button>
						))}
						{messages.length > 0 && (
							<button
								type="button"
								onClick={handleClear}
								className="rounded-full p-1 text-text-faint hover:text-red-400 transition-colors cursor-pointer"
								title={t("marketplace.widgets.im.clearAll")}
							>
								<Trash2Icon size={12} />
							</button>
						)}
					</div>
				</div>

				{/* Middle: Notification Stream OR Permission Setup Card */}
				<div className="flex flex-col gap-0.5">
					{!permissionGranted ? (
						<div className="flex flex-col justify-center gap-1.5 rounded-xl border border-amber-400/20 bg-amber-400/8 px-2.5 py-2">
							<div className="flex items-center justify-between gap-2">
								<span className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-200">
									<ShieldAlertIcon size={13} className="shrink-0" />
									{t(
										access === "denied"
											? "marketplace.widgets.im.permissionDeniedTitle"
											: "marketplace.widgets.im.permissionSetupTitle",
									)}
								</span>
								<div className="flex items-center gap-1 shrink-0">
									{access === "noIdentity" && (
										<button
											type="button"
											disabled={enabling}
											onClick={() => void handleEnableNotifications()}
											className="rounded-md bg-amber-400/25 px-2 py-0.5 text-[10px] font-semibold text-amber-100 hover:bg-amber-400/35 disabled:opacity-50 cursor-pointer"
										>
											{t("marketplace.widgets.im.btnEnableListener")}
										</button>
									)}
									<button
										type="button"
										onClick={() =>
											void providerAction(NOTIFICATIONS_PROVIDER, access === "denied" ? "openPrivacy" : "openDeveloper")
										}
										className="rounded-md bg-white/10 px-2 py-0.5 text-[10px] text-text hover:bg-white/16 cursor-pointer"
									>
										{t(
											access === "denied"
												? "marketplace.widgets.im.btnOpenPrivacy"
												: "marketplace.widgets.im.btnOpenDeveloper",
										)}
									</button>
								</div>
							</div>
							<p className="text-[10px] leading-snug text-text-dim">
								{enableError || notifState?.error || t("marketplace.widgets.im.permissionHint")}
							</p>
						</div>
					) : filteredMessages.length === 0 ? (
						<div className="flex flex-col items-center justify-center py-0.5 gap-0.5 text-center">
							<span className="text-[11px] text-text-dim" title={t("marketplace.widgets.im.emptyStreamHint")}>
								{t("marketplace.widgets.im.emptyStreamTitle")}
							</span>
							{!isSummary && (
								<span className="text-[10px] text-text-faint">{t("marketplace.widgets.im.emptyStreamHint")}</span>
							)}
						</div>
					) : (
						pageMessages.map((msg) => (
							<motion.button
								type="button"
								key={msg.id}
								title={msg.content}
								whileHover={{ backgroundColor: "rgba(255, 255, 255, 0.08)" }}
								onClick={() => handleOpenMessage(msg.notificationId, msg.app, msg.aumid)}
								className={`group flex items-center justify-between rounded-xl px-2 py-0.5 text-left text-xs cursor-pointer border transition-colors ${
									msg.unread ? "bg-white/6 border-white/12" : "bg-white/3 border-white/5 opacity-85"
								}`}
							>
								<div className="flex items-center gap-2 min-w-0 flex-1 pr-2">
									<div
										className="flex size-5 shrink-0 items-center justify-center rounded-lg shadow-sm overflow-hidden"
										style={{ backgroundColor: `${msg.avatarColor}25`, color: msg.avatarColor }}
									>
										{msg.logo ? (
											<img src={msg.logo} alt="" className="size-full object-cover" />
										) : msg.app === "wechat" ? (
											<WeChatIcon size={12} />
										) : (
											<QqIcon size={12} />
										)}
									</div>
									<div className="flex flex-col min-w-0">
										<div className="flex items-center gap-1.5">
											<span className="truncate font-semibold text-text text-[11px]/[1.05]">{msg.sender}</span>
											{msg.unread && <span className="size-1.5 rounded-full bg-red-500 shrink-0" />}
										</div>
										<span className="truncate text-[10px]/[1.05] text-text-dim">{msg.content}</span>
									</div>
								</div>

								<span className="text-[9.5px] text-text-faint font-mono shrink-0">{formatAgo(msg.timestamp)}</span>
							</motion.button>
						))
					)}
					{pageCount > 1 && (
						<nav className="flex shrink-0 items-center justify-center gap-1.5 text-[10px] tabular-nums text-text-dim">
							<button
								type="button"
								aria-label={t("pluginQuality.previousPage")}
								disabled={visiblePage === 0}
								onClick={() => setPage(visiblePage - 1)}
								className="grid size-5 place-items-center rounded-md hover:bg-white/10 disabled:opacity-30"
							>
								<ChevronLeftIcon size={13} />
							</button>
							<span aria-live="polite">
								{visiblePage + 1} / {pageCount} · {filteredMessages.length}
							</span>
							<button
								type="button"
								aria-label={t("pluginQuality.nextPage")}
								disabled={visiblePage + 1 >= pageCount}
								onClick={() => setPage(visiblePage + 1)}
								className="grid size-5 place-items-center rounded-md hover:bg-white/10 disabled:opacity-30"
							>
								<ChevronRightIcon size={13} />
							</button>
						</nav>
					)}
				</div>

				{/* Bottom: Honest Copy & Jump Reply Bar */}
				<form
					onSubmit={handleSendReply}
					className="relative flex shrink-0 items-center gap-1 rounded-full border border-white/10 bg-white/[0.05] px-1.5 py-0.5 transition-colors focus-within:border-[#07C160]/50"
					data-no-drag
				>
					<button
						type="button"
						onClick={() => setTargetApp(targetApp === "wechat" ? "qq" : "wechat")}
						className="flex shrink-0 cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium transition-colors"
						style={{
							backgroundColor: targetApp === "wechat" ? "#07C16025" : "#12B7F525",
							color: targetApp === "wechat" ? "#07C160" : "#12B7F5",
						}}
					>
						{targetApp === "wechat" ? <WeChatIcon size={11} /> : <QqIcon size={11} />}
						<span>{targetApp === "wechat" ? t("marketplace.widgets.pluginExtras.im.wechat") : "QQ"}</span>
					</button>

					<input
						ref={inputRef}
						type="text"
						value={replyText}
						onChange={(e) => setReplyText(e.target.value)}
						onFocus={() => {
							island.keepOpen(true, "im-notifications");
							void command("focus_island");
						}}
						onBlur={() => island.keepOpen(false, "im-notifications")}
						onKeyDown={(e) => {
							if (e.key !== "Escape") return;
							e.stopPropagation();
							e.currentTarget.blur();
						}}
						onMouseDown={() => {
							island.keepOpen(true, "im-notifications");
							void command("focus_island");
						}}
						placeholder={t("marketplace.widgets.im.replyPlaceholder")}
						className="min-w-0 flex-1 bg-transparent text-[11px] text-text placeholder:text-text-faint focus:outline-none"
					/>

					<AnimatePresence>
						{repliedSuccess && (
							<motion.span
								initial={{ opacity: 0, scale: 0.9 }}
								animate={{ opacity: 1, scale: 1 }}
								exit={{ opacity: 0 }}
								role="status"
								className="absolute right-0 bottom-full z-10 flex items-center gap-0.5 rounded-lg bg-[#18231d] px-2 py-1 text-[10px] font-medium text-emerald-400"
							>
								<CopyIcon size={10} />
								{t("marketplace.widgets.im.copiedAndOpened")}
							</motion.span>
						)}
					</AnimatePresence>

					<motion.button
						type="submit"
						whileHover={{ scale: 1.04 }}
						whileTap={{ scale: 0.94 }}
						disabled={!replyText.trim()}
						className="flex shrink-0 cursor-pointer items-center gap-1 rounded-full px-2.5 py-0.5 text-[10.5px] font-medium text-white shadow transition-colors disabled:cursor-not-allowed disabled:opacity-40"
						style={{
							backgroundColor: targetApp === "wechat" ? "#07C160" : "#12B7F5",
						}}
					>
						<SendIcon size={10} />
						<span>{t("marketplace.widgets.im.btnReply")}</span>
					</motion.button>
				</form>
			</div>
		</div>
	);
}
