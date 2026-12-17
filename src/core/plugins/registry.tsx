import { listen } from "@tauri-apps/api/event";
import {
	ActivityIcon,
	AlarmClockIcon,
	ArrowDownToLineIcon,
	ArrowUpFromLineIcon,
	BellIcon,
	BookOpenIcon,
	CameraIcon,
	CircleCheckIcon,
	ClipboardCheckIcon,
	CloudSunIcon,
	CoffeeIcon,
	CompassIcon,
	DumbbellIcon,
	FlaskConicalIcon,
	Gamepad2Icon,
	GraduationCapIcon,
	MessageSquareIcon,
	MoonIcon,
	PaletteIcon,
	PauseIcon,
	PawPrintIcon,
	PlayIcon,
	PuzzleIcon,
	RadioTowerIcon,
	ScrollTextIcon,
	SearchIcon,
	ShieldCheckIcon,
	SparklesIcon,
	StickyNoteIcon,
	TimerIcon,
	TrendingUpIcon,
	UtensilsIcon,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { type ReactNode, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import intelligenceLogo from "../../assets/island-intelligence.svg?inline";
import navopathLogo from "../../assets/navopath.png";
import { ObsidianIconSvg } from "../../assets/ObsidianIcon";
import starryWolfIcon from "../../assets/starry-wolf-plugin.webp";
import { Marquee } from "../../components/Marquee";
import { command, isTauri } from "../bridge";
import { languageSetting, type MessageKey, resolveLocale, type Translate, translator, useT } from "../i18n";
import {
	appearanceSettings,
	communityPluginsCanRun,
	getSetting,
	islandSizeSettings,
	useCommunityPluginsCanRun,
} from "../settings";
import { INTELLIGENCE_MODULE_ID } from "../shortcuts";
import type { IslandModule, ModuleEntry } from "../types";
import { pluginActivities, pluginAttentionKey } from "./activity";
import { isModulePlugin } from "./appearancePlugin";
import { mirroredPluginUrl } from "./official-mirror";
import { parsePluginPackage } from "./packageInspection";
import { displayPluginManifest } from "./petBrand";
import { completePetSetup } from "./petTransaction";
import { ExternalPluginPanel, loadPlugin, unloadPlugin } from "./runtime";
import type { InstalledPlugin, LoadedPluginPackage, PluginManifest, PluginPackage } from "./types";
import { compactTeamPair } from "./widgets/sportsData";
import { useTimerCompletionMotion } from "./widgets/timerCompletionMotion";

const STORAGE_KEY = "island_installed_plugins";
const translate = () => translator(resolveLocale(getSetting(languageSetting)));
export const pluginCredentialReference = "island:credential";
export function isPluginCredentialReference(value: unknown): boolean {
	return (
		value === pluginCredentialReference || (typeof value === "string" && /^island:credential:[a-f\d]{32}$/i.test(value))
	);
}
export function pluginText(t: Translate, key: MessageKey | undefined, fallback: string) {
	if (!key) return fallback;
	const translated = t(key);
	return translated === key ? fallback : translated;
}

export function renderPluginIcon(iconName: string, size = 14, color?: string): ReactNode {
	if (iconName === "IslandIntelligence" || iconName === "StarryWolf")
		return (
			<img
				src={iconName === "StarryWolf" ? starryWolfIcon : intelligenceLogo}
				alt=""
				width={size}
				height={size}
				draggable={false}
				className="shrink-0 object-contain"
			/>
		);
	if (/^data:image\/webp;base64,[a-z\d+/=]+$/i.test(iconName))
		return (
			<AnimatePresence initial={false} mode="wait">
				<motion.img
					key={iconName}
					src={iconName}
					alt=""
					draggable={false}
					initial={{ opacity: 0, scale: 0.88 }}
					animate={{ opacity: 1, scale: 1 }}
					exit={{ opacity: 0, scale: 0.88 }}
					transition={{ duration: 0.16 }}
					style={{ width: size, height: size, borderRadius: Math.min(4, size / 4), objectFit: "cover" }}
				/>
			</AnimatePresence>
		);
	const props = { size, ...(color ? { color } : {}) };
	const icons = {
		Activity: ActivityIcon,
		AlarmClock: AlarmClockIcon,
		Bell: BellIcon,
		ArrowDownToLine: ArrowDownToLineIcon,
		ArrowUpFromLine: ArrowUpFromLineIcon,
		CircleCheck: CircleCheckIcon,
		RadioTower: RadioTowerIcon,
		Camera: CameraIcon,
		Timer: TimerIcon,
		CloudSun: CloudSunIcon,
		Coffee: CoffeeIcon,
		BookOpen: BookOpenIcon,
		ClipboardCheck: ClipboardCheckIcon,
		Dumbbell: DumbbellIcon,
		FlaskConical: FlaskConicalIcon,
		GraduationCap: GraduationCapIcon,
		Moon: MoonIcon,
		Palette: PaletteIcon,
		PawPrint: PawPrintIcon,
		Utensils: UtensilsIcon,
		StickyNote: StickyNoteIcon,
		TrendingUp: TrendingUpIcon,
		Gamepad2: Gamepad2Icon,
		MessageSquare: MessageSquareIcon,
		Search: SearchIcon,
		ShieldCheck: ShieldCheckIcon,
		ScrollText: ScrollTextIcon,
		Compass: CompassIcon,
		Sparkles: SparklesIcon,
	};
	if (iconName === "Obsidian") return <ObsidianIconSvg size={size} className={color ? "" : "text-purple-400"} />;
	if (iconName === "NavoPath")
		return (
			<img
				src={navopathLogo}
				alt="NavoPath"
				style={{ width: size, height: size }}
				className="shrink-0 object-contain"
			/>
		);
	const Icon = icons[iconName as keyof typeof icons] || PuzzleIcon;
	return <Icon {...props} />;
}

function SportBadge({ name, image }: { name: string; image: string }) {
	return (
		<span className="grid size-5 shrink-0 place-items-center overflow-hidden rounded-full bg-white/10 text-[9px] font-semibold text-white/75">
			{image ? (
				<img
					src={image}
					alt=""
					loading="lazy"
					className="size-full object-contain"
					onError={(event) => {
						event.currentTarget.style.display = "none";
					}}
				/>
			) : (
				name.trim().slice(0, 1).toUpperCase()
			)}
		</span>
	);
}

function SportSecondaryMark({ name, shortName, image }: { name: string; shortName: string; image: string }) {
	const [failed, setFailed] = useState(false);
	return (
		<span className="grid size-4 shrink-0 place-items-center overflow-hidden text-[7px] font-bold leading-none text-white/80">
			{image && !failed ? (
				<img
					src={image}
					alt=""
					loading="lazy"
					className="max-h-full max-w-full object-contain"
					onError={() => setFailed(true)}
				/>
			) : (
				<span>{shortName || compactTeamPair(name, "").home}</span>
			)}
		</span>
	);
}
function readLocalRegistry(): InstalledPlugin[] {
	try {
		const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
		return Array.isArray(value) ? value.filter((p) => p?.manifest?.id) : [];
	} catch {
		return [];
	}
}
const memoryCredentials = new Map<string, Record<string, unknown>>();
let installedPlugins = isTauri ? [] : readLocalRegistry().map(withMemoryCredentials);
let signature = JSON.stringify(installedPlugins);
const listeners = new Set<() => void>();
function notify() {
	for (const listener of listeners) listener();
}
function accept(value: unknown) {
	if (Array.isArray(value)) {
		const next = JSON.stringify(value);
		if (signature === next) return;
		signature = next;
		installedPlugins = value as InstalledPlugin[];
		if (!isTauri) {
			try {
				localStorage.setItem(STORAGE_KEY, next);
			} catch {
				/* In-memory registry remains usable in the browser preview. */
			}
		}
		notify();
	}
}
let writeQueue = Promise.resolve();
function mutate(transform: (plugins: InstalledPlugin[]) => InstalledPlugin[]) {
	const task = writeQueue.then(async () => {
		if (isTauri) {
			for (let attempt = 0; attempt < 3; attempt++) {
				const expected = installedPlugins;
				try {
					const saved = await command<InstalledPlugin[]>("plugin_save_settings", {
						plugins: transform(expected),
						expected,
					});
					accept(saved);
					return;
				} catch (error) {
					if (error !== "pluginSettingsConflict" || attempt === 2) throw error;
					const current = await command<Record<string, unknown>>("get_settings");
					accept(current["plugins.installed"] ?? []);
				}
			}
		} else accept(transform(installedPlugins).map(withMemoryCredentials));
	});
	writeQueue = task.catch(() => {});
	return task;
}
function withMemoryCredentials(plugin: InstalledPlugin): InstalledPlugin {
	const customSettings = { ...plugin.customSettings };
	const secrets = memoryCredentials.get(plugin.manifest.id) ?? {};
	for (const [key, value] of Object.entries(customSettings)) {
		const password = plugin.manifest.settings?.some((field) => field.key === key && field.type === "password");
		if (!password && !/(?:apikey|token|secret|password|authorization)$/i.test(key.replace(/[^a-z\d]/gi, ""))) continue;
		if (typeof value === "string" && !isPluginCredentialReference(value)) {
			secrets[key] = value;
			if (value) customSettings[key] = pluginCredentialReference;
		}
	}
	memoryCredentials.set(plugin.manifest.id, secrets);
	return { ...plugin, customSettings };
}
export function useResolvedPluginSettings(plugin: InstalledPlugin | undefined, resolveCredentials = true) {
	const [resolved, setResolved] = useState<{ plugin: InstalledPlugin; settings: Record<string, unknown> }>();
	const needsResolution =
		resolveCredentials && !!plugin && Object.values(plugin.customSettings).some(isPluginCredentialReference);
	useEffect(() => {
		if (!plugin || !needsResolution) return;
		let current = true;
		void resolvePluginSettings(plugin)
			.then((settings) => {
				if (current) setResolved({ plugin, settings });
			})
			.catch(() => {});
		return () => {
			current = false;
		};
	}, [plugin, needsResolution]);
	return needsResolution
		? resolved?.plugin.manifest.id === plugin?.manifest.id
			? resolved?.settings
			: undefined
		: plugin?.customSettings;
}
export async function resolvePluginSettings(plugin: InstalledPlugin) {
	if (!Object.values(plugin.customSettings).some(isPluginCredentialReference)) return plugin.customSettings;
	if (isTauri)
		return (await command<Record<string, unknown>>("plugin_resolve_settings", { id: plugin.manifest.id })) ?? {};
	return Object.fromEntries(
		Object.entries(plugin.customSettings).map(([key, value]) => [
			key,
			isPluginCredentialReference(value) ? (memoryCredentials.get(plugin.manifest.id)?.[key] ?? "") : value,
		]),
	);
}
if (typeof window !== "undefined") {
	try {
		if (!isTauri) localStorage.setItem(STORAGE_KEY, signature);
	} catch {
		/* storage may be unavailable */
	}
	window.addEventListener("storage", (event) => {
		if (!isTauri && event.key === STORAGE_KEY && event.newValue) {
			try {
				accept(JSON.parse(event.newValue));
			} catch {
				/* Ignore malformed cross-window data. */
			}
		}
	});
	if (isTauri) {
		void listen<Record<string, unknown>>("settings://changed", (event) => accept(event.payload?.["plugins.installed"]));
		void command<Record<string, unknown>>("get_settings")
			.then(async (settings) => {
				if (Array.isArray(settings?.["plugins.installed"])) accept(settings["plugins.installed"]);
				else {
					const legacy = readLocalRegistry();
					if (!legacy.length) return;
					const saved = await command<InstalledPlugin[]>("plugin_save_settings", { plugins: legacy, expected: [] });
					accept(saved);
				}
				localStorage.removeItem(STORAGE_KEY);
			})
			.catch(() => {});
	}
}
export function getInstalledPlugins() {
	return installedPlugins;
}
export function useInstalledPlugins() {
	const plugins = useSyncExternalStore(
		(listener) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		() => installedPlugins,
	);
	return useMemo(
		() =>
			plugins.map((plugin) => {
				const manifest = displayPluginManifest(plugin.manifest);
				return manifest === plugin.manifest ? plugin : { ...plugin, manifest };
			}),
		[plugins],
	);
}

const noCommunityPlugins: InstalledPlugin[] = [];

export function getAvailableCommunityPlugins() {
	return communityPluginsCanRun() ? getInstalledPlugins() : noCommunityPlugins;
}

export function useAvailableCommunityPlugins() {
	const canRun = useCommunityPluginsCanRun();
	const plugins = useInstalledPlugins();
	return canRun ? plugins : noCommunityPlugins;
}

export function getPluginUpdates(installed: InstalledPlugin[], catalog: PluginManifest[]) {
	const available = new Map(catalog.map((manifest) => [manifest.id, manifest]));
	return installed.flatMap((plugin) => {
		if (plugin.source !== "marketplace") return [];
		const manifest = available.get(plugin.manifest.id);
		if (!manifest?.packageUrl || !manifest.sha256 || manifest.sha256 === plugin.packageSha256) return [];
		if (manifest.version.localeCompare(plugin.manifest.version, "en", { numeric: true }) < 0) return [];
		return [{ plugin, manifest }];
	});
}

async function hash(content: string) {
	return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content)))]
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("");
}
export function inspectPluginPackage(content: string): PluginPackage {
	return parsePluginPackage(content);
}
async function inspectPluginPackageInWorker(content: string, includePackage: boolean) {
	if (typeof Worker === "undefined") throw Error("当前环境不支持安全的后台插件包检查");
	return await new Promise<{ manifest: PluginManifest; pluginPackage?: PluginPackage }>((resolve, reject) => {
		const worker = new Worker(new URL("./packageInspector.worker.ts", import.meta.url), { type: "module" });
		const timeout = window.setTimeout(() => {
			worker.terminate();
			reject(Error("插件包检查超时，请重新选择文件"));
		}, 30_000);
		const finish = () => {
			window.clearTimeout(timeout);
			worker.terminate();
		};
		worker.onerror = () => {
			finish();
			reject(Error("无法检查插件文件，请确认文件格式后重试"));
		};
		worker.onmessage = (
			event: MessageEvent<{ manifest?: PluginManifest; pluginPackage?: PluginPackage; error?: string }>,
		) => {
			finish();
			if (event.data.error || !event.data.manifest) {
				reject(Error(event.data.error || "插件文件格式无效"));
				return;
			}
			resolve({ manifest: event.data.manifest, pluginPackage: event.data.pluginPackage });
		};
		worker.postMessage({ content, includePackage });
	});
}
async function retainSettings(loaded: LoadedPluginPackage, source: InstalledPlugin["source"]) {
	return mutate((plugins) => {
		const old = plugins.find((p) => p.manifest.id === loaded.manifest.id);
		const defaults = Object.fromEntries((loaded.manifest.settings || []).map((s) => [s.key, s.default]));
		const customSettings = { ...old?.customSettings };
		// The first Smooth Tabs release saved its default as a custom value on install.
		if (
			loaded.manifest.id === "com.island.smooth-tabs" &&
			old?.manifest.version === "1.0.0" &&
			loaded.manifest.version !== "1.0.0" &&
			customSettings.hoverDelayMs === 60
		) {
			delete customSettings.hoverDelayMs;
		}
		const next: InstalledPlugin = {
			manifest: loaded.manifest,
			installedAt: old?.installedAt || Date.now(),
			enabled: old?.enabled ?? true,
			customSettings: { ...defaults, ...customSettings },
			source,
			packageSha256: loaded.sha256,
			settingsRevision: old?.settingsRevision,
		};
		return old ? plugins.map((p) => (p === old ? next : p)) : [...plugins, next];
	}).then(() => {
		const saved = installedPlugins.find((p) => p.manifest.id === loaded.manifest.id);
		if (!saved) throw Error("pluginUpdateFailed");
		return saved;
	});
}
async function downloadPluginPackage(manifest: PluginManifest): Promise<LoadedPluginPackage> {
	if (!manifest.packageUrl || !manifest.sha256) throw Error("插件目录中没有独立安装包，请刷新市场");
	let loaded: LoadedPluginPackage;
	if (isTauri) loaded = await command<LoadedPluginPackage>("plugin_download", { descriptor: manifest });
	else {
		const read = async (url: string, timeout: number) => {
			const response = await fetch(url, { signal: AbortSignal.timeout(timeout) });
			if (!response.ok) throw Error(`插件下载 HTTP ${response.status}`);
			const content = await response.text();
			const pkg = inspectPluginPackage(content);
			const sha256 = await hash(content);
			if (sha256 !== manifest.sha256 || pkg.manifest.id !== manifest.id || pkg.manifest.version !== manifest.version)
				throw Error("插件包校验失败，原版本未更改");
			return { ...pkg, sha256 };
		};
		const mirror = mirroredPluginUrl(manifest.id, manifest.version, manifest.sha256, manifest.packageUrl);
		const preferred = mirror ? await read(mirror, 8000).catch(() => null) : null;
		loaded = preferred ?? (await read(manifest.packageUrl, 30000));
		localStorage.setItem(`island_plugin_package_${manifest.id}`, JSON.stringify(loaded));
	}
	return loaded;
}
// Pet-NSIS only: this accepts no external descriptor and never imports a local
// package or edits unrelated preferences. The host verifies both payloads.
export async function preparePetEdition() {
	if (
		!isTauri ||
		!Object.getOwnPropertyDescriptor(window, "__ISLAND_PET_INSTALL__")?.value ||
		!communityPluginsCanRun()
	)
		throw Error("restricted");
	const descriptor: PluginManifest = {
		id: "com.island.coopanion",
		name: "Starry Wolf",
		titleKey: "pluginSettings.petWolf",
		descKey: "pluginSettings.starryWolfDescription",
		version: "0.1.1",
		compatibility: "Island for Windows 0.9.57+ (x64); one-click installation and Starry Wolf require 0.9.58+",
		description: "A desktop pet that docks beside Island. Powered by the Coopanion runtime.",
		author: { name: "Shawn Chen", url: "https://github.com/shawn89890916/Coopanion" },
		category: "tools",
		icon: "StarryWolf",
		permissions: ["启动已校验的本地桌宠进程", "发送灵动岛位置和提醒类型，不发送消息内容"],
		settings: [
			{ key: "allowSidecar", label: "允许启动本地桌宠", type: "boolean", default: false },
			{
				key: "motion",
				label: "动效",
				type: "select",
				default: "high",
				options: [
					{ value: "low", label: "low" },
					{ value: "medium", label: "medium" },
					{ value: "high", label: "high" },
				],
			},
		],
		sdkVersion: 1,
		packageUrl:
			"https://github.com/shawn89890916/windows-dynamic-island/releases/download/plugins/com.island.coopanion-0.1.1.island-plugin.json",
		sha256: "e0001aba6375b9b5c8619fd10a1363d4b40eee3bc9280b3b124474a266cce669",
		packageSize: 38436,
	};
	const current = await command<Record<string, unknown>>("get_settings");
	if (current["plugins.restricted"]) throw Error("restricted");
	accept(current["plugins.installed"] ?? []);
	const existing = installedPlugins.find((p) => p.manifest.id === descriptor.id);
	if (existing && (existing.source !== "marketplace" || existing.packageSha256 !== descriptor.sha256))
		throw Error("existing-invalid");
	const provision = (action: string) => command<string>("coopanion_provision", { action });
	await provision("pet-preflight");
	let candidate = existing;
	if (!candidate) {
		const loaded = await downloadPluginPackage(descriptor);
		if (loaded.sha256 !== descriptor.sha256 || loaded.manifest.id !== descriptor.id) throw Error("checksum");
		candidate = {
			manifest: loaded.manifest,
			source: "marketplace",
			enabled: false,
			installedAt: Date.now(),
			packageSha256: loaded.sha256,
			customSettings: Object.fromEntries((loaded.manifest.settings ?? []).map((s) => [s.key, s.default])),
		};
	}
	await completePetSetup(
		existing,
		candidate,
		mutate,
		async () => {
			const status = await provision("status");
			if (status === "missing" || status === "update") await provision(status === "missing" ? "pet-install" : "update");
			else if (status !== "present") throw Error("existing-invalid");
			if (!communityPluginsCanRun()) throw Error("restricted");
		},
		async () => {
			await command("coopanion_control", { action: "start", data: {} });
			// Starting the process alone does not establish a live native companion.
			for (let i = 0; i < 120; i++) {
				const state = await command<{ nativeDock?: boolean } | null>("coopanion_control", {
					action: "state",
					data: {},
				});
				if (state?.nativeDock === true) return;
				await new Promise((resolve) => setTimeout(resolve, 500));
			}
			throw Error("startup-timeout");
		},
	);
}
export async function installPlugin(
	manifest: PluginManifest,
	source: InstalledPlugin["source"] = "marketplace",
	additionalConfirmation?: string,
) {
	if (!communityPluginsCanRun()) throw Error("communityPluginsRestricted");
	if (updatingPlugins.has(manifest.id)) throw Error("pluginUpdateFailed");
	const warning = translate()("pluginQuality.installConfirm", {
		name: pluginText(translate(), manifest.titleKey, manifest.name),
	});
	if (!window.confirm([warning, additionalConfirmation].filter(Boolean).join("\n\n")))
		throw Error("pluginInstallCancelled");
	return retainSettings(await downloadPluginPackage(manifest), source);
}
const updatingPlugins = new Set<string>();
export async function updatePlugin(manifest: PluginManifest) {
	if (!communityPluginsCanRun()) throw Error("communityPluginsRestricted");
	const id = manifest.id;
	const installed = installedPlugins.find((plugin) => plugin.manifest.id === id);
	if (installed?.source !== "marketplace" || updatingPlugins.has(id)) throw Error("pluginUpdateFailed");
	if (manifest.version.localeCompare(installed.manifest.version, "en", { numeric: true }) < 0)
		throw Error("pluginUpdateFailed");
	if (installed.packageSha256 === manifest.sha256) return installed;
	const storageKey = `island_plugin_package_${id}`;
	const previous = isTauri ? null : localStorage.getItem(storageKey);
	updatingPlugins.add(id);
	let replaced = false;
	try {
		const loaded = await downloadPluginPackage(manifest);
		replaced = true;
		// Load the entry before announcing the new package to the Island window.
		await loadPlugin({ ...installed, manifest: loaded.manifest, packageSha256: loaded.sha256 });
		return await retainSettings(loaded, installed.source);
	} catch (error) {
		if (replaced) {
			unloadPlugin(id);
			if (isTauri && installed.packageSha256) await command("plugin_rollback", { id, sha256: installed.packageSha256 });
			else if (previous) localStorage.setItem(storageKey, previous);
			else if (!isTauri) localStorage.removeItem(storageKey);
		}
		throw error;
	} finally {
		updatingPlugins.delete(id);
	}
}
export async function installLocalPlugin(
	content: string,
	confirmImport?: (manifest: PluginManifest) => Promise<boolean>,
) {
	if (!communityPluginsCanRun()) throw Error("communityPluginsRestricted");
	const inspected = await inspectPluginPackageInWorker(content, !isTauri);
	const manifest = inspected.manifest;
	if (updatingPlugins.has(manifest.id)) throw Error("pluginUpdateFailed");
	const confirmed = confirmImport
		? await confirmImport(manifest)
		: window.confirm(
				translate()("pluginQuality.importConfirm", {
					name: pluginText(translate(), manifest.titleKey, manifest.name),
				}),
			);
	if (!confirmed) throw Error("pluginInstallCancelled");
	let loaded: LoadedPluginPackage;
	if (isTauri) loaded = await command<LoadedPluginPackage>("plugin_import", { content });
	else {
		if (!inspected.pluginPackage) throw Error("插件文件格式无效");
		loaded = { ...inspected.pluginPackage, sha256: await hash(content) };
	}
	if (!isTauri) localStorage.setItem(`island_plugin_package_${manifest.id}`, JSON.stringify(loaded));
	return retainSettings(loaded, "local");
}
export async function uninstallPlugin(id: string) {
	if (updatingPlugins.has(id)) throw Error("pluginUpdateFailed");
	if (isTauri) await command("plugin_remove", { id });
	else localStorage.removeItem(`island_plugin_package_${id}`);
	unloadPlugin(id);
	memoryCredentials.delete(id);
	await mutate((plugins) => plugins.filter((p) => p.manifest.id !== id));
}
export function togglePlugin(id: string, enabled?: boolean) {
	void mutate((plugins) =>
		plugins.map((p) => (p.manifest.id === id ? { ...p, enabled: enabled ?? !p.enabled } : p)),
	).catch(() => {});
}
export async function updatePluginSettings(id: string, settings: Record<string, unknown>) {
	await mutate((plugins) =>
		plugins.map((p) =>
			p.manifest.id === id
				? {
						...p,
						customSettings: { ...p.customSettings, ...settings },
						settingsRevision: (p.settingsRevision ?? 0) + 1,
					}
				: p,
		),
	);
}

