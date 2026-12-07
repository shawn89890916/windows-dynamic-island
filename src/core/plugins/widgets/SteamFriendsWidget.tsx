import { CircleIcon, ExternalLinkIcon, Gamepad2Icon, MessageSquareIcon, RefreshCwIcon } from "lucide-react";
import { motion } from "motion/react";
import { useCallback, useEffect, useRef } from "react";
import { command, isTauri, openExternal } from "../../../core/bridge";
import { useT } from "../../../core/i18n";
import { pushPluginAlert, setPluginActivity } from "../activity";
import { NeedsConfigCard } from "./NeedsConfigCard";
import { usePluginRefresh } from "./usePluginRefresh";

const STEAM_PLUGIN_ID = "com.island.steam-friends";

interface SteamFriend {
	id: string;
	name: string;
	game?: string;
	status: "inGame" | "online" | "away" | "offline";
}

interface RawPlayer {
	steamid: string;
	personaname?: string;
	gameextrainfo?: string;
	gameid?: string;
	personastate: number;
}

async function fetchSteamPlayersList(apiKey: string, steamId: string, signal?: AbortSignal): Promise<SteamFriend[]> {
	let players: RawPlayer[];
	if (isTauri) {
		try {
			players = await command<RawPlayer[]>("plugin_steam_friends", { steamId });
		} catch (error) {
			throw Error(typeof error === "string" ? error : "steamError");
		}
	} else {
		const request = async <T,>(method: string, args: Record<string, string>): Promise<T> => {
			const params = new URLSearchParams({ key: apiKey, ...args });
			const response = await fetch(`https://api.steampowered.com/ISteamUser/${method}/?${params}`, { signal });
			if (response.status === 401 || response.status === 403) throw Error("steamPrivate");
			if (response.status === 429) throw Error("steamRate");
			if (!response.ok) throw Error("steamError");
			return response.json() as Promise<T>;
		};
		const list = await request<{ friendslist?: { friends?: { steamid: string }[] } }>("GetFriendList/v0001", {
			steamid: steamId,
			relationship: "friend",
		});
		if (!Array.isArray(list.friendslist?.friends)) throw Error("steamError");
		const ids = [
			...new Set(list.friendslist.friends.map((friend) => friend.steamid).filter((id) => /^\d{17}$/.test(id))),
		];
		players = [];
		for (let offset = 0; offset < ids.length; offset += 100) {
			const result = await request<{ response?: { players?: RawPlayer[] } }>("GetPlayerSummaries/v0002", {
				steamids: ids.slice(offset, offset + 100).join(","),
			});
			if (!Array.isArray(result.response?.players)) throw Error("steamError");
			players.push(...result.response.players);
		}
	}
	const rank = { inGame: 0, online: 1, away: 2, offline: 3 };
	return players
		.map(
			(player): SteamFriend => ({
				id: player.steamid,
				name: player.personaname ?? "",
				game: player.gameextrainfo,
				status:
					(player.gameid && player.gameid !== "0") || player.gameextrainfo
						? "inGame"
						: player.personastate === 0
							? "offline"
							: [2, 3, 4].includes(player.personastate)
								? "away"
								: "online",
			}),
		)
		.sort((a, b) => rank[a.status] - rank[b.status] || a.name.localeCompare(b.name));
}

