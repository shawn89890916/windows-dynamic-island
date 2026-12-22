import { ArrowLeftIcon, ArrowRightIcon, CommandIcon, EyeIcon, EyeOffIcon, PanelTopIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useProvider } from "../../core/bridge";
import { useT } from "../../core/i18n";
import { hasPluginPlacement, macAppearanceEnabled } from "../../core/plugins/appearancePlugin";
import {
	pluginText,
	renderPluginIcon,
	useAvailableCommunityPlugins,
	useInstalledPlugins,
} from "../../core/plugins/registry";
import type { InstalledPlugin } from "../../core/plugins/types";
import { avoidanceSettings, moduleEnabled, readSetting } from "../../core/settings";
import {
	AVOIDANCE_SHORTCUTS,
	INTELLIGENCE_MODULE_ID,
	SHORTCUTS_PROVIDER,
	type ShortcutsState,
	shortcutSetting,
	TASK_CYCLE_SHORTCUTS,
} from "../../core/shortcuts";
import { builtinModules } from "../../modules";

export type ShortcutEntry = {
	id: string;
	label: string;
	icon?: ReactNode;
	active?: boolean;
	pluginId?: string;
	pluginName?: string;
	pluginActive?: boolean;
	pluginDefault?: string;
};
type PluginSection = { id: string; name: string; icon: ReactNode; entries: ShortcutEntry[] };

export function useShortcutCatalog(values: Record<string, unknown>) {
	const t = useT();
	const community = useAvailableCommunityPlugins();
	const installedPlugins = useInstalledPlugins();
	const macCompact = macAppearanceEnabled(community);
	const avoidanceEnabled = readSetting(values, avoidanceSettings.enabled);
	const runtime = useProvider<ShortcutsState>(SHORTCUTS_PROVIDER) ?? {};
	const controls: ShortcutEntry[] = [
		{ id: "visibilityToggle", label: t("shortcuts.visibilityToggle"), icon: <EyeIcon size={15} /> },
		{ id: "panelToggle", label: t("shortcuts.panelToggle"), icon: <PanelTopIcon size={15} /> },
		...(AVOIDANCE_SHORTCUTS.map((id) => ({
			id,
			label: t(shortcutSetting(id).label),
			icon: id === "avoidanceHold" ? <EyeOffIcon size={15} /> : <PanelTopIcon size={15} />,
			active: avoidanceEnabled,
		})) as ShortcutEntry[]),
		...(TASK_CYCLE_SHORTCUTS.map((id) => ({
			id,
			label: t(shortcutSetting(id).label),
			icon: id === "previousTask" ? <ArrowLeftIcon size={15} /> : <ArrowRightIcon size={15} />,
		})) as ShortcutEntry[]),
		...(macCompact
			? [
					{
						id: "macCompactToggle",
						label: t(shortcutSetting("macCompactToggle").label),
						icon: <PanelTopIcon size={15} />,
					},
				]
			: []),
	];

	const builtins: ShortcutEntry[] = builtinModules.map((module) => {
		const id = module.shortcut ?? `module:${module.id}`;
		const moduleName = t(module.title);
		return {
			id,
			label: module.shortcut ? t(shortcutSetting(id).label) : t("shortcuts.openModule", { module: moduleName }),
			icon: module.settingsIcon ?? <CommandIcon size={15} />,
			active: readSetting(values, moduleEnabled(module)),
		};
	});

	const pluginSections: PluginSection[] = installedPlugins
		.map((plugin) => createPluginSection(plugin, t, values))
		.filter((section): section is PluginSection => section !== null)
		.sort((a, b) => a.name.localeCompare(b.name));
	const pluginDefaults = Object.fromEntries(
		pluginSections.flatMap((section) => section.entries.map((entry) => [entry.id, entry.pluginDefault ?? ""])),
	);
	const actionNames = Object.fromEntries(
		[...controls, ...builtins, ...pluginSections.flatMap((section) => section.entries)].map((entry) => [
			entry.id,
			entry.pluginName && entry.id.startsWith("plugin:") ? `${entry.pluginName} · ${entry.label}` : entry.label,
		]),
	);
	const byKey = new Map<string, string[]>();
	const allEntries = [...controls, ...builtins, ...pluginSections.flatMap((section) => section.entries)];
	for (const entry of allEntries) {
		const def = shortcutSetting(entry.id, pluginDefaults[entry.id]);
		const chosen = readSetting(values, def);
		const keys = chosen ?? def.fallback;
		if (keys) byKey.set(keys.toLowerCase(), [...(byKey.get(keys.toLowerCase()) ?? []), entry.id]);
	}
	const conflicts = new Set([
		...allEntries.filter((entry) => runtime[entry.id]?.taken).map((entry) => entry.id),
		...Array.from(byKey.values())
			.filter((ids) => ids.length > 1)
			.flat(),
	]);
	return { controls, builtins, pluginSections, pluginDefaults, actionNames, conflicts, byKey, runtime };
}
function createPluginSection(
	plugin: InstalledPlugin,
	t: ReturnType<typeof useT>,
	values: Record<string, unknown>,
): PluginSection | null {
	const name = pluginText(t, plugin.manifest.titleKey, plugin.manifest.name);
	const icon = renderPluginIcon(plugin.manifest.icon, 16, plugin.manifest.accentColor);
	const pluginActive =
		plugin.enabled &&
		values["plugins.restricted"] !== true &&
		(plugin.manifest.id !== INTELLIGENCE_MODULE_ID || plugin.customSettings.enabled !== false);
	const entries: ShortcutEntry[] = [];
	if (hasPluginPlacement(plugin.manifest)) {
		entries.push({
			id: `module:${plugin.manifest.id}`,
			label: t("shortcuts.openModule", { module: name }),
			icon,
			pluginId: plugin.manifest.id,
			pluginName: name,
			pluginActive,
		});
	}
	for (const shortcut of (plugin.manifest.shortcuts ?? []).slice(0, 32)) {
		if (!/^[a-zA-Z0-9_-]{1,40}$/.test(shortcut.id)) continue;
		const id = `plugin:${plugin.manifest.id}:${shortcut.id}`;
		const featureActive = pluginActive && (!shortcut.activeWhen || plugin.customSettings[shortcut.activeWhen] === true);
		entries.push({
			id,
			label: pluginText(t, shortcut.labelKey, shortcut.label || shortcut.id),
			icon,
			pluginId: plugin.manifest.id,
			pluginName: name,
			pluginActive: featureActive,
			pluginDefault: shortcut.default,
		});
	}
	if (!entries.length) return null;
	return { id: plugin.manifest.id, name, icon, entries };
}
