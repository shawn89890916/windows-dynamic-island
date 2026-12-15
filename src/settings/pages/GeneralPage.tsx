import { useEffect, useState } from "react";
import { Link } from "react-router";
import { button } from "../../components/ui/button";
import { Card, Row } from "../../components/ui/card";
import { NumberField, Select } from "../../components/ui/form";
import { command, isTauri, useProvider } from "../../core/bridge";
import { type LanguagePref, languageSetting, locales, systemLocale, useT } from "../../core/i18n";
import { macAppearanceEnabled } from "../../core/plugins/appearancePlugin";
import { pluginText, renderPluginIcon, useAvailableCommunityPlugins } from "../../core/plugins/registry";
import { getPluginSetupStatus } from "../../core/plugins/setupStatus";
import {
	appearanceSettings,
	avoidanceSettings,
	displayIslandSizePercent,
	floatingPosition,
	generalSettings,
	islandSizeSettings,
	monitorSettings,
	type NumberSettingDef,
	positionSettings,
	readHorizontalOffset,
	readIslandSize,
	readNumberSetting,
	readSetting,
	saveSetting,
	setSetting,
	storeIslandSizePercent,
	taskCountSetting,
	topMarginSetting,
	usesFixedRestingHeight,
	windowsExpandedScaleSetting,
} from "../../core/settings";
import { AVOIDANCE_SHORTCUTS } from "../../core/shortcuts";
import { NOTIFICATIONS_PROVIDER, type NotificationsState } from "../../modules/notifications/types";
import { Title } from "../components/Heading";
import { useSettingsToast } from "../components/SettingsToast";
import { ShortcutRow } from "../components/ShortcutRow";
import { Toggle, ToggleRow } from "../components/Toggle";

const sizeStyles = ["windows", "dynamic"] as const;
const sizeModes = ["idle", "collapsed", "expanded"] as const;

