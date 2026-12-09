import { motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { Badge } from "../../../components/Glyph";
import { providerAction } from "../../../core/bridge";
import { cn } from "../../../core/cn";
import { useT } from "../../../core/i18n";
import { useIsland } from "../../../core/island";
import { setVolume } from "../../music/hooks/useMusic";
import { ACTIVITIES_PROVIDER, type Activity } from "../types";

export { isInteractiveVolumeActivity, resolveActivityTag, shouldRenderBatteryRing } from "../activityHelpers";

import { isInteractiveVolumeActivity, resolveActivityTag, shouldRenderBatteryRing } from "../activityHelpers";

const VOLUME_HOLD_MS = 1200;
const VOLUME_KEY_STEP = 0.05;

/** Opens what an activity points to: its link or app, or the module it came from. */
export function useOpenActivity() {
	const island = useIsland();
	return (a: Activity) => {
		if (a.source === "ask") island.expand("ask");
		else if (a.action) providerAction(ACTIVITIES_PROVIDER, "open", a.id);
	};
}

/** Circular battery gauge matching the promo's Bluetooth connection card. */
function BatteryRing({ progress, color }: { progress: number; color: string }) {
	const clamped = Math.min(1, Math.max(0, progress));
	const pct = Math.round(clamped * 100);
	const r = 16;
	const circumference = 2 * Math.PI * r;
	const offset = circumference * (1 - clamped);
	return (
		<svg className="size-10 flex-none" viewBox="0 0 40 40" aria-label={`${pct}%`}>
			<circle cx="20" cy="20" r={r} stroke="rgba(255,255,255,0.12)" strokeWidth="4" fill="none" />
			<motion.circle
				cx="20"
				cy="20"
				r={r}
				stroke={color}
				strokeWidth="4"
				fill="none"
				strokeLinecap="round"
				transform="rotate(-90 20 20)"
				strokeDasharray={circumference}
				initial={false}
				animate={{ strokeDashoffset: offset }}
				transition={{ type: "spring", stiffness: 260, damping: 28 }}
			/>
			<text x="20" y="24" textAnchor="middle" fontSize="12.5" fontWeight="700" fill="#f5f5f7" className="tabular-nums">
				{pct}
			</text>
		</svg>
	);
}

/** One activity, large: badge, caption, title, subtitle and progress/metric/ring. */
export function ActivityCard({
	activity: a,
	compact = false,
	apiPort,
}: {
	activity: Activity;
	compact?: boolean;
	apiPort?: number | null;
}) {
	const t = useT();
	const island = useIsland();
	const open = useOpenActivity();
	const color = a.color ?? "#ffffff";
	const clickable = !!a.action || a.source === "ask";
	const useRing = shouldRenderBatteryRing(a);
	const interactiveVolume = isInteractiveVolumeActivity(a);
	const tag = resolveActivityTag(a, apiPort, compact);
	const metric = a.metric?.trim() || null;

	const [localVolume, setLocalVolume] = useState<{ level: number; muted: boolean } | null>(null);
	const [dragging, setDragging] = useState(false);
	const holdTimer = useRef<number | undefined>(undefined);
	useEffect(() => () => window.clearTimeout(holdTimer.current), []);

	const serverMuted = a.icon === "mute" || (a.progress ?? 0) <= 0.001;
	const shownLevel = localVolume ? (localVolume.muted ? 0 : localVolume.level) : (a.progress ?? 0);
	const shownMuted = localVolume ? localVolume.muted : serverMuted;
	const volumePercent = Math.round(Math.min(1, Math.max(0, shownLevel)) * 100);

	const applyVolume = (next: { level?: number; muted?: boolean }) => {
		const base = localVolume ?? { level: a.progress ?? 0, muted: serverMuted };
		const merged = {
			level: next.level ?? base.level,
			muted: next.muted ?? base.muted,
		};
		setLocalVolume(merged);
		window.clearTimeout(holdTimer.current);
		holdTimer.current = window.setTimeout(() => setLocalVolume(null), VOLUME_HOLD_MS);
		void setVolume({ target: "system", ...next });
	};

	const setVolumeLevel = (raw: number) => {
		const level = Math.round(Math.min(1, Math.max(0, raw)) * 100) / 100;
		applyVolume(shownMuted && level > 0 ? { level, muted: false } : { level });
	};

	const slideVolume = (e: React.PointerEvent<HTMLDivElement>) => {
		const r = e.currentTarget.getBoundingClientRect();
		if (r.width > 0) setVolumeLevel((e.clientX - r.left) / r.width);
	};

	const badge = (
		<Badge
			icon={interactiveVolume ? (shownMuted || shownLevel <= 0.001 ? "mute" : "volume") : a.icon}
			image={a.image}
			color={color}
			size={compact ? 34 : 40}
			radius={12}
		/>
	);

	return (
		<div
			className={cn(
				"relative flex min-h-12 items-center gap-3 rounded-[14px] px-1 py-1",
				compact && "gap-3 px-2",
				clickable && "cursor-pointer hover:bg-white/5",
			)}
			onClick={(e) => {
				if (!clickable) return;
				e.stopPropagation();
				open(a);
			}}
		>
			{interactiveVolume ? (
				<button
					type="button"
					data-no-drag
					className="flex-none rounded-full transition-transform hover:brightness-110 active:scale-94"
					title={t(shownMuted ? "music.unmute" : "music.mute", { name: t("music.computer") })}
					aria-label={t(shownMuted ? "music.unmute" : "music.mute", { name: t("music.computer") })}
					onClick={(e) => {
						e.stopPropagation();
						applyVolume({ muted: !shownMuted });
					}}
				>
					{badge}
				</button>
			) : (
				badge
			)}
			<div className="flex min-w-0 flex-1 flex-col gap-0.5">
				{a.caption && <span className="text-[11.5px] font-semibold text-text-faint">{a.caption}</span>}
				<div className="flex min-w-0 items-center gap-2">
					<span className={cn("truncate text-[15px] font-[650]", compact && "text-[13.5px]")}>{a.title || " "}</span>
					{a.badge && (
						<span
							className="flex-none rounded-md px-1.5 py-px text-[11px] font-bold leading-tight"
							style={{
								color,
								background: `color-mix(in srgb, ${color} 18%, transparent)`,
							}}
						>
							{a.badge}
						</span>
					)}
				</div>
				{a.subtitle && (
					<span className={cn("line-clamp-2 text-[13px]/[1.35] text-text-dim", compact && "line-clamp-1 text-[12px]")}>
						{a.subtitle}
					</span>
				)}
				{interactiveVolume ? (
					<div className="mt-1.5 flex items-center gap-2.5" data-no-drag onClick={(e) => e.stopPropagation()}>
						<div
							role="slider"
							tabIndex={0}
							aria-label={t("music.volume", { name: t("music.computer") })}
							aria-valuemin={0}
							aria-valuemax={100}
							aria-valuenow={volumePercent}
							data-volume-slider
							className="group/vol flex h-5 flex-1 cursor-pointer touch-none items-center outline-none"
							onPointerDown={(e) => {
								e.stopPropagation();
								e.currentTarget.setPointerCapture(e.pointerId);
								setDragging(true);
								island.keepOpen(true, "volume");
								slideVolume(e);
							}}
							onPointerMove={(e) => {
								if (e.currentTarget.hasPointerCapture(e.pointerId)) slideVolume(e);
							}}
							onLostPointerCapture={() => {
								setDragging(false);
								island.keepOpen(false, "volume");
							}}
							onKeyDown={(e) => {
								const step = {
									ArrowRight: VOLUME_KEY_STEP,
									ArrowUp: VOLUME_KEY_STEP,
									ArrowLeft: -VOLUME_KEY_STEP,
									ArrowDown: -VOLUME_KEY_STEP,
								}[e.key];
								if (step === undefined) return;
								e.preventDefault();
								setVolumeLevel(shownLevel + step);
							}}
						>
							<div
								className={cn(
									"relative h-1.5 flex-1 overflow-hidden rounded-full bg-white/14 transition-[height] duration-150 group-hover/vol:h-2 group-focus-visible/vol:h-2",
									dragging && "h-2",
								)}
							>
								<motion.div
									className={cn("absolute inset-0 origin-left rounded-[inherit]", shownMuted && "opacity-45")}
									style={{ background: color }}
									initial={false}
									animate={{ scaleX: Math.min(1, Math.max(0, shownLevel)) }}
									transition={dragging ? { duration: 0.04 } : { type: "spring", stiffness: 320, damping: 30 }}
								/>
							</div>
						</div>
						<span className="min-w-8.5 text-right text-[12px] font-semibold text-text-dim tabular-nums">
							{volumePercent}%
						</span>
					</div>
				) : (
					a.progress != null &&
					!useRing && (
						<div className="mt-2 flex items-center gap-2.5">
							<div className="relative h-1.25 flex-1 overflow-hidden rounded-full bg-white/14">
								<motion.div
									className="absolute inset-0 origin-left rounded-[inherit]"
									style={{ background: color }}
									initial={false}
									animate={{ scaleX: Math.min(1, Math.max(0, a.progress)) }}
									transition={{ type: "spring", stiffness: 260, damping: 30 }}
								/>
							</div>
							<span className="text-[12px] font-semibold text-text-dim tabular-nums">
								{Math.round(a.progress * 100)}%
							</span>
						</div>
					)
				)}
			</div>
			{(useRing || metric || tag) && (
				<div className="flex flex-none items-center gap-2.5">
					{(metric || tag) && (
						<div className="flex flex-col items-end text-right">
							{metric && (
								<span
									className={cn(
										"font-light tracking-tight text-text tabular-nums",
										compact ? "text-[18px]" : "text-[26px]/7",
									)}
								>
									{metric}
								</span>
							)}
							{tag && (
								<span className="font-[Cascadia_Code,Consolas,monospace] text-[11px] text-text-faint">{tag}</span>
							)}
						</div>
					)}
					{useRing && a.progress != null && <BatteryRing progress={a.progress} color={color} />}
				</div>
			)}
			{!compact && a.expiresAt == null && (
				<button
					type="button"
					className="size-5.5 flex-none rounded-full text-[15px] leading-none text-text-faint hover:bg-white/8 hover:text-text"
					title="×"
					onClick={(e) => {
						e.stopPropagation();
						providerAction(ACTIVITIES_PROVIDER, "remove", a.id);
					}}
				>
					×
				</button>
			)}
		</div>
	);
}
