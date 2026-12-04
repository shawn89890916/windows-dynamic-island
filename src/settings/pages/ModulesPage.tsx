import { ArrowDownIcon, ArrowUpIcon, GripVerticalIcon, Settings2Icon } from "lucide-react";
import { Reorder, useDragControls } from "motion/react";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { IconButton } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { type MessageKey, useT } from "../../core/i18n";
import { hasPluginPlacement } from "../../core/plugins/appearancePlugin";
import { pluginText, renderPluginIcon, useInstalledPlugins } from "../../core/plugins/registry";
import { inOrder, layoutSettings, moduleEnabled, readSetting, setSetting, type Values } from "../../core/settings";
import { builtinModules } from "../../modules";
import { BackLink, Title } from "../components/Heading";
import { PlacementSelect } from "../components/PlacementSelect";
import { PluginListRow, PluginOrderLink, PluginSearch } from "../components/PluginList";
import { Toggle } from "../components/Toggle";

const descriptions: Record<string, MessageKey> = {
	music: "pluginSettings.coreDescription.music",
	"ai-agents": "pluginSettings.coreDescription.agents",
	ask: "pluginSettings.coreDescription.ask",
	find: "pluginSettings.coreDescription.find",
	notifications: "pluginSettings.coreDescription.notifications",
	activities: "pluginSettings.coreDescription.activities",
	shelf: "pluginSettings.coreDescription.shelf",
	clipboard: "pluginSettings.coreDescription.clipboard",
	github: "pluginSettings.coreDescription.github",
	hydration: "pluginSettings.coreDescription.hydration",
	monitor: "pluginSettings.coreDescription.monitor",
	clock: "pluginSettings.coreDescription.clock",
};

export function ModulesPage({ values }: { values: Values }) {
	const t = useT();
	const navigate = useNavigate();
	const [search, setSearch] = useState("");
	const query = search.trim().toLocaleLowerCase();
	const modules = inOrder(builtinModules, (module) => module.id, readSetting(values, layoutSettings.order))
		.map((module) => ({ module, title: t(module.title), description: t(descriptions[module.id]) }))
		.filter(({ title, description }) => [title, description].some((text) => text.toLocaleLowerCase().includes(query)));

	return (
		<>
			<Title>{t("pluginSettings.core")}</Title>
			<div className="flex flex-wrap items-center gap-2">
				<PluginSearch label={t("pluginSettings.searchCore")} value={search} onChange={setSearch} />
				<PluginOrderLink />
			</div>
			{modules.length === 0 ? (
				<p role="status" className="py-8 text-center text-sm text-text-dim">
					{t("marketplace.ui.noResults")}
				</p>
			) : (
				<Card>
					<ul className="divide-y divide-hairline">
						{modules.map(({ module, title, description }) => {
							const definition = moduleEnabled(module);
							const enabled = readSetting(values, definition);
							const settingsLabel = t("pluginSettings.configure", { name: title });
							const open = () => navigate(`/modules/${module.id}`);
							return (
								<PluginListRow
									key={module.id}
									icon={module.settingsIcon}
									desc={description}
									label={
										<button type="button" className="text-left hover:underline" onClick={open}>
											{title}
										</button>
									}
								>
									<IconButton aria-label={settingsLabel} title={settingsLabel} onClick={open}>
										<Settings2Icon size={15} />
									</IconButton>
									<PlacementSelect moduleId={module.id} disabled={!enabled} compact />
									<Toggle label={title} checked={enabled} onChange={(value) => setSetting(definition, value)} />
								</PluginListRow>
							);
						})}
					</ul>
				</Card>
			)}
		</>
	);
}

export function PluginOrderPage({ values }: { values: Values }) {
	const t = useT();
	const [searchParams] = useSearchParams();
	const community = searchParams.get("from") === "community";
	const installed = useInstalledPlugins();
	const currentOrder = readSetting(values, layoutSettings.order);
	const entries = [
		...builtinModules.map((module) => ({ id: module.id, name: t(module.title), icon: module.settingsIcon })),
		...installed
			.filter(({ manifest }) => hasPluginPlacement(manifest))
			.map(({ manifest }) => ({
				id: manifest.id,
				name: pluginText(t, manifest.titleKey, manifest.name),
				icon: renderPluginIcon(manifest.icon, 15, manifest.accentColor),
			})),
	];
	const ordered = inOrder(entries, (entry) => entry.id, currentOrder);
	const ids = ordered.map(({ id }) => id);
	function reorder(next: string[]) {
		let index = 0;
		const positions = new Set(ids);
		const previous = [...new Set([...currentOrder, ...ids])];
		setSetting(
			layoutSettings.order,
			previous.map((id) => (positions.has(id) ? next[index++] : id)),
		);
	}
	function move(index: number, offset: number) {
		const next = [...ids];
		const [id] = next.splice(index, 1);
		next.splice(index + offset, 0, id);
		reorder(next);
	}
	return (
		<>
			<BackLink to={community ? "/community-plugins" : "/modules"}>
				{t(community ? "pluginSettings.community" : "pluginSettings.core")}
			</BackLink>
			<Title>{t("pluginSettings.order")}</Title>
			<Card>
				<Reorder.Group as="ul" axis="y" values={ids} onReorder={reorder} className="divide-y divide-hairline">
					{ordered.map((entry, index) => (
						<PluginOrderRow
							key={entry.id}
							entry={entry}
							moveUp={index > 0 ? () => move(index, -1) : undefined}
							moveDown={index < ids.length - 1 ? () => move(index, 1) : undefined}
						/>
					))}
				</Reorder.Group>
			</Card>
		</>
	);
}

function PluginOrderRow({
	entry,
	moveUp,
	moveDown,
}: {
	entry: { id: string; name: string; icon: React.ReactNode };
	moveUp?: () => void;
	moveDown?: () => void;
}) {
	const t = useT();
	const drag = useDragControls();
	return (
		<Reorder.Item
			as="li"
			value={entry.id}
			dragListener={false}
			dragControls={drag}
			className="relative flex min-h-10 items-center gap-2 bg-[var(--settings-surface)] py-1"
		>
			<span
				title={t("layout.drag")}
				onPointerDown={(event) => drag.start(event)}
				className="grid size-7 cursor-grab touch-none place-items-center text-text-faint active:cursor-grabbing"
			>
				<GripVerticalIcon size={15} />
			</span>
			<span className="flex-1 text-sm">
				<span className="mr-2 inline-flex align-middle">{entry.icon}</span>
				{entry.name}
			</span>
			<IconButton disabled={!moveUp} onClick={moveUp} aria-label={t("pluginSettings.moveUp", { name: entry.name })}>
				<ArrowUpIcon size={14} />
			</IconButton>
			<IconButton
				disabled={!moveDown}
				onClick={moveDown}
				aria-label={t("pluginSettings.moveDown", { name: entry.name })}
			>
				<ArrowDownIcon size={14} />
			</IconButton>
		</Reorder.Item>
	);
}