export function SteamFriendsBackground({ settings }: { settings: Record<string, unknown> }) {
	const t = useT();
	const apiKey = String(settings.steamApiKey ?? "").trim();
	const steamId = String(settings.steamId64 ?? "").trim();
	const notifyOnGameStart = settings.notifyOnGameStart !== false;
	const isConfigured = Boolean(apiKey && steamId);
	const initializedRef = useRef(false);
	const previousGamesRef = useRef<Map<string, string | undefined>>(new Map());

	useEffect(() => {
		initializedRef.current = false;
		previousGamesRef.current.clear();
		if (!isConfigured) {
			setPluginActivity(STEAM_PLUGIN_ID, null);
			return;
		}

		let disposed = false;
		const controller = new AbortController();

		const poll = async () => {
			try {
				const list = await fetchSteamPlayersList(apiKey, steamId, controller.signal);
				if (disposed) return;

				const playing = list.filter((f) => f.status === "inGame");
				if (playing.length > 0) {
					const lead = playing[0];
					setPluginActivity(STEAM_PLUGIN_ID, {
						active: false,
						ambient: true,
						priority: 26,
						left: lead.name || "Steam",
						right:
							playing.length > 1
								? `${lead.game ?? "Steam"} +${playing.length - 1}`
								: (lead.game ?? t("marketplace.widgets.pluginExtras.steam.inGameBadge")),
						shortValue: String(playing.length),
						sub: lead.game ?? undefined,
						accent: "#AB47BC",
						icon: "Gamepad2",
					});
				} else {
					setPluginActivity(STEAM_PLUGIN_ID, null);
				}

				if (!initializedRef.current) {
					initializedRef.current = true;
					for (const f of list) previousGamesRef.current.set(f.id, f.status === "inGame" ? f.game : undefined);
					return;
				}

				if (notifyOnGameStart) {
					for (const f of list) {
						const prevGame = previousGamesRef.current.get(f.id);
						const nextGame = f.status === "inGame" ? f.game || "Steam" : undefined;
						previousGamesRef.current.set(f.id, nextGame);
						if (nextGame && nextGame !== prevGame) {
							void pushPluginAlert(
								{
									id: `plugin.steam.${f.id}`,
									caption: "Steam",
									title: f.name || t("marketplace.widgets.pluginExtras.steam.friendFallback"),
									badge: t("marketplace.widgets.pluginExtras.steam.inGameBadge"),
									subtitle: t("marketplace.widgets.pluginExtras.steam.playing", { game: nextGame }),
									icon: "star",
									color: "#AB47BC",
									expand: true,
									priority: 58,
									durationSecs: 6,
								},
								{ dedupeKey: `steam:${f.id}:${nextGame}`, cooldownMs: 10 * 60_000 },
							);
							break;
						}
					}
				}
			} catch {
				// Ignore transient Steam polling failures.
			}
		};

		void poll();
		const timer = window.setInterval(() => void poll(), 120_000);
		return () => {
			disposed = true;
			controller.abort();
			window.clearInterval(timer);
		};
	}, [apiKey, steamId, isConfigured, notifyOnGameStart, t]);

	useEffect(() => () => setPluginActivity(STEAM_PLUGIN_ID, null), []);

	return null;
}

