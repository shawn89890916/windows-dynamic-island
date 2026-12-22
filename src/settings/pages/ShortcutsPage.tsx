import { ChevronDownIcon, KeyboardIcon, PanelTopIcon, PuzzleIcon, SearchIcon } from "lucide-react";
import { motion } from "motion/react";
import { type ReactNode, useState } from "react";
import { Card } from "../../components/ui/card";
import { cn } from "../../core/cn";
import { useT } from "../../core/i18n";
import { readSetting } from "../../core/settings";
import { shortcutSetting, showKeys } from "../../core/shortcuts";
import { Lead, Title } from "../components/Heading";
import { ShortcutRow } from "../components/ShortcutRow";
import { type ShortcutEntry, useShortcutCatalog } from "../components/shortcutCatalog";

export type ShortcutFilter = "all" | "bound" | "unset" | "conflict";
const DEFAULT_OPEN: Record<string, boolean> = { controls: true, builtins: true, plugins: false };

export function ShortcutsPage({ values }: { values: Record<string, unknown> }) {
	const t = useT();
	const { controls, builtins, pluginSections, pluginDefaults, actionNames, conflicts, runtime } =
		useShortcutCatalog(values);
	const [query, setQuery] = useState("");
	const [filter, setFilter] = useState<ShortcutFilter>("all");
	const [open, setOpen] = useState(DEFAULT_OPEN);
	const [openPlugins, setOpenPlugins] = useState<Record<string, boolean>>({});

	const normalize = (value: string) => value.toLocaleLowerCase().replaceAll(" ", "");
	const search = normalize(query.trim());
	const visible = (entry: ShortcutEntry) => {
		const def = shortcutSetting(entry.id, pluginDefaults[entry.id]);
		const chosen = readSetting(values, def);
		const keys = chosen ?? def.fallback;
		const conflict = conflicts.has(entry.id);
		if (filter === "bound" && !keys) return false;
		if (filter === "unset" && keys) return false;
		if (filter === "conflict" && !conflict) return false;
		if (!search) return true;
		return normalize(
			[
				entry.label,
				runtime[entry.id]?.keys,
				entry.pluginName,
				entry.pluginId,
				keys,
				keys ? showKeys(keys) : "",
				keys ? keys.replaceAll("+", " ") : t("shortcuts.unset"),
				conflict ? t("shortcuts.conflict") : "",
			]
				.filter(Boolean)
				.join(" "),
		).includes(search);
	};
	const visibleControls = controls.filter(visible);
	const visibleBuiltins = builtins.filter(visible);
	const visiblePlugins = pluginSections
		.map((section) => ({
			...section,
			entries: section.entries.filter(
				(entry) =>
					(section.entries.length > 1 ||
						Boolean(shortcutSetting(entry.id).fallback) ||
						Boolean(values[shortcutSetting(entry.id).key]) ||
						entry.id.startsWith("plugin:")) &&
					visible(entry),
			),
		}))
		.filter((section) => section.entries.length > 0);
	const searching = Boolean(search) || filter !== "all";
	const visiblePluginCount = visiblePlugins.reduce((sum, section) => sum + section.entries.length, 0);
	const filters: { value: ShortcutFilter; label: string }[] = [
		{ value: "all", label: t("shortcuts.filter.all") },
		{ value: "bound", label: t("shortcuts.filter.bound") },
		{ value: "unset", label: t("shortcuts.filter.unset") },
		{ value: "conflict", label: t("shortcuts.filter.conflict") },
	];
	const entriesByGroup = {
		controls: visibleControls,
		builtins: visibleBuiltins,
		plugins: visiblePlugins.flatMap((section) => section.entries),
	};
	const groupTitle = (id: "controls" | "builtins" | "plugins") => t(`shortcuts.group.${id}`);
	const setGroupOpen = (id: string, value: boolean) =>
		!searching && setOpen((current) => ({ ...current, [id]: value }));
	const showGroup = (id: "controls" | "builtins" | "plugins") => !searching || entriesByGroup[id].length > 0;

	return (
		<>
			<Title>{t("shortcuts.title")}</Title>
			<Lead>{t("shortcuts.desc")}</Lead>
			<div className="mb-3 flex flex-col gap-2.5">
				<label className="flex min-h-10 items-center gap-2.5 rounded-xl bg-[var(--settings-control)] px-3.5 text-text-dim shadow-[inset_0_0_0_1px_var(--hairline)]">
					<SearchIcon size={16} className="shrink-0" aria-hidden="true" />
					<input
						value={query}
						onChange={(event) => setQuery(event.target.value)}
						placeholder={t("shortcuts.search")}
						aria-label={t("shortcuts.search")}
						className="min-w-0 flex-1 bg-transparent text-[13px] text-text outline-none placeholder:text-text-faint"
					/>
					{query && (
						<button type="button" className="text-xs text-text-faint hover:text-text" onClick={() => setQuery("")}>
							{t("shortcuts.clearSearch")}
						</button>
					)}
				</label>
				<fieldset className="flex flex-wrap gap-1.5" aria-label={t("shortcuts.filter.label")}>
					{filters.map((item) => (
						<button
							key={item.value}
							type="button"
							aria-pressed={filter === item.value}
							onClick={() => setFilter(item.value)}
							className={cn(
								"rounded-full px-3 py-1.5 text-[12px] font-medium text-text-dim transition-colors hover:text-text",
								filter === item.value && "bg-accent/12 text-accent",
							)}
						>
							{item.label}
						</button>
					))}
				</fieldset>
			</div>

			{showGroup("controls") && (
				<ShortcutSection
					icon={<PanelTopIcon size={16} />}
					title={groupTitle("controls")}
					count={entriesByGroup.controls.length}
					open={searching ? true : (open.controls ?? true)}
					onToggle={() => setGroupOpen("controls", !(open.controls ?? true))}
				>
					<Card>
						{visibleControls.map((entry) => (
							<ShortcutRow
								key={entry.id}
								id={entry.id}
								values={values}
								actionLabel={entry.label}
								actionNames={actionNames}
								icon={entry.icon}
								inactive={entry.active === false}
								shortcutDefaults={pluginDefaults}
							/>
						))}
					</Card>
				</ShortcutSection>
			)}
			{showGroup("builtins") && (
				<ShortcutSection
					icon={<KeyboardIcon size={16} />}
					title={groupTitle("builtins")}
					count={entriesByGroup.builtins.length}
					open={searching ? true : (open.builtins ?? true)}
					onToggle={() => setGroupOpen("builtins", !(open.builtins ?? true))}
				>
					<Card>
						{visibleBuiltins.map((entry) => (
							<ShortcutRow
								key={entry.id}
								id={entry.id}
								values={values}
								actionLabel={entry.label}
								actionNames={actionNames}
								icon={entry.icon}
								inactive={entry.active === false}
								shortcutDefaults={pluginDefaults}
							/>
						))}
					</Card>
				</ShortcutSection>
			)}
			{showGroup("plugins") && (
				<ShortcutSection
					icon={<PuzzleIcon size={16} />}
					title={groupTitle("plugins")}
					count={entriesByGroup.plugins.length}
					open={searching ? true : (open.plugins ?? false)}
					onToggle={() => setGroupOpen("plugins", !(open.plugins ?? false))}
				>
					<div className="flex flex-col gap-2">
						{visiblePlugins.map((section) => {
							const expanded = searching || (openPlugins[section.id] ?? false);
							return (
								<ShortcutSection
									key={section.id}
									icon={section.icon}
									title={section.name}
									count={section.entries.length}
									open={expanded}
									onToggle={() => !searching && setOpenPlugins((current) => ({ ...current, [section.id]: !expanded }))}
									compact
								>
									<Card>
										{section.entries.map((entry) => (
											<ShortcutRow
												key={entry.id}
												id={entry.id}
												values={values}
												actionLabel={entry.label}
												actionNames={actionNames}
												icon={entry.icon}
												inactive={entry.pluginActive === false}
												shortcutDefaults={pluginDefaults}
											/>
										))}
									</Card>
								</ShortcutSection>
							);
						})}
					</div>
				</ShortcutSection>
			)}
			{searching && !visibleControls.length && !visibleBuiltins.length && !visiblePluginCount && (
				<div className="rounded-xl bg-[var(--settings-surface)] px-4 py-5 text-center text-sm text-text-dim shadow-[inset_0_0_0_1px_var(--hairline)]">
					{t("shortcuts.noResults")}
				</div>
			)}
		</>
	);
}

