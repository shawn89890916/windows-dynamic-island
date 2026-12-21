import { Card } from "../../components/ui/card";
import { useT } from "../../core/i18n";
import { macAppearanceEnabled } from "../../core/plugins/appearancePlugin";
import { useAvailableCommunityPlugins, useInstalledPlugins } from "../../core/plugins/registry";
import {
	AVOIDANCE_SHORTCUTS,
	INTELLIGENCE_MODULE_ID,
	intelligenceShortcutAvailable,
	TASK_CYCLE_SHORTCUTS,
} from "../../core/shortcuts";
import { useAllModules } from "../../modules";
import { Title } from "../components/Heading";
import { ShortcutRow } from "../components/ShortcutRow";

export function ShortcutsPage({ values }: { values: Record<string, unknown> }) {
	const t = useT();
	const modules = useAllModules().filter(
		(module) => module.id !== INTELLIGENCE_MODULE_ID || intelligenceShortcutAvailable(values),
	);
	const availablePlugins = useAvailableCommunityPlugins();
	const installedPlugins = useInstalledPlugins();
	const macCompact = macAppearanceEnabled(availablePlugins);
	const pluginShortcuts = installedPlugins
		.filter((plugin) => plugin.enabled && plugin.packageSha256)
		.flatMap((plugin) =>
			(plugin.manifest.shortcuts ?? []).map((shortcut) => ({
				id: `plugin:${plugin.manifest.id}:${shortcut.id}`,
				label: shortcut.labelKey ? t(shortcut.labelKey) : shortcut.label,
				default: shortcut.default,
			})),
		)
		.sort((a, b) => a.label.localeCompare(b.label));
	const shortcutDefaults = Object.fromEntries(pluginShortcuts.map(({ id, default: fallback }) => [id, fallback]));
	const actionNames = Object.fromEntries(
		modules.map((module) => [module.shortcut ?? `module:${module.id}`, t(module.title)]),
	);
	actionNames.visibilityToggle = t("shortcuts.visibilityToggle");
	if (macCompact) actionNames.macCompactToggle = t("shortcuts.macCompactToggle");
	actionNames.nextTask = t("shortcuts.nextTask");
	actionNames.previousTask = t("shortcuts.previousTask");

	return (
		<>
			<Title>{t("shortcuts.title")}</Title>
			<Card>
				<ShortcutRow
					id="visibilityToggle"
					values={values}
					actionLabel={t("shortcuts.visibilityToggle")}
					actionNames={actionNames}
				/>
				{AVOIDANCE_SHORTCUTS.map((id) => (
					<ShortcutRow key={id} id={id} values={values} actionNames={actionNames} />
				))}
				{TASK_CYCLE_SHORTCUTS.map((id) => (
					<ShortcutRow key={id} id={id} values={values} actionNames={actionNames} />
				))}
				{modules.map((module) => (
					<ShortcutRow
						key={module.id}
						id={module.shortcut ?? `module:${module.id}`}
						values={values}
						actionLabel={t(module.title)}
						actionNames={actionNames}
					/>
				))}
				{pluginShortcuts.map(({ id, label }) => (
					<ShortcutRow
						key={id}
						id={id}
						values={values}
						actionLabel={label}
						actionNames={actionNames}
						shortcutDefaults={shortcutDefaults}
					/>
				))}
				{macCompact && (
					<ShortcutRow
						id="macCompactToggle"
						values={values}
						actionLabel={t("shortcuts.macCompactToggle")}
						actionNames={actionNames}
					/>
				)}
			</Card>
		</>
	);
}