export function SteamFriendsWidget({ settings }: { settings: Record<string, unknown> }) {
	const t = useT();
	const apiKey = String(settings.steamApiKey ?? "").trim();
	const steamId = String(settings.steamId64 ?? "").trim();
	const isConfigured = Boolean(apiKey && steamId);
	const fetchSteamFriends = useCallback(
		async (signal: AbortSignal) => fetchSteamPlayersList(apiKey, steamId, signal),
		[apiKey, steamId],
	);
	const {
		data: friends = [],
		loading,
		error,
		refresh,
	} = usePluginRefresh(`steam:${steamId}`, 120_000, fetchSteamFriends, isConfigured);
	const errorText = error
		? t(
				error === "steamPrivate" || error === "steamRate"
					? (`pluginQuality.${error}` as "pluginQuality.steamPrivate" | "pluginQuality.steamRate")
					: "pluginQuality.steamError",
			)
		: null;

	if (!isConfigured) {
		return (
			<NeedsConfigCard
				pluginId="com.island.steam-friends"
				title={t("marketplace.widgets.pluginExtras.steam.needsTitle")}
				description={t("marketplace.widgets.pluginExtras.steam.needsDescription")}
				icon={<Gamepad2Icon size={18} />}
				accentColor="#AB47BC"
				externalUrl="https://steamcommunity.com/dev/apikey"
				externalLabel={t("marketplace.ui.configureGuide")}
				settingsDefs={[
					{
						key: "steamApiKey",
						label: t("marketplace.widgets.pluginExtras.steam.apiKeyLabel"),
						type: "password",
						default: "",
					},
					{
						key: "steamId64",
						label: t("marketplace.widgets.pluginExtras.steam.keyLabel"),
						type: "text",
						default: "",
					},
				]}
				currentSettings={settings}
			/>
		);
	}

	const playingFriends = friends.filter((f) => f.status === "inGame");

	return (
		<div className="flex h-full flex-col justify-center gap-2 px-1 select-none">
			{/* Top Bar: Header Summary & Quick Action */}
			<div className="flex items-center justify-between border-b border-white/8 pb-1.5">
				<div className="flex items-center gap-3 min-w-0">
					<div className="flex size-9 flex-none items-center justify-center rounded-2xl bg-purple-500/18 text-purple-400">
						<Gamepad2Icon size={18} />
					</div>
					<div className="min-w-0">
						<div className="flex items-center gap-2 flex-wrap">
							<span className="text-[13px] font-semibold text-text whitespace-nowrap">
								{t("marketplace.widgets.pluginExtras.steam.title")}
							</span>
							<span className="rounded-full bg-emerald-500/18 px-2 py-0.5 text-[10px] font-medium text-emerald-400 whitespace-nowrap">
								{t("marketplace.widgets.pluginExtras.steam.playingCount", { n: playingFriends.length })}
							</span>
						</div>
						<p className="text-[11px] text-text-faint whitespace-nowrap">
							{t("marketplace.widgets.pluginExtras.steam.friendsOnline", {
								n: friends.filter((friend) => friend.status !== "offline").length,
							})}
						</p>
					</div>
				</div>

				<div className="flex items-center gap-2 ml-3">
					<button
						type="button"
						onClick={refresh}
						disabled={loading}
						className="flex size-7.5 items-center justify-center rounded-full bg-white/6 text-text-faint hover:bg-white/12 hover:text-text transition-colors"
						title={t("marketplace.widgets.pluginExtras.steam.refresh")}
					>
						<RefreshCwIcon size={12} className={loading ? "animate-spin text-purple-400" : ""} />
					</button>

					<motion.button
						type="button"
						whileHover={{ scale: 1.05 }}
						whileTap={{ scale: 0.92 }}
						onClick={(e) => {
							e.stopPropagation();
							openExternal("steam://open/friends");
						}}
						className="flex h-7.5 shrink-0 items-center gap-1.5 rounded-full bg-white/10 px-3 text-xs font-semibold text-text transition-colors hover:bg-white/18"
					>
						<span>{t("marketplace.widgets.pluginExtras.steam.openSteam")}</span>
						<ExternalLinkIcon size={11} className="opacity-60" />
					</motion.button>
				</div>
			</div>

			{errorText && friends.length > 0 && (
				<p role="status" className="text-xs text-amber-200">
					{errorText}
				</p>
			)}
			{friends.length === 0 ? (
				<div className="flex items-center justify-center py-4 text-xs text-text-faint">
					{loading
						? t("marketplace.widgets.pluginExtras.steam.loading")
						: error
							? errorText
							: t("marketplace.widgets.pluginExtras.steam.empty")}
				</div>
			) : (
				<div className="grid min-h-0 flex-1 grid-cols-2 gap-2 overflow-y-auto pr-0.5 no-scrollbar">
					{friends.map((f) => (
						<div
							key={f.id}
							className="flex flex-col justify-between rounded-xl border border-white/6 bg-white/4 p-2 transition-colors hover:border-white/15"
						>
							<div className="flex items-center justify-between gap-1.5">
								<div className="flex items-center gap-2 min-w-0">
									<div className="relative shrink-0">
										<div className="flex size-6 items-center justify-center rounded-lg bg-purple-500/20 text-[10px] font-bold text-text">
											{f.name.slice(0, 1) || "?"}
										</div>
										<CircleIcon
											size={6}
											className={`absolute -right-0.5 -bottom-0.5 ${
												f.game ? "fill-emerald-400 text-emerald-400" : "fill-sky-400 text-sky-400"
											}`}
										/>
									</div>
									<span className="truncate text-[11.5px] font-semibold text-text">
										{f.name || t("marketplace.widgets.pluginExtras.steam.friendFallback")}
									</span>
								</div>

								<button
									type="button"
									title={t("marketplace.widgets.pluginExtras.steam.chat")}
									onClick={(e) => {
										e.stopPropagation();
										openExternal(`steam://friends/message/${f.id}`);
									}}
									className="rounded-full p-1 text-text-faint hover:text-text"
								>
									<MessageSquareIcon size={11} />
								</button>
							</div>

							<div className="mt-1 flex items-center">
								<span className="truncate rounded px-1.5 py-0.5 text-[10px] font-medium bg-emerald-500/12 text-emerald-400">
									{f.game
										? t("marketplace.widgets.pluginExtras.steam.playing", { game: f.game })
										: t(`pluginQuality.steamStatus.${f.status}`)}
								</span>
							</div>
						</div>
					))}
				</div>
			)}
		</div>
	);
}