function ShortcutSection({
	icon,
	title,
	count,
	open,
	onToggle,
	children,
	compact = false,
}: {
	icon: ReactNode;
	title: string;
	count: number;
	open: boolean;
	onToggle: () => void;
	children: ReactNode;
	compact?: boolean;
}) {
	return (
		<section
			className={cn(
				"mb-2.5 overflow-hidden rounded-2xl bg-[var(--settings-surface)] shadow-[inset_0_0_0_1px_var(--hairline)]",
				compact && "rounded-xl",
			)}
		>
			<button
				type="button"
				aria-expanded={open}
				onClick={onToggle}
				className={cn(
					"flex min-h-12 w-full items-center justify-between gap-3 px-4 text-left transition-colors hover:bg-[var(--settings-hover)]",
					compact && "min-h-10 px-3",
				)}
			>
				<span className="flex min-w-0 items-center gap-2.5">
					<span className="grid size-7 shrink-0 place-items-center rounded-lg bg-accent/10 text-accent [&>svg]:shrink-0 [&>span]:grid [&>span]:place-items-center">
						{icon}
					</span>
					<span className="min-w-0 truncate text-[13.5px] font-semibold text-text">{title}</span>
				</span>
				<span className="flex shrink-0 items-center gap-2.5">
					<span className="min-w-6 rounded-full bg-white/6 px-2 py-0.5 text-center text-[11px] tabular-nums text-text-faint">
						{count}
					</span>
					<ChevronDownIcon
						size={15}
						className={cn("text-text-faint transition-transform duration-200", open && "rotate-180")}
					/>
				</span>
			</button>
			<motion.div
				initial={false}
				animate={open ? { height: "auto", opacity: 1 } : { height: 0, opacity: 0 }}
				transition={{ duration: 0.2, ease: "easeInOut" }}
				aria-hidden={!open}
				inert={!open}
				style={{ pointerEvents: open ? "auto" : "none" }}
			>
				<div className={cn("flex flex-col gap-2 px-3 pb-3", compact && "px-2 pb-2")}>{children}</div>
			</motion.div>
		</section>
	);
}