export function GeneralPage({ values }: { values: Record<string, unknown> }) {
	const t = useT();
	const plugins = useAvailableCommunityPlugins();
	const notifState = useProvider<NotificationsState>(NOTIFICATIONS_PROVIDER);
	const pendingSetup = plugins
		.filter((plugin) => plugin.enabled)
		.map((plugin) => ({ plugin, status: getPluginSetupStatus(plugin, notifState?.access) }))
		.filter((entry) => entry.status.needsSetup);
	const style = macAppearanceEnabled(plugins) ? "windows" : readSetting(values, appearanceSettings.style);
	const topMargin = topMarginSetting(style);
	const floating = style === "windows" && !macAppearanceEnabled(plugins);
	const horizontal = floating ? floatingPosition(values) : readHorizontalOffset(values);
	return (
		<>
			<Title>{t("settings.general")}</Title>
			{pendingSetup.length > 0 && (
				<Card heading={t("setupUx.pendingBannerTitle", { n: pendingSetup.length })} collapsible>
					{pendingSetup.map(({ plugin, status }) => (
						<Row
							key={plugin.manifest.id}
							label={
								<span className="flex items-center gap-2">
									{renderPluginIcon(plugin.manifest.icon, 15, plugin.manifest.accentColor)}
									<span>{pluginText(t, plugin.manifest.titleKey, plugin.manifest.name)}</span>
								</span>
							}
							desc={status.reasonKey ? t(status.reasonKey) : undefined}
						>
							<Link className={button()} to={`/plugins/${plugin.manifest.id}`}>
								{t("setupUx.configureNow")}
							</Link>
						</Row>
					))}
				</Card>
			)}
			<Card heading={t("settings.general")} collapsible>
				<LanguageRow value={readSetting(values, languageSetting)} />
				<AutostartRow />
				<Row as="label" label={t(taskCountSetting.label)}>
					<Select
						value={readNumberSetting(values, taskCountSetting)}
						onChange={(event) => setSetting(taskCountSetting, Number(event.target.value))}
					>
						{Array.from({ length: taskCountSetting.max - taskCountSetting.min + 1 }, (_, index) => {
							const count = taskCountSetting.min + index;
							return (
								<option key={count} value={count}>
									{count}
								</option>
							);
						})}
					</Select>
				</Row>
				<ToggleRow
					def={generalSettings.hideInFullscreen}
					value={readSetting(values, generalSettings.hideInFullscreen)}
				/>
			</Card>
			<Card heading={t("settings.swipeToHide.interaction")} collapsible>
				{[
					generalSettings.expandOnHover,
					generalSettings.switchPanelsOnHover,
					generalSettings.swipeToHide,
					generalSettings.soundEffects,
				].map((def) => (
					<ToggleRow key={def.key} def={def} value={readSetting(values, def)} />
				))}
			</Card>
			<Card heading={t("settings.avoidance.title")} collapsible defaultOpen={false}>
				<ToggleRow def={avoidanceSettings.enabled} value={readSetting(values, avoidanceSettings.enabled)} />
				<AvoidanceGuide notch={style === "windows"} />
				<NumberSettingRow
					def={avoidanceSettings.restoreDelay}
					value={readNumberSetting(values, avoidanceSettings.restoreDelay)}
					unit="ms"
				/>
				{AVOIDANCE_SHORTCUTS.map((id) => (
					<ShortcutRow key={id} id={id} values={values} />
				))}
			</Card>
			<Card heading={t("settings.monitor.label")} collapsible>
				<MonitorRow value={readSetting(values, monitorSettings.monitor)} />
				<ToggleRow def={monitorSettings.avoidMaximized} value={readSetting(values, monitorSettings.avoidMaximized)} />
			</Card>
			<Card heading={t(positionSettings.horizontalOffset.label)} collapsible>
				<NumberSettingRow
					def={positionSettings.horizontalOffset}
					value={typeof horizontal === "number" ? horizontal : 0}
					unit="px"
					onCommit={(value) =>
						setSetting(floating ? positionSettings.floating.key : positionSettings.horizontalOffset.key, value)
					}
				/>
				<ToggleRow def={positionSettings.returnToCenter} value={readSetting(values, positionSettings.returnToCenter)} />
				<NumberSettingRow
					def={positionSettings.returnDelay}
					value={readNumberSetting(values, positionSettings.returnDelay)}
					unit="s"
					disabled={!readSetting(values, positionSettings.returnToCenter)}
				/>
			</Card>
			<Card heading={t("settings.advanced")} collapsible defaultOpen={false}>
				<Row as="label" label={t(generalSettings.backgroundScanSpeed.label)} desc={t("settings.scanSpeed.desc")}>
					<Select
						value={readSetting(values, generalSettings.backgroundScanSpeed)}
						onChange={(event) =>
							setSetting(
								generalSettings.backgroundScanSpeed,
								event.target.value as "highEfficiency" | "balanced" | "powerSaving",
							)
						}
					>
						<option value="highEfficiency">{t("settings.scanSpeed.highEfficiency")}</option>
						<option value="balanced">{t("settings.scanSpeed.balanced")}</option>
						<option value="powerSaving">{t("settings.scanSpeed.powerSaving")}</option>
					</Select>
				</Row>
				<TopMarginRow def={topMargin} value={readNumberSetting(values, topMargin)} />
				{sizeStyles.map((sizeStyle) => (
					<section key={sizeStyle} aria-labelledby={`island-size-${sizeStyle}`} className="border-t border-hairline">
						<h2 id={`island-size-${sizeStyle}`} className="pt-4 text-sm font-semibold">
							{t(sizeStyle === "windows" ? "appearance.style.windows" : "appearance.style.dynamic")}
						</h2>
						{sizeModes.map((mode) => {
							const defs = islandSizeSettings(sizeStyle, mode);
							const size = readIslandSize(values, sizeStyle, mode);
							return (
								<div
									key={mode}
									className="border-b border-hairline last:border-b-0 [&>[data-row]+[data-row]]:border-t [&>[data-row]+[data-row]]:border-hairline"
								>
									{sizeStyle === "windows" && mode === "expanded" && (
										<NumberSettingRow
											def={windowsExpandedScaleSetting}
											value={readNumberSetting(values, windowsExpandedScaleSetting)}
											unit="%"
										/>
									)}
									<SizeRow def={defs.width} stored={size.width} />
									{!usesFixedRestingHeight(sizeStyle, mode) && <SizeRow def={defs.height} stored={size.height} />}
								</div>
							);
						})}
					</section>
				))}
				<div className="flex justify-end border-t border-hairline py-3">
					<button
						type="button"
						className="rounded-lg bg-[var(--settings-control)] px-3 py-2 text-sm text-text-dim hover:text-text"
						onClick={resetIslandSizes}
					>
						{t("settings.restoreIslandSizes")}
					</button>
				</div>
			</Card>
		</>
	);
}