function TimerCompletionCompact({ label }: { label: string }) {
	const bell = useTimerCompletionMotion<HTMLSpanElement>("bell");
	const text = useTimerCompletionMotion<HTMLSpanElement>("compactLabel");
	return (
		<span className="flex min-w-0 items-center gap-2 text-xs" data-compact-timer-completion>
			<span ref={bell} className="inline-flex shrink-0 text-[#fcd34d] [transform-origin:50%_18%]" aria-hidden="true">
				<BellIcon size={14} />
			</span>
			<span ref={text} className="max-w-44 truncate">
				{label}
			</span>
		</span>
	);
}

function TimerCompletionCompactZero() {
	const zero = useTimerCompletionMotion<HTMLSpanElement>("compactZero");
	return (
		<span ref={zero} className="inline-block text-[11px] text-[#fcd34d] tabular-nums" data-compact-timer-zero>
			00:00
		</span>
	);
}

function CompactProgressIcon({
	progress,
	accent,
	paused,
	pulse,
}: {
	progress?: number;
	accent: string;
	paused?: boolean;
	pulse?: boolean;
}) {
	return (
		<span
			className={
				"grid size-[22px] shrink-0 place-items-center transition-opacity motion-reduce:transition-none " +
				(paused ? "opacity-55" : pulse ? "motion-safe:animate-[pulse_2.5s_ease-in-out_infinite]" : "")
			}
			style={{ color: accent }}
			aria-hidden
			data-compact-progress-icon
		>
			<svg aria-hidden="true" viewBox="0 0 22 22" width="22" height="22" fill="none">
				<circle cx="11" cy="11" r="9" stroke="currentColor" strokeOpacity=".24" strokeWidth="1.8" />
				{progress !== undefined && (
					<circle
						cx="11"
						cy="11"
						r="9"
						pathLength="100"
						stroke="currentColor"
						strokeWidth="1.8"
						strokeLinecap="round"
						strokeDasharray="100"
						strokeDashoffset={100 - progress}
						strokeOpacity={progress === 0 ? 0 : 1}
						transform="rotate(-90 11 11)"
						className="motion-safe:transition-[stroke-dashoffset,stroke-opacity] motion-safe:duration-500 motion-safe:ease-linear"
					/>
				)}
				{paused ? (
					<path d="M9 8.5v5m4-5v5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
				) : (
					<path
						d="M11 7.5v3.5l2.3 1.5"
						stroke="currentColor"
						strokeWidth="1.5"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
				)}
			</svg>
		</span>
	);
}

