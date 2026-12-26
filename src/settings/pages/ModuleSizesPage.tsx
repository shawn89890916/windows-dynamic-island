import { emit } from "@tauri-apps/api/event";
import { ChevronDownIcon, ChevronRightIcon, LayoutGridIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { Card } from "../../components/ui/card";
import { isTauri } from "../../core/bridge";
import { useT } from "../../core/i18n";
import {
	type Dimensions,
	defaults,
	minimum,
	overrides,
	sizeKey,
	suggestedSize,
	updatedSizes,
} from "../../core/moduleSizes";
import { hasPluginPlacement } from "../../core/plugins/appearancePlugin";
import { pluginText, renderPluginIcon, useInstalledPlugins } from "../../core/plugins/registry";
import { generalSettings, readExpandedPanelWidth, readSetting, setSetting, type Values } from "../../core/settings";
import { builtinModules } from "../../modules";
import { BackLink, Title } from "../components/Heading";
import { PluginSearch } from "../components/PluginList";
import { ToggleRow } from "../components/Toggle";

function useEntries() {
	const t = useT();
	const installed = useInstalledPlugins();
	return [
		...builtinModules.map((m) => ({ id: m.id, name: t(m.title), hint: undefined, icon: m.settingsIcon })),
		{ id: "launcher", name: t("layout.launcher"), hint: undefined, icon: <LayoutGridIcon size={16} /> },
		...installed
			.filter((p) => hasPluginPlacement(p.manifest))
			.map(({ manifest: m }) => ({
				id: m.id,
				name: pluginText(t, m.titleKey, m.name),
				icon: renderPluginIcon(m.icon, 16, m.accentColor),
				hint: m.expandedSize,
			})),
	];
}
function Entry({ values }: { values: Values }) {
	const t = useT();
	const count = useEntries().filter(({ id }) => Object.keys(overrides(values, id)).length).length;
	return (
		<Link
			to="/appearance/sizes"
			className="flex items-center gap-2 border-t border-hairline py-3 text-sm hover:text-accent"
		>
			{t("settings.moduleSizes.title")}
			<span className="ml-auto text-text-dim tabular-nums">{count}</span>
			<ChevronRightIcon size={15} />
		</Link>
	);
}
export function ModuleSizeEntry({ values }: { values: Values }) {
	const enabled = readSetting(values, generalSettings.adaptiveWidth);
	return (
		<Card>
			<ToggleRow def={generalSettings.adaptiveWidth} value={enabled} />
			<Entry values={values} />
		</Card>
	);
}
function Axis({
	values,
	id,
	axis,
	preferred,
}: {
	values: Values;
	id: string;
	axis: keyof Dimensions;
	preferred: Dimensions;
}) {
	const t = useT();
	const label = t(axis === "width" ? "settings.moduleSizes.width" : "settings.moduleSizes.height");
	const n = overrides(values, id)[axis];
	const min = minimum(id)[axis];
	const max = Math.max(min, axis === "width" ? screen.availWidth : screen.availHeight);
	const initial = Math.max(
		min,
		Math.min(max, axis === "width" ? readExpandedPanelWidth(values, preferred.width) : preferred.height),
	);
	const [draft, setDraft] = useState<string | null>(null);
	const save = (v: number | undefined) => setSetting(sizeKey, updatedSizes(values, id, { [axis]: v }));
	return (
		<div className="flex items-center gap-3 text-xs">
			<span className="w-12">{label}</span>
			<button
				type="button"
				aria-pressed={n === undefined}
				className="rounded-full bg-white/5 px-3 py-1.5 text-text-dim aria-pressed:bg-accent/15 aria-pressed:text-accent"
				onClick={() => save(n === undefined ? Math.min(max, initial) : undefined)}
			>
				{t(n === undefined ? "settings.moduleSizes.auto" : "settings.moduleSizes.custom")}
			</button>
			<input
				type="range"
				className="min-w-0 flex-1 accent-accent"
				aria-label={label}
				min={min}
				max={max}
				value={n ?? initial}
				onChange={(e) => save(e.target.valueAsNumber)}
			/>
			<input
				type="number"
				className="w-20 rounded-lg bg-white/5 px-2 py-1.5 text-right tabular-nums"
				aria-label={`${label} (px)`}
				min={min}
				max={Math.max(max, n ?? 0)}
				value={draft ?? n ?? initial}
				onFocus={(e) => e.currentTarget.select()}
				onChange={(e) => {
					setDraft(e.target.value);
					const v = e.target.valueAsNumber;
					if (Number.isInteger(v) && v >= min && v <= max) save(v);
				}}
				onBlur={() => {
					const v = Math.max(min, Math.min(max, Math.round(Number(draft))));
					if (draft && Number.isFinite(v) && v !== n) save(v);
					setDraft(null);
				}}
				onKeyDown={(e) => {
					if (e.key === "Enter") e.currentTarget.blur();
				}}
			/>
			<span className="text-text-dim">px</span>
		</div>
	);
}
export function ModuleSizesPage({ values }: { values: Values }) {
	const t = useT();
	const [selected, select] = useState<string | null>(null);
	const [search, setSearch] = useState("");
	const rows = useEntries().filter((r) => r.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
	const preview = rows.some((r) => r.id === selected) ? selected : null;
	useEffect(() => {
		if (!preview || !isTauri) return;
		const send = (id: string | null) => void emit("island://size-preview", id);
		const sync = () => send(document.hidden ? null : preview);
		sync();
		document.addEventListener("visibilitychange", sync);
		return () => {
			document.removeEventListener("visibilitychange", sync);
			send(null);
		};
	}, [preview]);
	return (
		<>
			<BackLink to="/appearance">{t("appearance.title")}</BackLink>
			<Title>{t("settings.moduleSizes.title")}</Title>
			<div className="flex flex-wrap items-center justify-between gap-2">
				<PluginSearch value={search} onChange={setSearch} label={t("settings.moduleSizes.search")} />
				<button type="button" className="text-xs text-accent" onClick={() => setSetting(sizeKey, {})}>
					{t("settings.moduleSizes.all")}
				</button>
			</div>
			<Card>
				{rows.length === 0 && <p className="py-5 text-center text-text-dim">{t("marketplace.ui.noResults")}</p>}
				{rows.map((row) => {
					const { id, name, icon } = row;
					const preferred = suggestedSize(defaults(id), row.hint);
					const { width, height } = overrides(values, id);
					const auto = t("settings.moduleSizes.auto");
					return (
						<details key={id} open={preview === id} className="group border-b border-hairline last:border-0">
							<summary
								onClick={(e) => {
									e.preventDefault();
									select(preview === id ? null : id);
								}}
								className="flex cursor-pointer list-none items-center gap-3 py-3 text-sm"
							>
								<span className="shrink-0">{icon}</span>
								<span className="min-w-0 flex-1 truncate">{name}</span>
								<span className="text-xs text-text-dim tabular-nums">
									{width ?? auto} × {height ?? auto}
								</span>
								{(width || height) && <span className="text-xs text-accent">{t("settings.moduleSizes.custom")}</span>}
								<ChevronDownIcon size={14} className="transition-transform group-open:rotate-180" />
							</summary>
							<div className="space-y-3 pb-4">
								<Axis preferred={preferred} values={values} id={id} axis="width" />
								<Axis preferred={preferred} values={values} id={id} axis="height" />
								<button
									type="button"
									className="text-xs text-accent"
									onClick={() => setSetting(sizeKey, updatedSizes(values, id, { width: undefined, height: undefined }))}
								>
									{t("settings.moduleSizes.reset")}
								</button>
							</div>
						</details>
					);
				})}
			</Card>
		</>
	);
}