function AvoidanceGuide({ notch }: { notch: boolean }) {
	const t = useT();
	return (
		<div className="mx-1 mb-2 mt-1 rounded-lg bg-white/[0.025] px-3 py-2.5">
			<div className="grid grid-cols-2 gap-2">
				<svg
					viewBox="0 0 180 68"
					className="h-[68px] w-full"
					role="img"
					aria-label={t("settings.avoidance.approachSide")}
				>
					<title>{t("settings.avoidance.approachSide")}</title>
					<IslandShape notch={notch} dashed />
					<path
						d="M12 28h34m-7-5 7 5-7 5"
						fill="none"
						stroke="var(--accent)"
						strokeLinecap="round"
						strokeLinejoin="round"
						strokeWidth="2"
					/>
				</svg>
				<svg
					viewBox="0 0 180 68"
					className="h-[68px] w-full"
					role="img"
					aria-label={t("settings.avoidance.approachBelow")}
				>
					<title>{t("settings.avoidance.approachBelow")}</title>
					<IslandShape notch={notch} />
					<path
						d="M90 62V39m-5 7 5-7 5 7"
						fill="none"
						stroke="var(--accent)"
						strokeLinecap="round"
						strokeLinejoin="round"
						strokeWidth="2"
					/>
				</svg>
			</div>
			<p className="mt-1 text-center text-[11.5px] leading-snug text-text-dim">{t("settings.avoidance.restoreHint")}</p>
		</div>
	);
}

function IslandShape({ notch, dashed = false }: { notch: boolean; dashed?: boolean }) {
	return notch ? (
		<path
			d="M56 0h68v1c0 19-12 30-31 30h-6C68 31 56 20 56 1z"
			fill="var(--settings-surface)"
			stroke="currentColor"
			strokeDasharray={dashed ? "3 3" : undefined}
			strokeWidth="1.5"
			className="text-text-faint"
		/>
	) : (
		<rect
			x="55"
			y="16"
			width="70"
			height="24"
			rx="12"
			fill="var(--settings-surface)"
			stroke="currentColor"
			strokeDasharray={dashed ? "3 3" : undefined}
			strokeWidth="1.5"
			className="text-text-faint"
		/>
	);
}

async function resetIslandSizes() {
	await saveSetting(windowsExpandedScaleSetting, windowsExpandedScaleSetting.default);
	for (const style of sizeStyles) {
		for (const mode of sizeModes) {
			const { width, height } = islandSizeSettings(style, mode);
			await saveSetting(width, width.default);
			if (!usesFixedRestingHeight(style, mode)) await saveSetting(height, height.default);
		}
	}
}

function SizeRow({ def, stored }: { def: NumberSettingDef; stored: number }) {
	return (
		<NumberSettingRow
			def={{ ...def, min: displayIslandSizePercent(def, def.min), step: 0.01 }}
			value={displayIslandSizePercent(def, stored)}
			unit="%"
			onCommit={(percent) => setSetting(def, storeIslandSizePercent(def, percent))}
		/>
	);
}

function LanguageRow({ value }: { value: LanguagePref }) {
	const t = useT();
	const system = locales[systemLocale()].name;
	return (
		<Row as="label" label={t("settings.language.label")}>
			<Select value={value} onChange={(e) => setSetting(languageSetting, e.target.value as LanguagePref)}>
				<option value="auto">{t("settings.language.auto", { language: system })}</option>
				{Object.entries(locales).map(([code, { name }]) => (
					<option key={code} value={code}>
						{name}
					</option>
				))}
			</Select>
		</Row>
	);
}

interface MonitorInfo {
	id: string;
	name: string | null;
	width: number;
	height: number;
	primary: boolean;
}

/** Monitors come from the backend; re-read when the window gets focus (plugged in meanwhile). */
function useMonitors() {
	const [monitors, setMonitors] = useState<MonitorInfo[]>([]);
	useEffect(() => {
		const load = () => command<MonitorInfo[]>("list_monitors").then((list) => setMonitors(list ?? []));
		load();
		window.addEventListener("focus", load);
		return () => window.removeEventListener("focus", load);
	}, []);
	return monitors;
}

