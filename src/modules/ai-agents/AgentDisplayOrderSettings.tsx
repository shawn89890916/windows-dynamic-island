import { ArrowDownIcon, ArrowUpIcon, GripVerticalIcon } from "lucide-react";
import { Reorder, useDragControls } from "motion/react";
import { useMemo } from "react";
import { IconButton } from "../../components/ui/button";
import { Card, Row } from "../../components/ui/card";
import { useT } from "../../core/i18n";
import { setSetting, useSetting } from "../../core/settings";
import { Toggle } from "../../settings/components/Toggle";
import { claudeAgent } from "./claude";
import { codexAgent } from "./codex";
import { mergeVisibleAgentOrder, normalizeAgentOrder } from "./common/primary";
import { geminiAgent } from "./gemini";
import { agentDisplaySettings } from "./settings";

const agents = [claudeAgent, codexAgent, geminiAgent];

export function AgentDisplayOrderSettings() {
	const t = useT();
	const savedOrder = useSetting(agentDisplaySettings.order);
	const prioritizeActive = useSetting(agentDisplaySettings.prioritizeActive);
	const fullOrder = useMemo(
		() =>
			normalizeAgentOrder(
				agents.map(({ id }) => id),
				savedOrder,
			),
		[savedOrder],
	);
	const knownIds = new Set(agents.map(({ id }) => id));
	const ids = fullOrder.filter((id) => knownIds.has(id));
	const reorder = (next: string[]) => setSetting(agentDisplaySettings.order, mergeVisibleAgentOrder(fullOrder, next));
	const move = (index: number, offset: number) => {
		const next = [...ids];
		const [id] = next.splice(index, 1);
		next.splice(index + offset, 0, id);
		reorder(next);
	};
	return (
		<>
			<Card className="px-4.5 py-2">
				<div className="flex min-h-10 items-center justify-between gap-3">
					<div className="min-w-0">
						<p className="text-[13px] font-semibold text-text">{t("agents.displayOrder.title")}</p>
						<p className="text-[11.5px] text-text-faint">{t("agents.displayOrder.desc")}</p>
					</div>
					<span className="shrink-0 rounded-full bg-white/7 px-2 py-0.5 text-[10px] font-semibold text-text-faint">
						{t("agents.displayOrder.default")}
					</span>
				</div>
				<Reorder.Group as="ul" axis="y" values={ids} onReorder={reorder} className="divide-y divide-hairline">
					{ids.map((id, index) => {
						const agent = agents.find((candidate) => candidate.id === id);
						if (!agent) return null;
						return (
							<AgentOrderRow
								key={id}
								id={id}
								name={agent.name}
								icon={<agent.Icon size={15} />}
								isDefault={index === 0}
								moveUp={index > 0 ? () => move(index, -1) : undefined}
								moveDown={index < ids.length - 1 ? () => move(index, 1) : undefined}
							/>
						);
					})}
				</Reorder.Group>
			</Card>
			<Row
				label={t(agentDisplaySettings.prioritizeActive.label)}
				desc={t(agentDisplaySettings.prioritizeActive.description ?? "agents.prioritizeActive.desc")}
			>
				<Toggle
					checked={prioritizeActive}
					onChange={(value) => setSetting(agentDisplaySettings.prioritizeActive, value)}
				/>
			</Row>
		</>
	);
}

function AgentOrderRow({
	id,
	name,
	icon,
	isDefault,
	moveUp,
	moveDown,
}: {
	id: string;
	name: string;
	icon: React.ReactNode;
	isDefault: boolean;
	moveUp?: () => void;
	moveDown?: () => void;
}) {
	const t = useT();
	const drag = useDragControls();
	return (
		<Reorder.Item
			as="li"
			value={id}
			dragListener={false}
			dragControls={drag}
			className="relative flex min-h-9 items-center gap-2 bg-[var(--settings-surface)]"
		>
			<span
				title={t("layout.drag")}
				onPointerDown={(event) => drag.start(event)}
				className="grid size-6 cursor-grab touch-none place-items-center text-text-faint active:cursor-grabbing"
			>
				<GripVerticalIcon size={14} />
			</span>
			<span className="inline-flex size-5 shrink-0 items-center justify-center text-text-dim">{icon}</span>
			<span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-text">{name}</span>
			{isDefault && (
				<span className="rounded-full bg-accent/12 px-2 py-0.5 text-[10px] font-semibold text-accent">
					{t("agents.displayOrder.default")}
				</span>
			)}
			<IconButton disabled={!moveUp} onClick={moveUp} aria-label={t("pluginSettings.moveUp", { name })}>
				<ArrowUpIcon size={13} />
			</IconButton>
			<IconButton disabled={!moveDown} onClick={moveDown} aria-label={t("pluginSettings.moveDown", { name })}>
				<ArrowDownIcon size={13} />
			</IconButton>
		</Reorder.Item>
	);
}
