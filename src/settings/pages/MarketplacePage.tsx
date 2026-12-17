import {
	CheckIcon,
	Code2Icon,
	DownloadIcon,
	ExternalLinkIcon,
	FolderArchiveIcon,
	PackageIcon,
	RefreshCwIcon,
	SlidersIcon,
	SparklesIcon,
	Trash2Icon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { Button, IconButton } from "../../components/ui/button";
import { Card, Row } from "../../components/ui/card";
import { command, isTauri, openExternal, useProvider } from "../../core/bridge";
import { logFileOperation, pickLocalFile } from "../../core/filePicker";
import { translator, useLocale, useT } from "../../core/i18n";
import { hasPluginPlacement } from "../../core/plugins/appearancePlugin";
import { MARKETPLACE_CATALOG, useCatalog } from "../../core/plugins/catalog";
import { installCompanionRuntime, prepareCompanionMarketInstall } from "../../core/plugins/coopanionInstall";
import {
	getInstalledPlugins,
	getPluginUpdates,
	installLocalPlugin,
	installPlugin,
	pluginText,
	renderPluginIcon,
	togglePlugin,
	uninstallPlugin,
	updatePlugin,
	useInstalledPlugins,
} from "../../core/plugins/registry";
import { getPluginSetupStatus, pluginSupportsGuidedSetup } from "../../core/plugins/setupStatus";
import type { PluginCategory, PluginManifest } from "../../core/plugins/types";
import {
	inOrder,
	layoutSettings,
	pluginSettings,
	readSetting,
	setSetting,
	useSetting,
	useSettings,
} from "../../core/settings";
import { NOTIFICATIONS_PROVIDER, type NotificationsState } from "../../modules/notifications/types";
import { BackLink, Title } from "../components/Heading";
import { PlacementSelect } from "../components/PlacementSelect";
import { PluginListRow, PluginOrderLink, PluginSearch } from "../components/PluginList";
import { useSettingsToast } from "../components/SettingsToast";
import { Toggle } from "../components/Toggle";

import { ModernMarketplace } from "./ModernMarketplace";

const CATEGORIES: {
	id: PluginCategory | "all";
	label:
		| "marketplace.ui.categoryAll"
		| "marketplace.ui.categoryProductivity"
		| "marketplace.ui.categoryTools"
		| "marketplace.ui.categoryMedia";
}[] = [
	{ id: "all", label: "marketplace.ui.categoryAll" },
	{ id: "productivity", label: "marketplace.ui.categoryProductivity" },
	{ id: "tools", label: "marketplace.ui.categoryTools" },
	{ id: "media", label: "marketplace.ui.categoryMedia" },
];
const MAX_PLUGIN_PACKAGE_BYTES = 8 * 1024 * 1024;

export function MarketplacePage({ manage = false }: { manage?: boolean }) {
	const locale = useLocale();
	const t = useMemo(() => translator(locale), [locale]);
	const navigate = useNavigate();
	const { detailId } = useParams();
	const [params] = useSearchParams();
	const notify = useSettingsToast();
	const [browseTab, setBrowseTab] = useState<"explore" | "sideload">("explore");
	const tab = manage ? "installed" : browseTab;
	const restricted = useSetting(pluginSettings.restricted);
	const values = useSettings();
	const [checking, setChecking] = useState(false);
	const [restarting, setRestarting] = useState(false);
	const [search, setSearch] = useState("");
	const [activeCategory, setActiveCategory] = useState<PluginCategory | "all">("all");

	// Direct sideload & install state
	const [importLoading, setImportLoading] = useState(false);
	const importResolver = useRef<((confirmed: boolean) => void) | undefined>(undefined);
	const [importConfirmation, setImportConfirmation] = useState<{
		manifest: PluginManifest;
		resolve: (confirmed: boolean) => void;
	}>();
	const [updatingAll, setUpdatingAll] = useState(false);
	useEffect(
		() => () => {
			importResolver.current?.(false);
			importResolver.current = undefined;
		},
		[],
	);

	const installed = useInstalledPlugins();
	const notifState = useProvider<NotificationsState>(NOTIFICATIONS_PROVIDER);
	const { catalog, loading: catalogLoading, refresh } = useCatalog();
	const updatesAvailable = getPluginUpdates(installed, catalog);
	useEffect(() => {
		if (manage) return;
		let active = true;
		void refresh().then((result) => {
			if (active && result === "error") notify({ message: t("pluginQuality.catalogFailed"), error: true });
		});
		return () => {
			active = false;
		};
	}, [manage, notify, refresh, t]);

	async function checkUpdates() {
		setChecking(true);
		const result = await refresh();
		const count = getPluginUpdates(getInstalledPlugins(), MARKETPLACE_CATALOG).length;
		const message =
			result === "error"
				? t("pluginQuality.catalogFailed")
				: result === "fallback"
					? t("pluginSettings.fallbackChecked")
					: count > 0
						? t("pluginSettings.updateCount", { count })
						: t("pluginSettings.checked");
		notify({ message, error: result === "error" });
		setChecking(false);
	}

	async function restartWithMode() {
		setRestarting(true);
		try {
			if (isTauri) {
				await command("restart_with_plugin_mode", { restricted: !restricted });
			} else {
				setSetting(pluginSettings.restricted, !restricted);
				window.location.reload();
			}
		} catch {
			setRestarting(false);
			notify({ message: t("pluginSettings.restartFailed"), error: true });
		}
	}

	const installedQuery = search.trim().toLocaleLowerCase();
	const filteredInstalled = inOrder(
		installed,
		({ manifest }) => manifest.id,
		readSetting(values, layoutSettings.order),
	).filter(({ manifest }) =>
		[
			pluginText(t, manifest.titleKey, manifest.name),
			pluginText(t, manifest.descKey, manifest.description),
			manifest.author.name,
		].some((text) => text.toLocaleLowerCase().includes(installedQuery)),
	);

	const installFromCatalog = async (manifest: PluginManifest) => {
		setImportLoading(true);
		try {
			const companion = await prepareCompanionMarketInstall(manifest);

			await installPlugin(
				manifest,
				"marketplace",
				companion === "with-runtime" ? t("pluginSettings.companionMarketConfirm") : undefined,
			);
			if (companion === "with-runtime") {
				try {
					notify({ message: t("pluginSettings.companionDownloading") });
					await installCompanionRuntime();
					notify({
						message: t("pluginSettings.companionInstalled"),
						action: { label: t("setupUx.configureNow"), run: () => navigate(`/plugins/${manifest.id}`) },
					});
				} catch {
					notify({
						message: t("pluginSettings.companionRetryFromMarket"),
						error: true,
						action: { label: t("pluginSettings.companionInstall"), run: () => navigate(`/plugins/${manifest.id}`) },
					});
				}
				return;
			}
			notify({
				message: t("marketplace.ui.successInstalled", { name: pluginText(t, manifest.titleKey, manifest.name) }),
				action: pluginSupportsGuidedSetup(manifest.id)
					? { label: t("setupUx.configureNow"), run: () => navigate(`/plugins/${manifest.id}`) }
					: undefined,
			});
		} catch (err) {
			if (!(err instanceof Error) || err.message !== "pluginInstallCancelled")
				notify({ message: t("pluginQuality.installFailed"), error: true });
		} finally {
			setImportLoading(false);
		}
	};

	const updateFromCatalog = async (manifest: PluginManifest) => {
		setImportLoading(true);
		try {
			await updatePlugin(manifest);
			notify({ message: t("marketplace.ui.pluginUpdated", { name: pluginText(t, manifest.titleKey, manifest.name) }) });
		} catch {
			notify({ message: t("pluginQuality.updateFailed"), error: true });
		} finally {
			setImportLoading(false);
		}
	};

	const updateAll = async (retry?: PluginManifest[]) => {
		if (restricted || updatingAll || importLoading) return;
		const pending = getPluginUpdates(getInstalledPlugins(), catalog)
			.map(({ manifest }) => manifest)
			.filter((manifest) => !retry || retry.some((item) => item.id === manifest.id));
		if (!pending.length) return;
		setUpdatingAll(true);
		let updated = 0;
		const failed: PluginManifest[] = [];
		try {
			for (const manifest of pending) {
				try {
					await updatePlugin(manifest);
					updated++;
				} catch {
					failed.push(manifest);
				}
			}
		} finally {
			notify({
				message: failed.length
					? t("marketplace.ui.updatesComplete", { updated, failed: failed.length })
					: t("pluginSettings.updatedCount", { count: updated }),
				error: failed.length > 0,
				action: failed.length
					? { label: t("pluginQuality.retryFailed"), run: () => void updateAll(failed) }
					: undefined,
			});
			setUpdatingAll(false);
		}
	};

	const readFileAsText = (file: File) =>
		new Promise<string>((resolve, reject) => {
			const reader = new FileReader();
			reader.onload = () =>
				typeof reader.result === "string" ? resolve(reader.result) : reject(Error("无法读取插件文件"));
			reader.onerror = () => reject(reader.error ?? Error("无法读取插件文件"));
			reader.onabort = () => reject(Error("插件文件读取已取消"));
			reader.readAsText(file);
		});

	const confirmLocalImport = (manifest: PluginManifest) =>
		new Promise<boolean>((resolve) => {
			importResolver.current = resolve;
			setImportConfirmation({ manifest, resolve });
		});
	const finishImportConfirmation = (confirmed: boolean) => {
		const pending = importConfirmation;
		importResolver.current = undefined;
		setImportConfirmation(undefined);
		pending?.resolve(confirmed);
	};
	const handleFileImport = async () => {
		if (restricted || importLoading) return;
		setImportLoading(true);
		let file: File | undefined;
		try {
			file = await pickLocalFile("plugin", ".island-plugin.json,application/json", MAX_PLUGIN_PACKAGE_BYTES);
			if (!file) {
				logFileOperation("plugin-import", "cancelled");
				return;
			}
			logFileOperation("plugin-import", "started");
			if (file.size > MAX_PLUGIN_PACKAGE_BYTES) throw Error(t("marketplace.ui.importTooLarge"));
			const content = await readFileAsText(file);
			const plugin = await installLocalPlugin(content, confirmLocalImport);
			logFileOperation("plugin-import", "completed");
			notify({
				message: t("marketplace.ui.successImported", {
					name: pluginText(t, plugin.manifest.titleKey, plugin.manifest.name),
				}),
			});
		} catch (err) {
			if (err instanceof Error && err.message === "pluginInstallCancelled") {
				logFileOperation("plugin-import", "cancelled");
			} else {
				if (file) logFileOperation("plugin-import", "failed");
				notify({
					message: t("marketplace.ui.importFailed", { error: err instanceof Error ? err.message : String(err) }),
					error: true,
				});
			}
		} finally {
			setImportLoading(false);
		}
	};

	// Filter explore catalog
	const filteredCatalog = catalog.filter((plugin) => {
		const matchCategory = activeCategory === "all" || plugin.category === activeCategory;
		const query = search.trim().toLowerCase();
		const matchSearch =
			!query ||
			pluginText(t, plugin.titleKey, plugin.name).toLowerCase().includes(query) ||
			pluginText(t, plugin.descKey, plugin.description).toLowerCase().includes(query) ||
			plugin.tags?.some((t) => t.toLowerCase().includes(query)) ||
			plugin.author.name.toLowerCase().includes(query);
		return matchCategory && matchSearch;
	});

	if (!manage && params.get("layout") !== "classic" && (browseTab === "explore" || detailId)) {
		return (
			<ModernMarketplace
				key={detailId ?? "catalog"}
				catalog={catalog}
				installed={installed}
				updates={updatesAvailable.map(({ manifest }) => manifest)}
				detailId={detailId}
				disabled={restricted || importLoading}
				checking={checking || catalogLoading}
				busy={importLoading}
				onRefresh={checkUpdates}
				onImport={() => setBrowseTab("sideload")}
				onInstall={installFromCatalog}
				onUpdate={updateFromCatalog}
			/>
		);
	}
	return (
		<div className="flex flex-col gap-5">
			{manage ? (
				<>
					<Title>{t("pluginSettings.community")}</Title>
					<Card>
						<Row
							className="flex-wrap gap-x-3 gap-y-2"
							label={restricted ? t("pluginSettings.restrictedActive") : t("pluginSettings.restricted")}
						>
							<Button
								className="ml-auto"
								disabled={restarting || updatingAll || importLoading}
								onClick={() => void restartWithMode()}
							>
								{t(
									restarting
										? "pluginSettings.restarting"
										: restricted
											? "pluginSettings.exitRestricted"
											: "pluginSettings.enterRestricted",
								)}
							</Button>
						</Row>
						<Row className="flex-wrap gap-x-3 gap-y-2" label={t("marketplace.title")}>
							<Button className="ml-auto" onClick={() => navigate("/marketplace")}>
								{t("pluginSettings.browse")}
							</Button>
						</Row>
						<Row className="flex-wrap gap-x-3 gap-y-2" label={t("pluginSettings.updates")}>
							<div className="ml-auto flex flex-wrap justify-end gap-2">
								{installed.some((plugin) => plugin.source === "marketplace") && !restricted && (
									<Button
										className="min-w-36 justify-center"
										disabled={updatingAll || importLoading || updatesAvailable.length === 0}
										onClick={() => void updateAll()}
									>
										{t(updatingAll ? "marketplace.ui.updatingAll" : "marketplace.ui.updateAll", {
											count: updatesAvailable.length,
										})}
									</Button>
								)}
								<Button className="min-w-40 justify-center" disabled={checking} onClick={() => void checkUpdates()}>
									<RefreshCwIcon size={13} className={checking ? "animate-spin" : undefined} />
									{t(checking ? "pluginSettings.checking" : "pluginSettings.checkUpdates")}
								</Button>
							</div>
						</Row>
						<Row
							as="label"
							label={t("pluginSettings.automaticChecks")}
							desc={
								values["plugins.hostUpgradeDeferred"] === true && readSetting(values, pluginSettings.automaticChecks)
									? t("pluginSettings.automaticDesc")
									: undefined
							}
						>
							<Toggle
								label={t("pluginSettings.automaticChecks")}
								checked={readSetting(values, pluginSettings.automaticChecks)}
								onChange={(value) => setSetting(pluginSettings.automaticChecks, value)}
							/>
						</Row>
					</Card>
					<div className="flex flex-wrap items-center justify-between gap-2">
						<h2 className="text-lg font-semibold">{t("pluginSettings.installed", { count: installed.length })}</h2>
						<div className="ml-auto flex flex-wrap gap-2">
							<PluginOrderLink community />
						</div>
					</div>
					<PluginSearch label={t("pluginSettings.searchInstalled")} value={search} onChange={setSearch} />
				</>
			) : (
				<>
					<BackLink to="/community-plugins">{t("pluginSettings.community")}</BackLink>
					<div>
						<Title>{t("marketplace.title")}</Title>
						{params.get("layout") === "classic" && (
							<BackLink to="/marketplace">{t("marketplace.modern.modernView")}</BackLink>
						)}
						<div className="mt-2 flex items-start justify-between gap-3 rounded-lg border border-amber-400/15 bg-amber-400/5 px-3 py-2 text-[11px] leading-relaxed text-text-faint">
							<p>{t("marketplace.ui.safety")}</p>
							<div className="flex shrink-0 items-center gap-3">
								<button
									type="button"
									onClick={() =>
										void openExternal(
											"https://github.com/shawn89890916/windows-dynamic-island/issues/new?template=plugin-submission.yml",
										)
									}
									className="flex items-center gap-1 text-accent hover:underline"
								>
									<ExternalLinkIcon size={12} />
									{t("marketplace.ui.submitPlugin")}
								</button>
								<button
									type="button"
									onClick={() => void checkUpdates()}
									disabled={catalogLoading}
									className="flex items-center gap-1 text-accent disabled:opacity-50"
								>
									<RefreshCwIcon size={12} className={catalogLoading ? "animate-spin" : ""} />
									{t("marketplace.ui.refresh")}
								</button>
							</div>
						</div>
					</div>

					{/* Sub Tabs */}
					<div className="flex flex-wrap items-center gap-1 rounded-xl border border-white/6 bg-white/3 p-1">
						<TabButton active={tab === "explore"} onClick={() => setBrowseTab("explore")}>
							<PackageIcon size={14} />
							<span>{t("marketplace.ui.explore")}</span>
						</TabButton>
						<TabButton active={tab === "sideload"} onClick={() => setBrowseTab("sideload")}>
							<Code2Icon size={14} />
							<span>{t("marketplace.ui.importTab")}</span>
						</TabButton>
					</div>
					{restricted && (
						<p role="status" className="text-xs text-text-dim">
							{t("pluginSettings.restrictedActive")}
						</p>
					)}
				</>
			)}

			{/* Tab 1: Explore */}
			{tab === "explore" && (
				<div className="flex flex-col gap-4">
					{/* Search & Categories */}
					<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
						<PluginSearch label={t("marketplace.ui.search")} value={search} onChange={setSearch} />
						<div className="flex flex-wrap items-center gap-1.5">
							{CATEGORIES.map((cat) => (
								<button
									key={cat.id}
									type="button"
									onClick={() => setActiveCategory(cat.id)}
									className={`rounded-lg px-2.5 py-1 text-xs transition-colors ${
										activeCategory === cat.id
											? "bg-white/15 text-white"
											: "bg-white/4 text-text-faint hover:bg-white/8 hover:text-text"
									}`}
								>
									{t(cat.label)}
								</button>
							))}
						</div>
					</div>

					{/* Plugin Grid */}
					<div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
						{filteredCatalog.map((plugin) => {
							const isInstalled = installed.some((p) => p.manifest.id === plugin.id);
							return (
								<PluginCard
									key={plugin.id}
									plugin={plugin}
									isInstalled={isInstalled}
									disabled={restricted || importLoading}
									onInstall={() => void installFromCatalog(plugin)}
									onConfigure={() => navigate(`/plugins/${plugin.id}`)}
								/>
							);
						})}
					</div>

					{filteredCatalog.length === 0 && (
						<div className="flex flex-col items-center justify-center py-12 text-center text-text-faint">
							<PackageIcon size={32} className="mb-2 opacity-30" />
							<p className="text-sm">{t("marketplace.ui.noResults")}</p>
						</div>
					)}
				</div>
			)}

			{/* Tab 2: Installed */}
			{tab === "installed" && (
				<div className="flex flex-col gap-3">
					{filteredInstalled.length > 0 ? (
						<Card>
							<ul className="divide-y divide-hairline">
								{filteredInstalled.map((item) => {
									const manifest = item.manifest;
									const title = pluginText(t, manifest.titleKey, manifest.name);
									const open = () => navigate(`/plugins/${manifest.id}`);
									const available = catalog.find((entry) => entry.id === manifest.id);
									const update = updatesAvailable.find(({ plugin }) => plugin.manifest.id === manifest.id)?.manifest;
									const download = !item.packageSha256 && available;
									const settingsLabel = t("pluginSettings.configure", { name: title });
									const setup = item.enabled ? getPluginSetupStatus(item, notifState?.access) : null;
									return (
										<PluginListRow
											key={manifest.id}
											icon={renderPluginIcon(manifest.icon, 18, manifest.accentColor)}
											label={
												<span className="flex flex-wrap items-baseline gap-x-2">
													<button type="button" className="text-left hover:underline" onClick={open}>
														{title}
													</button>
													<span className="text-[11.5px] font-medium text-text-faint">
														v{manifest.version} · {manifest.author.name}
													</span>
													{setup?.needsSetup && (
														<button
															type="button"
															onClick={open}
															className="rounded-full bg-amber-500/18 px-2 py-0.5 text-[10.5px] font-semibold text-amber-300 hover:bg-amber-500/28 cursor-pointer"
														>
															{t("setupUx.statusNeedsSetup")}
														</button>
													)}
												</span>
											}
										>
											<IconButton
												className={download || update ? "text-accent" : "invisible"}
												disabled={restricted || updatingAll || importLoading || !(download || update)}
												title={t(download ? "marketplace.ui.downloadInstalled" : "marketplace.ui.update")}
												aria-label={t(download ? "marketplace.ui.downloadInstalled" : "marketplace.ui.update")}
												onClick={() =>
													void (download ? installFromCatalog(download) : update && updateFromCatalog(update))
												}
											>
												<DownloadIcon size={14} />
											</IconButton>
											<IconButton onClick={open} aria-label={settingsLabel} title={settingsLabel}>
												<SlidersIcon size={14} />
											</IconButton>
											{hasPluginPlacement(manifest) && (
												<PlacementSelect moduleId={manifest.id} compact disabled={!item.enabled || restricted} />
											)}
											<Toggle
												label={title}
												checked={item.enabled}
												disabled={restricted || updatingAll}
												onChange={(value) => togglePlugin(manifest.id, value)}
											/>
											<IconButton
												tone="danger"
												disabled={updatingAll || importLoading}
												aria-label={t("pluginSettings.remove", { name: title })}
												title={t("marketplace.ui.uninstall")}
												onClick={() => {
													if (!window.confirm(t("pluginSettings.confirmRemove", { name: title }))) return;
													void uninstallPlugin(manifest.id).catch(() =>
														notify({ message: t("pluginQuality.settingsFailed"), error: true }),
													);
												}}
											>
												<Trash2Icon size={14} />
											</IconButton>
										</PluginListRow>
									);
								})}
							</ul>
						</Card>
					) : (
						<p role="status" className="py-8 text-center text-sm text-text-dim">
							{t(installed.length ? "marketplace.ui.noResults" : "marketplace.ui.noInstalled")}
						</p>
					)}
				</div>
			)}

			{/* Tab 3: Sideload & Dev */}
			{tab === "sideload" && (
				<div className="flex flex-col gap-4">
					{/* Import an actual executable package, not a metadata manifest. */}
					<Card className="p-4">
						<div className="flex items-start gap-3">
							<div className="rounded-lg bg-sky-500/10 p-2 text-sky-400">
								<FolderArchiveIcon size={20} />
							</div>
							<div className="flex-1">
								<h4 className="text-sm font-semibold text-text">{t("marketplace.ui.importTitle")}</h4>

								<div className="mt-3 flex items-center gap-2">
									<Button disabled={restricted || importLoading} onClick={() => void handleFileImport()}>
										<DownloadIcon size={13} />
										<span>{t(importLoading ? "marketplace.ui.importing" : "marketplace.ui.chooseFile")}</span>
									</Button>
								</div>
								{importConfirmation && (
									<fieldset aria-labelledby="plugin-import-confirm-title" className="mt-3 rounded-xl bg-white/5 p-3">
										<legend id="plugin-import-confirm-title" className="text-xs text-text">
											{t("pluginQuality.importConfirm", {
												name: pluginText(t, importConfirmation.manifest.titleKey, importConfirmation.manifest.name),
											})}
										</legend>
										<div className="mt-3 flex justify-end gap-2">
											<Button onClick={() => finishImportConfirmation(false)}>
												{t("marketplace.ui.cancelImport")}
											</Button>
											<Button onClick={() => finishImportConfirmation(true)}>
												{t("marketplace.ui.confirmImport")}
											</Button>
										</div>
									</fieldset>
								)}
							</div>
						</div>
					</Card>

					{/* Developer reference */}
					<Card className="p-4">
						<div className="flex items-start gap-3">
							<div className="rounded-lg bg-indigo-500/10 p-2 text-indigo-400">
								<SparklesIcon size={20} />
							</div>
							<div className="flex-1">
								<h4 className="text-sm font-semibold text-text">{t("marketplace.ui.guideTitle")}</h4>
								<p className="mt-1 text-xs text-text-faint">{t("marketplace.ui.guideDesc")}</p>
								<div className="mt-2.5 flex flex-col gap-2 text-xs text-text-muted">
									<div className="flex items-start gap-2">
										<span className="flex size-4.5 shrink-0 items-center justify-center rounded-full bg-white/8 text-[10px] font-bold text-text-dim">
											1
										</span>
										<span>
											<strong>{t("marketplace.ui.guideStepTitleOne")}</strong> {t("marketplace.ui.guideStepOne")}
										</span>
									</div>
									<div className="flex items-start gap-2">
										<span className="flex size-4.5 shrink-0 items-center justify-center rounded-full bg-white/8 text-[10px] font-bold text-text-dim">
											2
										</span>
										<span>
											<strong>{t("marketplace.ui.guideStepTitleTwo")}</strong> {t("marketplace.ui.guideStepTwo")}
										</span>
									</div>
								</div>

								<div className="mt-3 rounded-lg border border-white/6 bg-black/30 p-3 font-mono text-[11px] text-white/70">
									<p className="text-amber-300">{t("marketplace.ui.packageComment")}</p>
									<p>&#123;</p>
									<p className="pl-4">&quot;formatVersion&quot;: 1,</p>
									<p className="pl-4">&quot;manifest&quot;: &#123;</p>
									<p className="pl-8">&quot;id&quot;: &quot;com.example.my-widget&quot;,</p>
									<p className="pl-8">
										&quot;name&quot;: &quot;My Widget&quot;, &quot;version&quot;: &quot;1.0.0&quot;,
									</p>
									<p className="pl-8">&quot;sdkVersion&quot;: 1, &quot;category&quot;: &quot;tools&quot;</p>
									<p className="pl-4">&#125;,</p>
									<p className="pl-4">&quot;code&quot;: &quot;... compiled plugin ...&quot;,</p>
									<p className="pl-4">&quot;css&quot;: &quot;... plugin styles ...&quot;</p>
									<p>&#125;</p>
								</div>
								<div className="mt-3">
									<a
										href="https://github.com/shawn89890916/windows-dynamic-island/blob/main/plugins/DEVELOPING.md"
										target="_blank"
										rel="noreferrer"
										onClick={(event) => {
											event.preventDefault();
											void openExternal(
												"https://github.com/shawn89890916/windows-dynamic-island/blob/main/plugins/DEVELOPING.md",
											);
										}}
										className="inline-flex items-center gap-1 text-xs text-accent hover:underline"
									>
										<span>{t("marketplace.ui.docs")}</span>
										<ExternalLinkIcon size={11} />
									</a>
								</div>
							</div>
						</div>
					</Card>
				</div>
			)}
		</div>
	);
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
	return (
		<button
			type="button"
			onClick={onClick}
			className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium transition-all ${
				active ? "bg-white/12 text-white shadow-sm" : "text-text-faint hover:text-text"
			}`}
		>
			{children}
		</button>
	);
}

function PluginCard({
	plugin,
	isInstalled,
	disabled,
	onInstall,
	onConfigure,
}: {
	plugin: PluginManifest;
	isInstalled: boolean;
	disabled?: boolean;
	onInstall: () => void;
	onConfigure?: () => void;
}) {
	const t = useT();
	const title = pluginText(t, plugin.titleKey, plugin.name);
	const desc = pluginText(t, plugin.descKey, plugin.description);
	return (
		<Card
			collapsible={false}
			className="flex min-w-0 flex-col justify-between overflow-hidden p-3.5 transition-all hover:border-white/12"
		>
			<div className="min-w-0">
				<div className="flex min-w-0 items-start justify-between gap-2">
					<div
						className={`flex min-w-0 flex-1 items-center gap-2.5 ${isInstalled ? "cursor-pointer group/card" : ""}`}
						onClick={isInstalled ? onConfigure : undefined}
					>
						<div
							className="flex h-9 w-9 flex-none items-center justify-center rounded-xl bg-white/6"
							style={{ color: plugin.accentColor }}
						>
							{renderPluginIcon(plugin.icon, 18)}
						</div>
						<div className="min-w-0">
							<h4
								className={`truncate text-[13px] font-semibold text-text ${
									isInstalled ? "group-hover/card:text-accent transition-colors" : ""
								}`}
							>
								{title}
							</h4>
							<span className="block truncate text-[11px] text-text-faint">
								{t("marketplace.widgets.generic.author", { author: plugin.author.name })}
							</span>
						</div>
					</div>
					<span className="flex-none rounded bg-white/6 px-1.5 py-0.2 text-[10px] text-text-faint">
						v{plugin.version}
					</span>
				</div>

				<p className="mt-2.5 break-words text-xs leading-relaxed text-text-muted [overflow-wrap:anywhere]">{desc}</p>

				{plugin.tags && (
					<div className="mt-3 flex flex-wrap gap-1">
						{plugin.tags.map((tag) => (
							<span key={tag} className="rounded bg-white/4 px-1.5 py-0.5 text-[10px] text-text-faint">
								#{tag}
							</span>
						))}
					</div>
				)}
			</div>

			<div className="mt-4 flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-white/6 pt-3">
				<span className="min-w-0 text-[10px] text-text-faint">{t("marketplace.ui.freeOpenSource")}</span>
				{isInstalled ? (
					<div className="flex items-center gap-2">
						<span className="flex items-center gap-1 text-xs font-medium text-emerald-400">
							<CheckIcon size={13} />
							{t("marketplace.ui.installedBadge")}
						</span>
						{onConfigure && (
							<button
								type="button"
								onClick={onConfigure}
								className="flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-xs font-medium text-text transition-colors hover:bg-white/20 active:scale-95 cursor-pointer"
							>
								<SlidersIcon size={12} />
								<span>{t("marketplace.ui.configure")}</span>
							</button>
						)}
					</div>
				) : (
					<button
						type="button"
						onClick={onInstall}
						disabled={disabled}
						className="flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1 text-xs font-medium text-text transition-colors hover:bg-white/20 active:scale-95 cursor-pointer"
					>
						<DownloadIcon size={12} />
						{t("marketplace.ui.install")}
					</button>
				)}
			</div>
		</Card>
	);
}
