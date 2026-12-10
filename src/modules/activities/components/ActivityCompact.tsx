import { motion } from "motion/react";
import { Badge } from "../../../components/Glyph";
import { Marquee } from "../../../components/Marquee";
import { activityPopupKind } from "../activityHelpers";
import type { Activity } from "../types";
import { ActivityPopupVisual } from "./ActivityPopupVisual";
import { clampLevel, LevelBadge, LevelFill, levelKind } from "./LevelMotion";

function CompactBadge({ activity: a }: { activity: Activity }) {
	const color = a.color ?? "#ffffff";
	const kind = levelKind(a);
	if (activityPopupKind(a)) return <ActivityPopupVisual activity={a} small />;
	return kind ? (
		<LevelBadge
			key={kind}
			kind={kind}
			level={a.progress ?? 0}
			muted={a.icon === "mute"}
			color={color}
			size={24}
			glyphSize={14}
		/>
	) : (
		<Badge icon={a.icon} image={a.image} color={color} size={24} glyphSize={12} />
	);
}

/** Single-row full-width level capsule (volume/brightness) that fits 128px..320px without clipping. */
export function ActivityCompactLevel({ activity: a }: { activity: Activity }) {
	const color = a.color ?? "#ffffff";
	const level = clampLevel(a.progress ?? 0);
	return (
		<div className="flex h-full w-full min-w-0 items-center gap-2">
			<CompactBadge activity={a} />
			<div data-activity-level-bar className="relative h-1.5 min-w-8 flex-1 overflow-hidden rounded-full bg-white/14">
				{levelKind(a) ? (
					<LevelFill color={color} level={level} />
				) : (
					<motion.div
						className="absolute inset-0 origin-left rounded-[inherit]"
						style={{ background: color }}
						initial={false}
						animate={{ scaleX: level }}
						transition={{ type: "spring", stiffness: 420, damping: 32 }}
					/>
				)}
			</div>
			<span className="w-8 shrink-0 text-right text-[11.5px] font-semibold text-text-dim tabular-nums">
				{Math.round(level * 100)}%
			</span>
		</div>
	);
}

/** Left slot of the compact pill: badge + title (or nothing for a level). */
export function ActivityCompactLeft({ activity: a }: { activity: Activity }) {
	return (
		<>
			<CompactBadge activity={a} />
			{a.style !== "level" && (
				<Marquee
					text={activityPopupKind(a) === "headphones-off" && a.subtitle ? `${a.subtitle} · ${a.title}` : a.title}
					className="max-w-50 min-w-0 text-[13px] font-semibold"
				/>
			)}
		</>
	);
}

/** Right slot: a level bar (volume), or the progress in %. */
export function ActivityCompactRight({ activity: a }: { activity: Activity }) {
	const color = a.color ?? "#ffffff";
	if (a.style === "level" && a.progress != null) {
		return (
			<>
				<div
					data-activity-level-bar
					className="relative h-1.5 min-w-8 w-28 max-w-36 flex-1 overflow-hidden rounded-full bg-white/14"
				>
					{levelKind(a) ? (
						<LevelFill color={color} level={a.progress} />
					) : (
						<motion.div
							className="absolute inset-0 origin-left rounded-[inherit]"
							style={{ background: color }}
							initial={false}
							animate={{ scaleX: a.progress }}
							transition={{ type: "spring", stiffness: 420, damping: 32 }}
						/>
					)}
				</div>
				<span className="w-8 shrink-0 text-right text-[12px] font-semibold text-text-dim tabular-nums">
					{Math.round(a.progress * 100)}%
				</span>
			</>
		);
	}
	return a.progress != null ? (
		<span className="min-w-5.5 text-right text-[12px] font-semibold text-text-dim tabular-nums">
			{Math.round(a.progress * 100)}%
		</span>
	) : null;
}
