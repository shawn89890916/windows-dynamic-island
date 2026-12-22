import {
	BookOpenIcon,
	ExternalLinkIcon,
	EyeIcon,
	EyeOffIcon,
	HelpCircleIcon,
	InfoIcon,
	RefreshCwIcon,
	RotateCcwIcon,
	SlidersIcon,
	SparklesIcon,
	Trash2Icon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router";
import { Card, Row } from "../../components/ui/card";
import { Input, Select } from "../../components/ui/form";
import { useProvider } from "../../core/bridge";
import { useT } from "../../core/i18n";
import { hasPluginPlacement } from "../../core/plugins/appearancePlugin";
import { useCatalog } from "../../core/plugins/catalog";
import { installCompanionRuntime, prepareCompanionMarketInstall } from "../../core/plugins/coopanionInstall";
import {
	installPlugin,
	isPluginCredentialReference,
	pluginText,
	renderPluginIcon,
	togglePlugin,
	uninstallPlugin,
	updatePlugin,
	updatePluginSettings,
	useInstalledPlugins,
} from "../../core/plugins/registry";
import { diagnosePlugin, ExternalPluginConfigure } from "../../core/plugins/runtime";
import { getPluginSetupStatus } from "../../core/plugins/setupStatus";
import type { PluginSettingField } from "../../core/plugins/types";
import { pluginSettings, useSetting } from "../../core/settings";
import { ParentalControls } from "../../modules/games/ParentalControls";
import { GlassOrb } from "../../modules/island-intelligence/GlassOrb";
import { NOTIFICATIONS_PROVIDER, type NotificationsState } from "../../modules/notifications/types";
import { CoopanionSetup } from "../components/CoopanionSetup";
import { BackLink } from "../components/Heading";
import { PlacementSelect } from "../components/PlacementSelect";
import { PluginSetupAssistant } from "../components/PluginSetupAssistant";
import { PomodoroStatistics } from "../components/PomodoroStatistics";
import { useSettingsToast } from "../components/SettingsToast";
import { PluginBindings } from "../components/ShortcutRow";
import { Toggle } from "../components/Toggle";

import { WeatherLocation } from "../components/WeatherLocation";
export function PluginPage({
	pluginId: propPluginId,
	values = {},
}: {
	pluginId?: string;
	values?: Record<string, unknown>;
}) {
	const t = useT();
	const navigate = useNavigate();
	const notify = useSettingsToast();
	const restricted = useSetting(pluginSettings.restricted);
	const params = useParams<{ id: string }>();
	const targetId = propPluginId || params.id;

	const installed = useInstalledPlugins();
	const plugin = installed.find((p) => p.manifest.id === targetId);
	const notifState = useProvider<NotificationsState>(NOTIFICATIONS_PROVIDER);
	const { catalog, refresh } = useCatalog();
	useEffect(() => {
		void refresh();
	}, [refresh]);

	// Catalog fallback if not installed
	const catalogItem = catalog.find((m) => m.id === targetId);
	const manifest = plugin?.manifest || catalogItem;

	// Local states for settings and testing
	const [formValues, setFormValues] = useState<Record<string, unknown>>(() => ({
		...(plugin?.customSettings ?? {}),
	}));
	const [showPasswords, setShowPasswords] = useState<Record<string, boolean>>({});
	const [confirmUninstall, setConfirmUninstall] = useState(false);
	const [installing, setInstalling] = useState(false);
	const [updating, setUpdating] = useState(false);

	// Diagnostic testing states
	const [diagLoading, setDiagLoading] = useState(false);

	// Synchronize when plugin changes
	useEffect(() => {
		if (plugin?.customSettings) {
			setFormValues({ ...plugin.customSettings });
		}
	}, [plugin]);

	if (!manifest) {
		return <Navigate to="/community-plugins" replace />;
	}

	const settingsManifest = catalogItem || manifest;
	const intelligenceSettings = Boolean(plugin && manifest.id === "com.island.island-intelligence");
	const title = pluginText(t, settingsManifest.titleKey, settingsManifest.name);
	const desc = pluginText(t, settingsManifest.descKey, settingsManifest.description);
	const weather = manifest.id === "com.island.weather";
	const guide = settingsManifest.guide || catalogItem?.guide;
	const updateAvailable =
		!restricted &&
		Boolean(plugin?.source === "marketplace" && catalogItem?.sha256 && plugin.packageSha256 !== catalogItem.sha256);

	const handleBatchSettingChange = async (patch: Record<string, unknown>) => {
		setFormValues((current) => ({ ...current, ...patch }));
		if (plugin) {
			try {
				await updatePluginSettings(plugin.manifest.id, patch);
			} catch {
				notify({ message: t("pluginQuality.settingsFailed"), error: true });
			}
		}
	};

	const handleSettingChange = (key: string, value: unknown) => {
		void handleBatchSettingChange({ [key]: value }).then(() => {
			if (plugin && !intelligenceSettings) notify({ message: t("marketplace.ui.autoSaved") });
		});
	};

	const handleResetDefaults = async () => {
		if (!settingsManifest.settings) return;
		const defaults: Record<string, unknown> = {};
		for (const s of settingsManifest.settings) {
			defaults[s.key] = s.default;
		}
		if (weather) Object.assign(defaults, { weatherPlace: null, locationId: 0, locationMode: "manual", locatedAt: 0 });
		setFormValues(defaults);
		if (plugin) {
			try {
				await updatePluginSettings(plugin.manifest.id, defaults);
			} catch {
				notify({ message: t("pluginQuality.settingsFailed"), error: true });
				return;
			}
			notify({ message: t("marketplace.ui.autoSaved") });
		}
	};

	const updateCurrentPlugin = async () => {
		if (!catalogItem) return;
		setUpdating(true);
		try {
			await updatePlugin(catalogItem);
			notify({ message: t("marketplace.ui.pluginUpdated", { name: title }) });
		} catch {
			notify({ message: t("pluginQuality.updateFailed"), error: true });
		} finally {
			setUpdating(false);
		}
	};

	const runDiagnosticTest = async () => {
		setDiagLoading(true);

		try {
			if (!plugin?.packageSha256) throw Error(t("marketplace.ui.notInstalledTitle"));
			const result = await diagnosePlugin(plugin, formValues);
			notify({
				message: "details" in result && result.details ? `${result.message} ${result.details}` : result.message,
				error: result.status === "error",
			});
		} catch {
			notify({ message: t("pluginQuality.diagnosticsFailed"), error: true });
		} finally {
			setDiagLoading(false);
		}
	};

	const backTo = plugin ? "/community-plugins" : "/marketplace";
	const backLabel = t(plugin ? "pluginSettings.community" : "marketplace.title");

	const nativeCoopanion = manifest.id === "com.island.coopanion";
	const hostPluginControls = plugin && (
		<>
			<Row as="label" label={t("marketplace.ui.enablePlugin")}>
				<Toggle
					checked={plugin.enabled}
					label={t("marketplace.ui.enablePlugin")}
					disabled={restricted}
					onChange={(value) => togglePlugin(manifest.id, value)}
				/>
			</Row>

			{nativeCoopanion && !restricted && (
				<CoopanionSetup allowStart={plugin.enabled && formValues.allowSidecar === true} />
			)}

			{!nativeCoopanion && hasPluginPlacement(manifest) && (
				<Row label={t("layout.place")} disabled={restricted || !plugin.enabled}>
					<PlacementSelect moduleId={manifest.id} disabled={restricted || !plugin.enabled} />
				</Row>
			)}
		</>
	);

	return (
		<div className="flex flex-col gap-4 select-text">
			<BackLink to={backTo}>{backLabel}</BackLink>
			<div className={intelligenceSettings ? "flex items-center gap-3" : "flex items-start gap-4"}>
				{intelligenceSettings ? (
					<GlassOrb phase="idle" className="relative h-9 w-11 shrink-0" reduceMotion />
				) : (
					<div
						className="flex size-14 shrink-0 items-center justify-center rounded-2xl shadow-lg ring-1 ring-white/10"
						style={{
							backgroundColor: `${manifest.accentColor || "#6366F1"}20`,
							color: manifest.accentColor || "#6366F1",
						}}
					>
						{renderPluginIcon(manifest.icon, 28, manifest.accentColor)}
					</div>
				)}

				<div className="min-w-0 flex-1">
					<div className="flex flex-wrap items-center gap-2">
						<h1 className="text-xl font-bold tracking-tight text-text">{title}</h1>
						{!intelligenceSettings && (
							<span className="rounded-full bg-white/8 px-2 py-0.5 text-[11px] font-medium text-text-dim">
								v{plugin?.manifest.version ?? manifest.version}
							</span>
						)}
						{updateAvailable && (
							<button
								type="button"
								disabled={updating}
								onClick={() => void updateCurrentPlugin()}
								className="flex h-6 items-center gap-1 rounded-lg bg-accent/15 px-2.5 text-[11px] font-medium text-accent hover:bg-accent/25 disabled:opacity-50"
							>
								<RefreshCwIcon size={11} className={updating ? "animate-spin" : ""} />
								{t(updating ? "marketplace.ui.updatingPlugin" : "marketplace.ui.update")}
							</button>
						)}
						{!intelligenceSettings && (
							<span className="rounded-full bg-white/5 px-2 py-0.5 text-[11px] font-medium text-text-faint">
								{t(plugin?.source === "local" ? "marketplace.ui.sourceLocalPlugin" : "marketplace.ui.sourceOfficial")}
							</span>
						)}
					</div>

					{!intelligenceSettings && (
						<>
							<p className="mt-1 text-xs text-text-dim leading-relaxed">{desc}</p>

							<div className="mt-2.5 flex flex-wrap items-center gap-3 text-[11.5px] text-text-faint">
								<span>
									{t("marketplace.ui.developer")}{" "}
									{manifest.author.url ? (
										<a
											href={manifest.author.url}
											target="_blank"
											rel="noreferrer"
											className="inline-flex items-center gap-1 text-accent hover:underline font-medium"
										>
											<span>{manifest.author.name}</span>
											<ExternalLinkIcon size={10} />
										</a>
									) : (
										<strong className="text-text-dim font-medium">{manifest.author.name}</strong>
									)}
								</span>
								{manifest.tags && manifest.tags.length > 0 && (
									<div className="flex flex-wrap items-center gap-1">
										{manifest.tags.map((tag) => (
											<span key={tag} className="rounded bg-white/4 px-1.5 py-0.5 text-[10px] text-text-faint">
												#{tag}
											</span>
										))}
									</div>
								)}
							</div>
						</>
					)}
				</div>
			</div>

			{restricted && (
				<p role="status" className="text-sm text-text-dim">
					{t("pluginSettings.restrictedActive")}
				</p>
			)}
			{/* If not installed, provide prompt & install button */}
			{!plugin ? (
				<Card className="p-5">
					<div className="flex flex-col items-center justify-center gap-3 text-center py-6">
						<div className="rounded-full bg-white/6 p-3 text-text-faint">
							<BookOpenIcon size={28} />
						</div>
						<h3 className="text-sm font-semibold text-text">{t("marketplace.ui.notInstalledTitle")}</h3>
						<button
							type="button"
							disabled={restricted || installing}
							onClick={async () => {
								setInstalling(true);
								try {
									const companion = await prepareCompanionMarketInstall(manifest);

									await installPlugin(
										manifest,
										"marketplace",
										companion === "with-runtime" ? t("pluginSettings.companionMarketConfirm") : undefined,
									);
									if (companion === "with-runtime") {
										notify({ message: t("pluginSettings.companionDownloading") });
										try {
											await installCompanionRuntime();
											notify({ message: t("pluginSettings.companionInstalled") });
										} catch {
											notify({ message: t("pluginSettings.companionRetryFromMarket"), error: true });
										}
										return;
									}
									notify({ message: t("marketplace.ui.successInstalled", { name: title }) });
								} catch (error) {
									if (!(error instanceof Error) || error.message !== "pluginInstallCancelled")
										notify({ message: t("pluginQuality.installFailed"), error: true });
								} finally {
									setInstalling(false);
								}
							}}
							className="mt-2 flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white shadow-md hover:bg-accent-hover transition-colors"
						>
							<SparklesIcon size={14} />
							<span>{t(installing ? "marketplace.ui.installingPlugin" : "marketplace.ui.installNow")}</span>
						</button>
						<p className="max-w-lg text-[11px] leading-relaxed text-text-faint">{t("marketplace.ui.pluginTrust")}</p>
					</div>
				</Card>
			) : (
				<>
					{!intelligenceSettings && <Card>{hostPluginControls}</Card>}
					<PluginBindings pluginId={plugin.manifest.id} values={values} />

					{!restricted && weather && <WeatherLocation values={formValues} save={handleBatchSettingChange} />}
					{!restricted && !weather && !intelligenceSettings && !nativeCoopanion && (
						<PluginSetupAssistant
							plugin={plugin}
							formValues={formValues}
							diagLoading={diagLoading}
							hasDiagnostic={[
								"com.island.navopath",
								"com.island.vpn",
								"com.island.obsidian",
								"com.island.everything",
							].includes(manifest.id)}
							onApplyBatch={handleBatchSettingChange}
							onRunDiagnostic={runDiagnosticTest}
						/>
					)}

					{/* Card 2: Parameters & Settings Form */}
					{!restricted && targetId === "com.island.mini-games" && <ParentalControls values={values} />}
					{!restricted &&
						settingsManifest.configure === "custom" &&
						(intelligenceSettings ? (
							<ExternalPluginConfigure plugin={plugin} settings={formValues} onChange={handleSettingChange} />
						) : (
							<div className="flex flex-col gap-1.5">
								<h2 className="px-1 text-xs font-bold tracking-wider text-text-faint uppercase">
									{t("marketplace.ui.parameters")}
								</h2>
								<Card className="p-4">
									<ExternalPluginConfigure plugin={plugin} settings={formValues} onChange={handleSettingChange} />
								</Card>
							</div>
						))}

					{!restricted &&
						settingsManifest.configure !== "custom" &&
						settingsManifest.settings &&
						settingsManifest.settings.length > 0 &&
						(() => {
							const primaryFields = settingsManifest.settings.filter(
								(f) => !f.advanced && !(weather && f.key === "city") && (!nativeCoopanion || f.key === "allowSidecar"),
							);
							const advancedFields = nativeCoopanion ? [] : settingsManifest.settings.filter((f) => f.advanced);
							const renderField = (field: PluginSettingField) => (
								<SettingRow
									key={field.key}
									field={field}
									value={formValues[field.key] ?? field.default}
									showPassword={Boolean(showPasswords[field.key])}
									onTogglePassword={() => setShowPasswords((prev) => ({ ...prev, [field.key]: !prev[field.key] }))}
									onChange={(val) => handleSettingChange(field.key, val)}
								/>
							);
							return (
								<div className="flex flex-col gap-2">
									<div className="flex items-center justify-between px-1">
										<h2 className="text-xs font-bold tracking-wider text-text-faint uppercase">
											{t("marketplace.ui.parameters")}
										</h2>
										<button
											type="button"
											onClick={handleResetDefaults}
											className="flex items-center gap-1 text-[11px] text-text-faint hover:text-text transition-colors cursor-pointer"
										>
											<RotateCcwIcon size={11} />
											<span>{t("marketplace.ui.resetDefaults")}</span>
										</button>
									</div>

									{primaryFields.length > 0 && <Card>{primaryFields.map(renderField)}</Card>}
									{advancedFields.length > 0 && (
										<Card heading={t("settings.advanced")} collapsible defaultOpen={false}>
											{advancedFields.map(renderField)}
										</Card>
									)}
								</div>
							);
						})()}

					{targetId === "com.island.pomodoro" && <PomodoroStatistics snapshot={values["pomodoro.state"]} />}
					{/* Card 3: Collapsible Tutorial & Setup Guide */}
					{guide && !weather && (
						<Card
							heading={t("marketplace.ui.setupGuide")}
							collapsible
							defaultOpen={
								!intelligenceSettings &&
								getPluginSetupStatus({ ...plugin, customSettings: formValues }, notifState?.access).needsSetup
							}
						>
							<div className="py-3">
								{/* Summary */}
								<div className="rounded-xl border border-white/6 bg-white/2 p-3 text-xs text-text-dim leading-relaxed">
									<strong className="text-text font-semibold mr-1.5">{t("marketplace.ui.pluginMechanism")}</strong>
									{guide.summaryKey ? t(guide.summaryKey) : guide.summary}
								</div>

								{/* Prerequisites if any */}
								{guide.prerequisites && guide.prerequisites.length > 0 && (
									<div className="mt-3.5 flex flex-col gap-1.5">
										<span className="text-[11.5px] font-semibold text-text-faint flex items-center gap-1">
											<InfoIcon size={12} className="text-amber-400" />
											<span>{t("marketplace.ui.prerequisites")}</span>
										</span>
										<div className="flex flex-col gap-1 pl-1">
											{guide.prerequisites.map((req, index) => (
												<div key={req} className="flex items-start gap-2 text-xs text-text-dim">
													<span className="size-1.5 rounded-full bg-amber-400/80 mt-1.5 shrink-0" />
													<span>{guide.prerequisiteKeys?.[index] ? t(guide.prerequisiteKeys[index]) : req}</span>
												</div>
											))}
										</div>
									</div>
								)}

								{/* Step by Step Guide */}
								<div className="mt-4 flex flex-col gap-3">
									<span className="text-[11.5px] font-semibold text-text-faint">{t("marketplace.ui.steps")}</span>

									<div className="flex flex-col gap-2.5">
										{guide.steps.map((step, idx) => (
											<div
												key={step.titleKey ?? step.title}
												className="relative flex items-start gap-3 rounded-xl border border-white/5 bg-white/2.5 p-3"
											>
												<span className="flex size-5.5 shrink-0 items-center justify-center rounded-lg bg-accent/20 text-[11px] font-bold text-accent shadow-xs">
													{idx + 1}
												</span>
												<div className="min-w-0 flex-1">
													<div className="flex flex-wrap items-center justify-between gap-2">
														<h4 className="text-[13px] font-semibold text-text">
															{step.titleKey ? t(step.titleKey) : step.title}
														</h4>
														{step.link && (
															<a
																href={step.link.url}
																target="_blank"
																rel="noreferrer"
																className="inline-flex items-center gap-1 text-[11px] font-medium text-accent hover:underline"
															>
																<span>{step.link.labelKey ? t(step.link.labelKey) : step.link.label}</span>
																<ExternalLinkIcon size={10} />
															</a>
														)}
													</div>
													<p className="mt-1 text-xs text-text-dim leading-relaxed">
														{step.descKey ? t(step.descKey) : step.desc}
													</p>
													{step.tip && (
														<div className="mt-2 rounded-lg bg-white/4 px-2.5 py-1.5 text-[11.5px] text-amber-300/90 flex items-start gap-1.5">
															<span className="font-semibold text-amber-400 shrink-0">
																💡 {t("marketplace.ui.tip")}
															</span>
															<span>{step.tipKey ? t(step.tipKey) : step.tip}</span>
														</div>
													)}
												</div>
											</div>
										))}
									</div>
								</div>

								{/* Interactive Live Diagnostic Box */}
								<div className="mt-5 rounded-xl border border-white/8 bg-black/25 p-3.5">
									<div className="flex items-center justify-between gap-3">
										<div className="flex items-center gap-2">
											<SlidersIcon size={14} className="text-accent" />
											<h4 className="text-xs font-semibold text-text">{t("marketplace.ui.diagnostics")}</h4>
										</div>
										<button
											type="button"
											disabled={restricted || diagLoading}
											onClick={runDiagnosticTest}
											className="flex h-7 items-center gap-1.5 rounded-lg bg-white/10 px-3 text-xs font-medium text-text hover:bg-white/18 active:scale-95 disabled:opacity-50 transition-all cursor-pointer"
										>
											<RefreshCwIcon size={11} className={diagLoading ? "animate-spin" : ""} />
											<span>
												{t(diagLoading ? "marketplace.ui.testingConnection" : "marketplace.ui.testConnection")}
											</span>
										</button>
									</div>
								</div>

								{/* FAQ if present */}
								{guide.faq && guide.faq.length > 0 && (
									<div className="mt-4 flex flex-col gap-2">
										<span className="text-[11.5px] font-semibold text-text-faint flex items-center gap-1">
											<HelpCircleIcon size={12} />
											<span>{t("marketplace.ui.troubleshooting")}</span>
										</span>
										<div className="flex flex-col gap-2">
											{guide.faq.map((item) => (
												<div key={item.q} className="rounded-lg bg-white/2 p-2.5 text-xs text-text-dim">
													<p className="font-medium text-text">Q: {item.qKey ? t(item.qKey) : item.q}</p>
													<p className="mt-1 text-text-dim">A: {item.aKey ? t(item.aKey) : item.a}</p>
												</div>
											))}
										</div>
									</div>
								)}
							</div>
						</Card>
					)}

					{/* Card 4: Danger Zone & Uninstallation */}
					<div className="flex flex-col gap-1.5 mt-2">
						{!intelligenceSettings && (
							<h2 className="text-xs font-bold tracking-wider text-text-faint uppercase px-1">
								{t("marketplace.ui.management")}
							</h2>
						)}
						<Card
							heading={intelligenceSettings ? t("marketplace.modern.manage") : undefined}
							collapsible={intelligenceSettings}
							defaultOpen={!intelligenceSettings}
							className={intelligenceSettings ? "shadow-none" : undefined}
						>
							{intelligenceSettings && hostPluginControls}
							{intelligenceSettings && (
								<Row label={t("marketplace.modern.version")}>
									<span className="text-xs text-text-dim">v{plugin.manifest.version}</span>
								</Row>
							)}
							<Row label={t("marketplace.ui.packageId")}>
								<span className="font-mono text-xs text-text-dim select-all bg-white/4 px-2 py-1 rounded wrap-anywhere">
									{manifest.id}
								</span>
							</Row>

							<Row label={t("marketplace.ui.uninstallTitle")}>
								{confirmUninstall ? (
									<div className="flex items-center gap-2">
										<button
											type="button"
											onClick={() => setConfirmUninstall(false)}
											className="h-8 rounded-lg bg-white/6 px-3 text-xs text-text-faint hover:bg-white/10"
										>
											{t("marketplace.ui.cancel")}
										</button>
										<button
											type="button"
											onClick={() => {
												void uninstallPlugin(manifest.id)
													.then(() => navigate("/community-plugins"))
													.catch(() => notify({ message: t("pluginQuality.settingsFailed"), error: true }));
											}}
											className="flex h-8 items-center gap-1.5 rounded-lg bg-red-500/20 px-3 text-xs font-semibold text-red-400 hover:bg-red-500/30 transition-colors"
										>
											<Trash2Icon size={13} />
											<span>{t("marketplace.ui.confirmUninstall")}</span>
										</button>
									</div>
								) : (
									<button
										type="button"
										onClick={() => setConfirmUninstall(true)}
										className="flex h-8 items-center gap-1.5 rounded-lg border border-red-500/20 bg-red-500/8 px-3 text-xs font-medium text-red-400 hover:bg-red-500/16 transition-colors cursor-pointer"
									>
										<Trash2Icon size={13} />
										<span>{t("marketplace.ui.uninstall")}</span>
									</button>
								)}
							</Row>
						</Card>
					</div>
				</>
			)}
		</div>
	);
}

function SettingRow({
	field,
	value,
	showPassword,
	onTogglePassword,
	onChange,
}: {
	field: PluginSettingField;
	value: unknown;
	showPassword: boolean;
	onTogglePassword: () => void;
	onChange: (val: unknown) => void;
}) {
	const t = useT();
	const [secretDraft, setSecretDraft] = useState<string | null>(null);
	const desc = field.descriptionKey ? t(field.descriptionKey) : field.description;
	return (
		<Row label={field.labelKey ? t(field.labelKey) : field.label} desc={desc}>
			{field.type === "text" && (
				<Input
					value={String(value ?? "")}
					onChange={(e) => onChange(e.target.value)}
					placeholder={String(field.default ?? "")}
					className="w-44 max-w-full"
				/>
			)}

			{field.type === "number" && (
				<Input
					type="number"
					value={Number(value ?? 0)}
					onChange={(e) => onChange(Number(e.target.value))}
					className="w-24 text-right"
				/>
			)}

			{field.type === "password" && (
				<div className="relative flex items-center">
					<Input
						type={showPassword ? "text" : "password"}
						value={secretDraft ?? ""}
						onChange={(e) => setSecretDraft(e.target.value)}
						onBlur={() => {
							if (secretDraft !== null) {
								onChange(secretDraft);
								setSecretDraft(null);
							}
						}}
						onKeyDown={(event) => {
							if (event.key === "Enter" && !event.nativeEvent.isComposing) event.currentTarget.blur();
						}}
						placeholder={isPluginCredentialReference(value) ? "••••••••••••••••" : undefined}
						className="w-56 pr-8 font-mono"
					/>
					<button
						type="button"
						onClick={onTogglePassword}
						className="absolute right-2 text-text-faint hover:text-text cursor-pointer"
						title={t(showPassword ? "marketplace.ui.hideSecret" : "marketplace.ui.showSecret")}
					>
						{showPassword ? <EyeOffIcon size={14} /> : <EyeIcon size={14} />}
					</button>
				</div>
			)}

			{field.type === "boolean" && <Toggle checked={Boolean(value)} onChange={(checked) => onChange(checked)} />}

			{field.type === "select" && (
				<Select value={String(value ?? "")} onChange={(e) => onChange(e.target.value)}>
					{field.options?.map((opt) => (
						<option key={opt.value} value={opt.value}>
							{opt.labelKey ? t(opt.labelKey) : opt.label}
						</option>
					))}
				</Select>
			)}
		</Row>
	);
}