export function createPluginModuleEntry(plugin: InstalledPlugin, t: Translate): ModuleEntry {
	const { manifest } = plugin;
	const isIntelligence = manifest.id === INTELLIGENCE_MODULE_ID;
	// This explicit session never takes over the resting island or a subsequent hover.
	const activity = isIntelligence ? undefined : pluginActivities.get()[manifest.id];
	const timerCompletionKey =
		manifest.id === "com.island.timer" && activity?.activityKey?.startsWith("timer-finished:")
			? activity.activityKey
			: undefined;
	const title = pluginText(t, manifest.titleKey, manifest.name);
	const activityIcon = activity?.icon ? renderPluginIcon(activity.icon, 16, activity.accent) : undefined;
	const dynamicScheduleIcon =
		manifest.id === "com.island.schedule-assistant" && activity?.useActivityIconInTabs ? activityIcon : undefined;
	const staticIcon = renderPluginIcon(manifest.icon, 16, manifest.accentColor);
	const sports = manifest.id === "com.island.live-sports" ? activity?.sports : undefined;
	const shortTeams = sports ? compactTeamPair(sports.home, sports.away, sports.homeShort, sports.awayShort) : undefined;
	const secondaryScore = sports ? (sports.state === "scheduled" ? "VS" : sports.score || "—") : "";
	const sportsClockColor =
		sports?.state === "live" || sports?.state === "penalties" ? "text-emerald-400" : "text-white/55";
	const accent = activity?.accent || manifest.accentColor || "#a9a49b";
	const progress =
		typeof activity?.progress === "number" && Number.isFinite(activity.progress)
			? Math.max(0, Math.min(100, activity.progress))
			: undefined;
	const minimal = Boolean(activity?.compactMinimal);
	// The host scales its geometry from a style-specific baseline. Activities specify the width at the default scale.
	const compactWidth = activity?.compactWidth;
	const width =
		typeof compactWidth === "number" && Number.isFinite(compactWidth) && compactWidth > 0
			? (compactWidth * 100) / islandSizeSettings(getSetting(appearanceSettings.style), "collapsed").width.default
			: 300;
	const compactIcon = minimal ? (
		<CompactProgressIcon progress={progress} accent={accent} paused={activity?.paused} pulse={activity?.pulse} />
	) : (
		activityIcon
	);
	const hasLive = Boolean(
		plugin.packageSha256 &&
			!sports &&
			!minimal &&
			activity &&
			(activity.shortValue || activity.right || activity.left || activity.compactControl),
	);
	const view = {
		active: Boolean(plugin.packageSha256 && activity?.active),
		defaultTab: !isIntelligence && manifest.id !== "com.island.pomodoro",
		priority: Math.max(0, Math.min(100, activity?.priority ?? 10)),
		activityKey: pluginAttentionKey(manifest.id, activity),
		peekDuration: activity?.peekDuration,
		notificationPreset: timerCompletionKey ? ("message" as const) : undefined,
		forceExpanded: activity?.forceExpanded,
		swipeActivityKey: activity?.swipeActivityKey,
		icon: dynamicScheduleIcon ?? staticIcon,
		accent,
		ambient: undefined,
		split: hasLive
			? {
					icon: activityIcon ?? renderPluginIcon(manifest.icon, 14, accent),
					value: activity?.shortValue || activity?.right || activity?.left || title,
					progress: activity?.progress,
					accent,
					pulse: activity?.pulse,
				}
			: undefined,
		compact: {
			content:
				manifest.id === "com.island.island-prompter" && activity?.compactControl ? (
					<div className="flex min-w-0 w-full items-center gap-2 px-2">
						{renderPluginIcon(manifest.icon, 15, accent)}
						<div className="flex min-w-0 flex-1 flex-col leading-tight">
							<span className="truncate text-[11px] font-medium text-white">{activity.left || title}</span>
							<span className="truncate text-[9px] text-white/55">{activity.right}</span>
						</div>
						<button
							type="button"
							aria-label={activity.compactControl === "pause" ? "Pause prompter" : "Resume prompter"}
							className="grid size-7 shrink-0 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20"
							onClick={(event) => {
								event.stopPropagation();
								window.dispatchEvent(new CustomEvent("island-prompter-command", { detail: "togglePlayback" }));
							}}
						>
							{activity.compactControl === "pause" ? (
								<PauseIcon size={13} />
							) : (
								<PlayIcon size={13} fill="currentColor" />
							)}
						</button>
					</div>
				) : undefined,
			icon: compactIcon,
			sideLabel:
				activity?.sideLabel ||
				(activity?.right ? `${activity.left ? `${activity.left} · ` : ""}${activity.right}` : undefined),
			progress: !sports && !minimal ? progress : undefined,
			secondary: sports ? (
				<span className="flex min-w-0 flex-col items-center justify-center gap-1 leading-none">
					<span className="flex min-w-0 items-center justify-center gap-1.5">
						<SportSecondaryMark
							key={`${sports.home}:${sports.homeBadge}`}
							name={sports.home}
							shortName={shortTeams?.home ?? ""}
							image={sports.homeBadge}
						/>
						<span className="shrink-0 font-mono text-[9px] font-semibold tabular-nums text-white/90">
							{secondaryScore}
						</span>
						<SportSecondaryMark
							key={`${sports.away}:${sports.awayBadge}`}
							name={sports.away}
							shortName={shortTeams?.away ?? ""}
							image={sports.awayBadge}
						/>
					</span>
					<span className={`whitespace-nowrap font-mono text-[8px] font-medium tabular-nums ${sportsClockColor}`}>
						{sports.clock}
					</span>
				</span>
			) : undefined,
			secondaryWidth: sports ? 84 : undefined,
			secondaryShape: sports ? ("pill" as const) : undefined,
			left: minimal ? (
				compactIcon
			) : sports ? (
				<div className="flex min-w-0 w-full items-center justify-between gap-1.5 text-[11px]">
					<span className="flex min-w-0 flex-1 items-center gap-1">
						<SportBadge name={sports.home} image={sports.homeBadge} />
						<span className="whitespace-nowrap text-[10px] font-semibold tracking-wide">{shortTeams?.home}</span>
					</span>
					<span className="flex min-w-10 shrink-0 flex-col items-center justify-center gap-0.5 leading-none">
						<span className="whitespace-nowrap font-mono text-[13px] font-semibold tabular-nums text-white">
							{sports.score || sports.clock || "—"}
						</span>
						{sports.state !== "scheduled" && sports.clock && (
							<span className={`whitespace-nowrap font-mono text-[8px] font-semibold tabular-nums ${sportsClockColor}`}>
								{sports.clock}
							</span>
						)}
					</span>
					<span className="flex min-w-0 flex-1 items-center justify-end gap-1">
						<span className="whitespace-nowrap text-right text-[10px] font-semibold tracking-wide">
							{shortTeams?.away}
						</span>
						<SportBadge name={sports.away} image={sports.awayBadge} />
					</span>
				</div>
			) : timerCompletionKey ? (
				<TimerCompletionCompact key={`label:${timerCompletionKey}`} label={t("pluginQuality.timerUi.completion")} />
			) : (
				<span className="flex min-w-0 items-center gap-2 text-xs">
					{manifest.id === "com.island.schedule-assistant" ? (
						<span className="grid size-4 shrink-0 place-items-center overflow-visible [&_img]:shrink-0 [&_svg]:shrink-0">
							{activityIcon ?? renderPluginIcon(manifest.icon, 14)}
						</span>
					) : (
						(activityIcon ?? renderPluginIcon(manifest.icon, 14))
					)}
					{manifest.id === "com.island.schedule-assistant" ? (
						<Marquee text={activity?.left || title} className="min-w-0 max-w-44 flex-1 text-xs" />
					) : (
						<span className="max-w-44 truncate">{activity?.left || title}</span>
					)}
				</span>
			),
			right: minimal ? (
				<span
					data-compact-progress-value
					className={
						"text-[15px] font-medium leading-none tabular-nums transition-opacity motion-reduce:transition-none " +
						(activity?.paused
							? "opacity-55"
							: activity?.pulse
								? "motion-safe:animate-[pulse_2.5s_ease-in-out_infinite]"
								: "")
					}
					style={{ color: accent }}
					title={activity?.sideLabel}
				>
					{activity?.right}
				</span>
			) : sports ? (
				sports.state === "scheduled" || sports.state === "live" ? (
					<span
						className={`max-w-20 truncate text-[10px] ${sports.state === "live" ? "text-emerald-400" : "text-text-dim"}`}
					>
						{sports.phase || sports.clock}
					</span>
				) : null
			) : timerCompletionKey ? (
				<TimerCompletionCompactZero key={`zero:${timerCompletionKey}`} />
			) : (
				<span className="text-[11px] text-text-dim tabular-nums">
					{activity?.right || t(!plugin.packageSha256 ? "pluginQuality.downloadRequired" : "pluginQuality.pluginReady")}
				</span>
			),
			width: sports
				? Math.max(270, Math.min(310, 258 + (shortTeams?.home.length ?? 0) + (shortTeams?.away.length ?? 0)))
				: width,
		},
		expanded: <ExternalPluginPanel plugin={plugin} />,
		standalonePanel: isIntelligence || activity?.standalonePanel,
	};
	const module: IslandModule = {
		id: manifest.id,
		title: (manifest.titleKey || manifest.name) as MessageKey,
		settingsIcon: dynamicScheduleIcon ?? renderPluginIcon(manifest.icon, 14),
		enabledByDefault: true,
		useView: () => view,
	};
	return { module, view };
}
export function usePluginModuleEntries() {
	const plugins = useAvailableCommunityPlugins();
	pluginActivities.use();
	const t = useT();
	return plugins.filter(isModulePlugin).map((p) => createPluginModuleEntry(p, t));
}
export function createPluginModule(plugin: InstalledPlugin): IslandModule {
	return {
		id: plugin.manifest.id,
		title: (plugin.manifest.titleKey || plugin.manifest.name) as MessageKey,
		useView() {
			return createPluginModuleEntry(plugin, useT()).view;
		},
	};
}