function MonitorRow({ value }: { value: string }) {
	const t = useT();
	const def = monitorSettings.monitor;
	const monitors = useMonitors();
	const nameOf = (m: MonitorInfo) => m.name || t("settings.monitor.generic", { n: monitors.indexOf(m) + 1 });
	const primary = monitors.find((m) => m.primary);
	const missing = value !== "primary" && monitors.length > 0 && !monitors.some((m) => m.id === value);

	return (
		<Row as="label" label={t(def.label)}>
			<Select value={value} onChange={(e) => setSetting(def, e.target.value)}>
				<option value="primary">
					{primary ? t("settings.monitor.auto", { name: nameOf(primary) }) : t("settings.monitor.auto", { name: "—" })}
				</option>
				{monitors.map((m) => (
					<option key={m.id} value={m.id}>
						{`${nameOf(m)} · ${m.width}×${m.height}${m.primary ? ` (${t("settings.monitor.primary")})` : ""}`}
					</option>
				))}
				{missing && <option value={value}>{t("settings.monitor.missing")}</option>}
			</Select>
		</Row>
	);
}

function AutostartRow() {
	const t = useT();
	const [on, setOn] = useState<boolean | null>(null);
	const notify = useSettingsToast();
	useEffect(() => {
		command<boolean>("get_autostart").then((v) => setOn(!!v));
	}, []);

	return (
		<Row as="label" label={t("settings.autostart.label")}>
			<Toggle
				checked={!!on}
				disabled={!isTauri || on === null}
				onChange={async (v) => {
					setOn(v);
					try {
						const result = await command<boolean>("set_autostart", { enabled: v });
						if (typeof result === "boolean") setOn(result);
					} catch (e) {
						setOn(false);
						if (e === "disabledByUser") notify({ message: t("settings.autostart.disabledByUser"), error: true });
					}
				}}
			/>
		</Row>
	);
}

function NumberSettingRow({
	def,
	value,
	unit,
	disabled,
	onCommit = (value) => setSetting(def, value),
}: {
	def: NumberSettingDef;
	value: number;
	unit: string;
	disabled?: boolean;
	onCommit?: (value: number) => void;
}) {
	const t = useT();
	const [draft, setDraft] = useState(String(value));
	useEffect(() => setDraft(String(value)), [value]);
	const commit = () => {
		const n = Number.parseFloat(draft);
		if (!Number.isFinite(n) || n < def.min || (def.max !== undefined && n > def.max)) {
			setDraft(String(value));
			return;
		}
		const step = def.step ?? 1;
		const next = Number((Math.round(n / step) * step).toFixed(2));
		setDraft(String(next));
		if (next !== value) onCommit(next);
	};

	return (
		<Row as="label" label={t(def.label)} disabled={disabled}>
			<NumberField
				unit={unit}
				min={def.min}
				max={def.max}
				step={def.step ?? 1}
				value={draft}
				disabled={disabled}
				onChange={(e) => setDraft(e.target.value)}
				onBlur={commit}
				onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
			/>
		</Row>
	);
}

function TopMarginRow({ def, value: stored }: { def: ReturnType<typeof topMarginSetting>; value: number }) {
	const t = useT();
	const value = stored - def.default;
	const min = def.min - def.default;
	const max = def.max - def.default;
	const [draft, setDraft] = useState(String(value));
	useEffect(() => setDraft(String(value)), [value]);
	const commit = (num?: number) => {
		const n = num ?? Math.round(Number.parseFloat(draft));
		if (Number.isFinite(n) && n >= min && n <= max) {
			if (n !== value) setSetting(def, n + def.default);
			setDraft(String(n));
		} else {
			setDraft(String(value));
		}
	};

	return (
		<Row label={t(def.label)} className="flex-wrap gap-y-2">
			<div className="ml-auto flex flex-wrap items-center justify-end gap-2">
				<div className="flex items-center gap-1">
					<button
						type="button"
						onClick={() => commit(0)}
						className={`rounded-md px-2 py-1 text-xs transition-colors cursor-pointer ${
							value === 0
								? "bg-white/16 text-white font-medium"
								: "bg-white/6 text-text-faint hover:bg-white/10 hover:text-text"
						}`}
					>
						{t("settings.topMargin.defaultPosition")}
					</button>
					<button
						type="button"
						onClick={() => commit(48)}
						className={`rounded-md px-2 py-1 text-xs transition-colors cursor-pointer ${
							value === 48
								? "bg-accent text-white font-semibold shadow-xs"
								: "bg-white/6 text-text-faint hover:bg-white/10 hover:text-text"
						}`}
					>
						{t("settings.topMargin.avoidTaskbar")}
					</button>
				</div>
				<NumberField
					unit="px"
					aria-label={t(def.label)}
					min={min}
					max={max}
					step={def.step}
					value={draft}
					onChange={(e) => setDraft(e.target.value)}
					onBlur={() => commit()}
					onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
				/>
			</div>
		</Row>
	);
}
