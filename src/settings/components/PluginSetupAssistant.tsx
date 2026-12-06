import {
	AlertCircleIcon,
	CheckCircle2Icon,
	ExternalLinkIcon,
	FolderOpenIcon,
	MapPinIcon,
	RefreshCwIcon,
	ShieldCheckIcon,
	SparklesIcon,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { command, isTauri, openExternal, providerAction, useProvider } from "../../core/bridge";
import { useT } from "../../core/i18n";
import { getPluginSetupStatus, pluginSupportsGuidedSetup } from "../../core/plugins/setupStatus";
import type { InstalledPlugin } from "../../core/plugins/types";
import { detectLocalCity } from "../../core/plugins/weatherClient";
import { NOTIFICATIONS_PROVIDER, type NotificationsState } from "../../modules/notifications/types";
import { useSettingsToast } from "./SettingsToast";

interface VpnDetectResult {
	found: boolean;
	endpoint?: string | null;
	secret?: string | null;
	clientName?: string | null;
	mode?: string | null;
	defaultGroup?: string | null;
	groups: string[];
}

interface DetectedObsidianVault {
	id: string;
	name: string;
	path: string;
	open: boolean;
	ts: number;
}

interface EverythingDetectResult {
	found: boolean;
	port?: number | null;
	running: boolean;
	totalResults?: number | null;
}

const PRESET_CITIES = ["Beijing", "Shanghai", "Shenzhen", "Hangzhou", "Tokyo", "London"];

export function PluginSetupAssistant({
	plugin,
	formValues,
	diagLoading,
	hasDiagnostic,
	onApplyBatch,
	onRunDiagnostic,
}: {
	plugin: InstalledPlugin;
	formValues: Record<string, unknown>;
	diagLoading: boolean;
	hasDiagnostic: boolean;
	onApplyBatch: (patch: Record<string, unknown>) => Promise<void>;
	onRunDiagnostic: () => Promise<void>;
}) {
	const t = useT();
	const notify = useSettingsToast();
	const notifState = useProvider<NotificationsState>(NOTIFICATIONS_PROVIDER);

	const [detecting, setDetecting] = useState(false);
	const [statusMessage, setStatusMessage] = useState<string | null>(null);
	const [vaults, setVaults] = useState<DetectedObsidianVault[]>([]);
	const [vaultsLoaded, setVaultsLoaded] = useState(false);
	const [everythingState, setEverythingState] = useState<EverythingDetectResult | null>(null);

	const id = plugin.manifest.id;
	const livePlugin: InstalledPlugin = { ...plugin, customSettings: { ...plugin.customSettings, ...formValues } };
	const setup = getPluginSetupStatus(livePlugin, notifState?.access);

	const loadVaults = useCallback(async () => {
		if (!isTauri || id !== "com.island.obsidian") return;
		setDetecting(true);
		try {
			const res = await command<DetectedObsidianVault[]>("detect_obsidian_vaults");
			setVaults(Array.isArray(res) ? res : []);
		} catch {
			setVaults([]);
		} finally {
			setVaultsLoaded(true);
			setDetecting(false);
		}
	}, [id]);

	useEffect(() => {
		setStatusMessage(null);
		setEverythingState(null);
		if (id === "com.island.obsidian") {
			void loadVaults();
		}
	}, [id, loadVaults]);

	if (!pluginSupportsGuidedSetup(id)) return null;

	const handleDetectVpn = async () => {
		setDetecting(true);
		setStatusMessage(null);
		try {
			const res = await command<VpnDetectResult>("detect_vpn_controller");
			if (res?.found && res.endpoint) {
				const patch: Record<string, unknown> = {
					controllerUrl: res.endpoint,
					...(res.secret ? { controllerSecret: res.secret } : {}),
					...(res.defaultGroup ? { proxyGroup: res.defaultGroup } : {}),
				};
				await onApplyBatch(patch);
				const msg = t("setupUx.vpnFound", {
					client: res.clientName || "Clash",
					endpoint: res.endpoint,
					group: res.defaultGroup || "AUTO",
				});
				setStatusMessage(msg);
				notify({ message: msg });
			} else {
				const msg = t("setupUx.vpnNotFound");
				setStatusMessage(msg);
				notify({ message: msg, error: true });
			}
		} catch {
			notify({ message: t("setupUx.detectFailed"), error: true });
		} finally {
			setDetecting(false);
		}
	};

	const handleDetectEverything = async () => {
		setDetecting(true);
		setStatusMessage(null);
		try {
			const res = await command<EverythingDetectResult>("detect_everything_port");
			setEverythingState(res);
			if (res?.found && res.port) {
				await onApplyBatch({ httpPort: res.port });
				const msg = t("setupUx.everythingFound", { port: res.port });
				setStatusMessage(msg);
				notify({ message: msg });
			} else {
				const msg = t(res?.running ? "setupUx.everythingRunningNoHttp" : "setupUx.everythingNotRunning");
				setStatusMessage(msg);
				notify({ message: msg, error: true });
			}
		} catch {
			notify({ message: t("setupUx.detectFailed"), error: true });
		} finally {
			setDetecting(false);
		}
	};

	const handleDetectCity = async () => {
		setDetecting(true);
		setStatusMessage(null);
		try {
			const city = await detectLocalCity();
			if (city) {
				await onApplyBatch({ city });
				const msg = t("setupUx.weatherCityFound", { city });
				setStatusMessage(msg);
				notify({ message: msg });
			} else {
				const msg = t("setupUx.weatherCityNotFound");
				setStatusMessage(msg);
				notify({ message: msg, error: true });
			}
		} catch {
			notify({ message: t("setupUx.detectFailed"), error: true });
		} finally {
			setDetecting(false);
		}
	};

	const access = notifState?.access ?? (isTauri ? "noIdentity" : "allowed");
	const imAllowed = access === "allowed";
	const wechatOnline = notifState?.imRunning?.wechat ?? false;
	const qqOnline = notifState?.imRunning?.qq ?? false;

	return (
		<Card className="p-4">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex min-w-0 items-center gap-2.5">
					{setup.ready ? (
						<CheckCircle2Icon size={18} className="shrink-0 text-emerald-400" />
					) : (
						<AlertCircleIcon size={18} className="shrink-0 text-amber-400" />
					)}
					<div className="min-w-0">
						<div className="flex items-center gap-2">
							<h2 className="text-sm font-semibold text-text">{t("setupUx.assistantTitle")}</h2>
							<span
								className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
									setup.ready ? "bg-emerald-500/15 text-emerald-300" : "bg-amber-500/15 text-amber-300"
								}`}
							>
								{t(setup.ready ? "setupUx.statusReady" : "setupUx.statusNeedsSetup")}
							</span>
						</div>
						<p className="mt-0.5 text-xs text-text-dim">
							{setup.reasonKey ? t(setup.reasonKey) : t("setupUx.statusReadyDesc")}
						</p>
					</div>
				</div>

				<div className="flex flex-wrap items-center gap-2">
					{id === "com.island.vpn" && isTauri && (
						<Button variant="primary" disabled={detecting} onClick={() => void handleDetectVpn()}>
							<SparklesIcon size={13} className={detecting ? "animate-spin" : undefined} />
							{t(detecting ? "setupUx.detecting" : "setupUx.autoDetectVpn")}
						</Button>
					)}
					{id === "com.island.everything" && isTauri && (
						<Button variant="primary" disabled={detecting} onClick={() => void handleDetectEverything()}>
							<SparklesIcon size={13} className={detecting ? "animate-spin" : undefined} />
							{t(detecting ? "setupUx.detecting" : "setupUx.autoDetectEverything")}
						</Button>
					)}
					{id === "com.island.obsidian" && isTauri && (
						<Button disabled={detecting} onClick={() => void loadVaults()}>
							<RefreshCwIcon size={13} className={detecting ? "animate-spin" : undefined} />
							{t("setupUx.rescanVaults")}
						</Button>
					)}
					{id === "com.island.weather" && (
						<Button variant="primary" disabled={detecting} onClick={() => void handleDetectCity()}>
							<MapPinIcon size={13} />
							{t(detecting ? "setupUx.detecting" : "setupUx.autoDetectCity")}
						</Button>
					)}
					{id === "com.island.steam-friends" && (
						<Button onClick={() => void openExternal("https://steamcommunity.com/dev/apikey")}>
							<ExternalLinkIcon size={13} />
							{t("setupUx.getSteamKey")}
						</Button>
					)}
					{id === "com.island.navopath" && (
						<Button onClick={() => void openExternal("https://navopath-planner.vercel.app")}>
							<ExternalLinkIcon size={13} />
							{t("setupUx.openNavopath")}
						</Button>
					)}
					{hasDiagnostic && (
						<Button disabled={diagLoading} onClick={() => void onRunDiagnostic()}>
							<RefreshCwIcon size={13} className={diagLoading ? "animate-spin" : undefined} />
							{t(diagLoading ? "marketplace.ui.testingConnection" : "marketplace.ui.testConnection")}
						</Button>
					)}
				</div>
			</div>

			{statusMessage && (
				<p className="mt-2.5 rounded-lg bg-white/5 px-3 py-2 text-xs text-text-dim" role="status">
					{statusMessage}
				</p>
			)}

			{id === "com.island.obsidian" && vaultsLoaded && (
				<div className="mt-3 border-t border-hairline pt-3">
					<p className="mb-2 text-xs font-medium text-text-dim">{t("setupUx.detectedVaults")}</p>
					{vaults.length > 0 ? (
						<div className="flex flex-wrap gap-2">
							{vaults.map((v) => {
								const selected = String(formValues.vaultPath ?? "").trim() === v.path;
								return (
									<button
										key={v.id}
										type="button"
										onClick={() => void onApplyBatch({ vaultPath: v.path })}
										className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition-colors cursor-pointer ${
											selected
												? "border-accent/60 bg-accent/15 text-text"
												: "border-white/10 bg-white/4 text-text-dim hover:bg-white/10 hover:text-text"
										}`}
										title={v.path}
									>
										<FolderOpenIcon size={12} className="shrink-0" />
										<span className="font-medium">{v.name}</span>
										{v.open && (
											<span className="rounded bg-emerald-500/20 px-1.5 py-px text-[10px] text-emerald-300">
												{t("setupUx.vaultOpen")}
											</span>
										)}
									</button>
								);
							})}
						</div>
					) : (
						<p className="text-xs text-text-faint">{t("setupUx.noVaultsFound")}</p>
					)}
				</div>
			)}

			{id === "com.island.weather" && (
				<div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-hairline pt-3">
					<span className="mr-1 text-xs text-text-faint">{t("setupUx.quickCities")}</span>
					{PRESET_CITIES.map((cityName) => {
						const active =
							String(formValues.city ?? "")
								.trim()
								.toLowerCase() === cityName.toLowerCase();
						return (
							<button
								key={cityName}
								type="button"
								onClick={() => void onApplyBatch({ city: cityName })}
								className={`rounded-md px-2 py-0.5 text-xs transition-colors cursor-pointer ${
									active ? "bg-accent/20 text-accent font-medium" : "bg-white/6 text-text-dim hover:bg-white/12"
								}`}
							>
								{cityName}
							</button>
						);
					})}
				</div>
			)}

			{id === "com.island.everything" && everythingState && !everythingState.found && (
				<div className="mt-3 rounded-lg border border-amber-400/20 bg-amber-400/8 px-3 py-2 text-xs text-amber-100">
					{t(everythingState.running ? "setupUx.everythingGuideRunning" : "setupUx.everythingGuideClosed")}
				</div>
			)}

			{id === "com.island.im-notifications" && (
				<div className="mt-3 flex flex-col gap-2 border-t border-hairline pt-3">
					<div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/4 px-3 py-2 text-xs">
						<div className="flex items-center gap-2">
							<ShieldCheckIcon size={14} className={imAllowed ? "text-emerald-400" : "text-amber-300"} />
							<span className="font-medium text-text">{t("setupUx.imStep1Title")}</span>
						</div>
						<Button onClick={() => void providerAction(NOTIFICATIONS_PROVIDER, "openDeveloper")}>
							{t("marketplace.widgets.im.btnOpenDeveloper")}
						</Button>
					</div>

					<div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/4 px-3 py-2 text-xs">
						<div className="flex items-center gap-2">
							{imAllowed ? (
								<CheckCircle2Icon size={14} className="text-emerald-400" />
							) : (
								<AlertCircleIcon size={14} className="text-amber-300" />
							)}
							<div>
								<span className="font-medium text-text">{t("setupUx.imStep2Title")}</span>
								<p className="text-[11px] text-text-faint">{t(`notifications.access.${access}`)}</p>
							</div>
						</div>
						<div className="flex items-center gap-2">
							{access === "noIdentity" && (
								<Button variant="primary" onClick={() => void providerAction(NOTIFICATIONS_PROVIDER, "enable")}>
									{t("marketplace.widgets.im.btnEnableListener")}
								</Button>
							)}
							{access === "denied" && (
								<Button variant="primary" onClick={() => void providerAction(NOTIFICATIONS_PROVIDER, "openPrivacy")}>
									{t("marketplace.widgets.im.btnOpenPrivacy")}
								</Button>
							)}
							{imAllowed && (
								<span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10.5px] font-medium text-emerald-300">
									{t("notifications.access.on")}
								</span>
							)}
						</div>
					</div>

					<div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/4 px-3 py-2 text-xs">
						<div>
							<span className="font-medium text-text">{t("setupUx.imStep3Title")}</span>
							<p className="text-[11px] text-text-faint">{t("setupUx.imStep3Desc")}</p>
						</div>
						<div className="flex items-center gap-1.5">
							<span
								className={`rounded-full px-2 py-0.5 text-[10.5px] ${
									wechatOnline ? "bg-[#07C160]/20 text-[#07C160]" : "bg-white/6 text-text-faint"
								}`}
							>
								{t(wechatOnline ? "setupUx.wechatRunning" : "setupUx.wechatOffline")}
							</span>
							<span
								className={`rounded-full px-2 py-0.5 text-[10.5px] ${
									qqOnline ? "bg-[#12B7F5]/20 text-[#12B7F5]" : "bg-white/6 text-text-faint"
								}`}
							>
								{t(qqOnline ? "setupUx.qqRunning" : "setupUx.qqOffline")}
							</span>
						</div>
					</div>
				</div>
			)}
		</Card>
	);
}
