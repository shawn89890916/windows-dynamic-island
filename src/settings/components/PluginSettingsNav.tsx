import { ChevronRightIcon, PuzzleIcon } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { cn } from "../../core/cn";
import { useT } from "../../core/i18n";
import { pluginText, renderPluginIcon, useAvailableCommunityPlugins } from "../../core/plugins/registry";
import { moduleEnabled, readSetting, type Values } from "../../core/settings";
import { builtinModules } from "../../modules";
import { NavItem, navEntryClass } from "./NavItem";

export function usePluginSettingsEntries(values: Values) {
	const t = useT();
	const installed = useAvailableCommunityPlugins();
	return [
		...builtinModules
			.filter(
				(module) => readSetting(values, moduleEnabled(module)) && (module.settings?.length || module.SettingsSection),
			)
			.map((module) => ({
				to: `/modules/${module.id}`,
				label: t(module.title),
				icon: module.settingsIcon,
			})),
		...installed
			.filter(
				({ enabled, manifest }) =>
					enabled &&
					(manifest.settings?.length || manifest.configure === "custom" || manifest.id === "com.island.mini-games"),
			)
			.map(({ manifest }) => ({
				to: `/plugins/${manifest.id}`,
				label: pluginText(t, manifest.titleKey, manifest.name),
				icon: renderPluginIcon(manifest.icon, 14, manifest.accentColor),
			})),
	].sort((a, b) => a.label.localeCompare(b.label));
}

export function PluginSettingsNav({
	entries,
	activePath,
}: {
	entries: ReturnType<typeof usePluginSettingsEntries>;
	activePath: string | undefined;
}) {
	const t = useT();
	const id = useId();
	const list = useRef<HTMLUListElement>(null);
	const [expanded, setExpanded] = useState(false);

	// Direct links make their destination visible without changing the default on Settings Home.
	useEffect(() => {
		if (activePath) setExpanded(true);
	}, [activePath]);

	useLayoutEffect(() => {
		if (!expanded || !activePath) return;
		const current = list.current?.querySelector('[aria-current="page"]');
		const sidebar = list.current?.closest("nav");
		if (!current || !sidebar) return;
		const row = current.getBoundingClientRect();
		const viewport = sidebar.getBoundingClientRect();
		// Only scroll this rail. Do not move focus or scroll the settings content.
		if (row.top < viewport.top) sidebar.scrollTop += row.top - viewport.top;
		else if (row.bottom > viewport.bottom) sidebar.scrollTop += row.bottom - viewport.bottom;
	}, [activePath, expanded]);

	if (!entries.length) return null;
	return (
		<div className="flex shrink-0 flex-col gap-0.5">
			<button
				type="button"
				aria-expanded={expanded}
				aria-controls={id}
				className={cn(navEntryClass, !!activePath && !expanded && "text-text")}
				onClick={() => setExpanded((open) => !open)}
			>
				<PuzzleIcon size={15} className="w-4 shrink-0" aria-hidden="true" />
				<span className="min-w-0 flex-1 truncate">{t("pluginSettings.sidebar")}</span>
				<ChevronRightIcon
					size={12}
					aria-hidden="true"
					className={cn(
						"shrink-0 text-text-faint motion-safe:transition-transform motion-safe:duration-150",
						expanded && "rotate-90",
					)}
				/>
			</button>
			<ul ref={list} id={id} hidden={!expanded} className="ml-4 min-w-0 space-y-0.5 border-l border-hairline pl-1">
				{entries.map((item) => (
					<li key={item.to}>
						<NavItem {...item} compact />
					</li>
				))}
			</ul>
		</div>
	);
}
