import { motion } from "motion/react";
import { useT } from "../../core/i18n";
import type { ModuleEntry } from "../../core/types";
import { IslandIcon } from "./IslandIcon";

/** Launcher grid: tiles per row, tile height and gap (px). */
const LAUNCHER_COLS = 4;
const TILE_H = 62;
const TILE_GAP = 8;

/** Every enabled module as a grid of tiles, in the chosen order. */
export function Launcher({ entries, onSelect }: { entries: ModuleEntry[]; onSelect: (id: string) => void }) {
	const t = useT();
	return (
		<div
			className="grid"
			style={{ gridTemplateColumns: `repeat(${LAUNCHER_COLS}, 1fr)`, gridAutoRows: TILE_H, gap: TILE_GAP }}
		>
			{entries.map(({ module, view }, i) => (
				<motion.button
					key={module.id}
					className="relative flex min-w-0 flex-col items-center justify-center gap-1.5 rounded-(--island-inset-radius) bg-white/5 px-2 text-text-dim transition-colors duration-200 hover:bg-white/10 hover:text-text focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white"
					initial={{ opacity: 0, scale: 0.92 }}
					animate={{ opacity: 1, scale: 1 }}
					transition={{ delay: 0.03 * i, type: "spring", stiffness: 420, damping: 28 }}
					onClick={(e) => {
						e.stopPropagation();
						onSelect(module.id);
					}}
				>
					<IslandIcon>{view.icon}</IslandIcon>
					<span className="max-w-full truncate text-[11.5px] font-semibold">{t(module.title)}</span>
					{view.active && <span className="absolute top-2.25 right-2.25 size-1.25 rounded-full bg-ok" />}
				</motion.button>
			))}
		</div>
	);
}
