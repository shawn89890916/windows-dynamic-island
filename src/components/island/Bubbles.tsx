import { AnimatePresence, motion, type Transition } from "motion/react";
import { Fragment, type ReactNode } from "react";
import type { Appearance } from "../../core/appearance";
import { useT } from "../../core/i18n";
import { type IslandOpenSource, pointerOpenSource } from "../../core/islandTouchDismiss";
import type { ModuleEntry, SplitDetail } from "../../core/types";
import { Marquee } from "../Marquee";
import {
	type ambientLayout,
	cornerRadius,
	fitSideIslandIcon,
	SIDE_ICON_BASE_SIZE,
	type sideIslandLayout,
} from "./geometry";
import { IslandIcon } from "./IslandIcon";
import { NotchEars } from "./NotchEars";
import { AttachedNotchRim, Rim } from "./Rim";
import { surfacePaint, surfaceTint } from "./Surface";

const MAX_AMBIENT_BUBBLES = 2;
const PILL_RING_R = 9.5;
const PILL_RING_C = 2 * Math.PI * PILL_RING_R;

interface BubbleProps {
	transition: Transition;
	look: Appearance;
	showRim: boolean;
	onOpen: (moduleId: string, source?: IslandOpenSource) => void;
	onSelect?: (moduleId: string) => void;
	hoverEnabled?: boolean;
}

/**
 * Single-line high-contrast side pill styled after Apple's Dynamic Island promo (`⭕ 24:14 •`):
 * clean leading ring or icon, single tabular value, optional standalone trailing live dot.
 */
function SidePill({
	detail,
	fallbackIcon,
	fallbackAccent,
	compactScale = 1,
}: {
	detail: SplitDetail;
	fallbackIcon: ReactNode;
	fallbackAccent?: string;
	compactScale?: number;
}) {
	const accent = detail.accent ?? fallbackAccent ?? "#a0a4ff";
	const progress =
		typeof detail.progress === "number" && Number.isFinite(detail.progress)
			? Math.min(100, Math.max(0, detail.progress))
			: null;
	const visualSize = 22 * compactScale;

	return (
		<span
			className="absolute inset-0 flex min-w-0 items-center overflow-hidden rounded-[inherit]"
			style={{
				paddingLeft: 9 * compactScale,
				paddingRight: (detail.pulse ? 11 : 13) * compactScale,
				gap: 8 * compactScale,
			}}
		>
			<span
				className="relative grid shrink-0 place-items-center"
				style={{
					width: visualSize,
					height: visualSize,
					color: accent,
				}}
			>
				{progress !== null ? (
					<>
						<svg className="pointer-events-none absolute inset-0 size-full -rotate-90" viewBox="0 0 24 24" aria-hidden>
							<circle cx="12" cy="12" r={PILL_RING_R} className="fill-none stroke-[2.2] stroke-white/14" />
							<circle
								cx="12"
								cy="12"
								r={PILL_RING_R}
								className="fill-none stroke-[2.2] [stroke-linecap:round] transition-[stroke-dasharray] duration-500 ease-[ease]"
								stroke={accent}
								strokeDasharray={`${(progress / 100) * PILL_RING_C} ${PILL_RING_C}`}
							/>
						</svg>
						{detail.icon && (
							<span
								className="absolute top-1/2 left-1/2 grid size-max place-items-center opacity-85"
								style={{ transform: `translate(-50%, -50%) scale(${0.72 * compactScale})` }}
							>
								<IslandIcon>{detail.icon}</IslandIcon>
							</span>
						)}
					</>
				) : (
					<span
						className="absolute top-1/2 left-1/2 grid size-max place-items-center"
						style={{ transform: `translate(-50%, -50%) scale(${compactScale})` }}
					>
						<IslandIcon>{detail.icon ?? fallbackIcon}</IslandIcon>
					</span>
				)}
			</span>

			<span
				className="min-w-0 flex-1 truncate text-left font-semibold tracking-[-0.01em] text-white tabular-nums"
				style={{ fontSize: 13.5 * compactScale, lineHeight: 1 }}
			>
				{detail.marquee && typeof detail.value === "string" ? <Marquee text={detail.value} /> : detail.value}
			</span>

			{detail.pulse && (
				<span
					className="shrink-0 rounded-full animate-pulse"
					style={{
						width: Math.max(4, 5 * compactScale),
						height: Math.max(4, 5 * compactScale),
						backgroundColor: accent,
					}}
				/>
			)}
		</span>
	);
}

/** Opt-in system bubbles (`Monitor` / `GitHub`) on the island's left (capped at 2). */
export function AmbientBubbles({
	entries,
	excludeIds,
	visible,
	layout,
	embedded = false,
	hoverEnabled = true,
	...bubble
}: BubbleProps & {
	entries: ModuleEntry[];
	excludeIds?: (string | undefined)[];
	visible: boolean;
	layout: ReturnType<typeof ambientLayout>;
	embedded?: boolean;
}) {
	const t = useT();
	const { diameter, gap, offset, notch, ear } = layout;
	const shoulder = `${(ear / diameter) * 100}%` as const;
	const excluded = new Set(excludeIds?.filter(Boolean));
	const ambientEntries = entries
		.filter((e) => e.view.ambient && !excluded.has(e.module.id))
		.sort((a, b) => b.view.priority - a.view.priority)
		.slice(0, MAX_AMBIENT_BUBBLES);

	return (
		<motion.div
			data-island-ambient-bubbles
			className="pointer-events-none absolute top-0 flex flex-row-reverse"
			style={{ right: embedded ? `calc(100% - ${offset + ear + diameter}px)` : "100%" }}
			initial={false}
			animate={{ height: visible ? diameter : 0 }}
			transition={bubble.transition}
		>
			{/* Newly attached ears need their clearance on the first frame. Only remount the spacer, never the button. */}
			<motion.span
				key={notch ? "attached" : "floating"}
				aria-hidden
				className="flex-none"
				initial={false}
				animate={{ width: offset }}
				transition={bubble.transition}
			/>
			<AnimatePresence>
				{visible &&
					ambientEntries.map(({ module, view }, index) => (
						<Fragment key={module.id}>
							{index > 0 && <span aria-hidden className="h-full flex-none" style={{ aspectRatio: gap / diameter }} />}
							<motion.button
								type="button"
								title={t(module.title)}
								aria-label={t(module.title)}
								data-no-drag
								data-hit
								data-hit-tight
								data-hit-module={module.id}
								data-island-bubble-backdrop
								className="pointer-events-auto relative grid h-full aspect-square min-w-0 flex-none cursor-pointer place-items-center"
								style={{
									...surfacePaint(bubble.look.blurEffect, false, false),

									borderRadius: notch ? "0 0 50% 50%" : "50%",
									transformOrigin: notch ? "top" : "center",
								}}
								initial={{ opacity: 0, scale: 0.72 }}
								animate={{
									opacity: 1,
									scale: 1,
									transition: { type: "spring", stiffness: 420, damping: 32, mass: 0.8, delay: 0.12 },
								}}
								exit={{
									opacity: 0,
									scale: 0.65,
									transition: { duration: 0.08, ease: "easeIn" },
								}}
								transition={bubble.transition}
								onPointerEnter={(event) => {
									if (hoverEnabled && event.pointerType === "mouse") bubble.onOpen(module.id);
								}}
								onClick={(event) => {
									event.stopPropagation();
									bubble.onOpen(module.id, pointerOpenSource((event.nativeEvent as PointerEvent).pointerType));
								}}
							>
								{notch && (
									<NotchEars
										ear={shoulder}
										earHeight={shoulder}
										tint={surfaceTint(bubble.look.blurEffect)}
										transition={bubble.transition}
									/>
								)}
								{view.ambient}
								{bubble.showRim &&
									(notch ? (
										<AttachedNotchRim
											relative
											look={bubble.look}
											width={diameter}
											height={diameter}
											ear={ear}
											earHeight={ear}
											radius={diameter / 2}
											radiusY={diameter / 2}
											thicknessScale={diameter / 38}
										/>
									) : (
										<Rim look={bubble.look} thicknessScale={0.75} />
									))}
							</motion.button>
						</Fragment>
					))}
			</AnimatePresence>
		</motion.div>
	);
}

/** Detached side-island pills on the left or right edge of the main island. Coordinates are relative to the shell's edge. */
export function SideBubbles({
	row,
	side = "right",
	look,
	showRim,
	tint,
	status,
	statusId,
	statusLabel,
	swipeEnabled,
	hoverEnabled = true,
	transition,
	onOpen,
	onSelect,
}: BubbleProps & {
	row: ReturnType<typeof sideIslandLayout<ModuleEntry>>;
	side?: "left" | "right";
	tint: string;
	status?: ReactNode;
	statusId?: string;
	statusLabel?: string;
	swipeEnabled?: boolean;
	hoverEnabled?: boolean;
}) {
	const t = useT();
	const isLeft = side === "left";
	return (
		<div
			className={
				isLeft
					? "pointer-events-none absolute inset-y-0 right-full"
					: "pointer-events-none absolute inset-y-0 left-full"
			}
			data-island-side-bubbles
			data-island-side={side}
		>
			<AnimatePresence initial={false}>
				{row.rects.map((rect) => {
					const { item, role, shape, width, height, ear, earHeight, radius, radiusY } = rect;
					const id = role === "status" ? statusId : item?.module.id;
					const label =
						role === "status"
							? statusLabel
							: role === "overflow"
								? t("settings.taskCount.overflow", { count: row.overflow })
								: rect.label;
					const secondaryContent = role === "task" ? item?.view.compact?.secondary : undefined;
					const splitDetail = role === "task" && !secondaryContent ? item?.view.split : undefined;
					const notch = shape === "notch";
					const scale = Math.min(row.size.scale, height / 38);
					const iconWidth = Math.min(width * 0.52, 20 * row.size.scale);
					const iconHeight = height * 0.58;
					const iconFit = fitSideIslandIcon(
						iconWidth,
						iconHeight,
						SIDE_ICON_BASE_SIZE,
						Math.min(0.6, Math.min(iconWidth, iconHeight) * 0.035),
					);
					const secondaryScale = Math.min(1, width / 84, height / 38);
					return (
						<motion.button
							key={role === "task" ? id : role}
							layout
							type="button"
							aria-label={label}
							title={label}
							data-no-drag
							data-hit
							data-hit-module={id}
							data-hit-tight
							data-island-secondary-bubble
							data-swipe-task={swipeEnabled && role === "task" ? id : undefined}
							className="pointer-events-auto absolute isolate grid origin-top cursor-pointer select-none place-items-center"
							style={{
								...(isLeft ? { right: rect.x } : { left: rect.x }),
								top: rect.y,
								width,
								height,
								...cornerRadius({ width, height, ear, earHeight, radius: radius ?? 0, radiusY: radiusY ?? 0 }, !notch),
							}}
							initial={{
								opacity: 0,
								scale: 0.72,
								x: isLeft ? 22 : -22,
							}}
							animate={{
								opacity: 1,
								scale: 1,
								x: 0,
								transition: { type: "spring", stiffness: 420, damping: 32, mass: 0.8, delay: 0.12 },
							}}
							exit={{
								opacity: 0,
								scale: 0.65,
								x: isLeft ? 16 : -16,
								transition: { duration: 0.08, ease: "easeIn" },
							}}
							transition={transition}
							whileTap={notch ? undefined : { scale: 0.94 }}
							onPointerEnter={(event) => {
								if (!swipeEnabled && hoverEnabled && id && event.pointerType === "mouse") onOpen(id);
							}}
							onClick={(event) => {
								event.stopPropagation();
								if (id) {
									if (role === "task") onSelect?.(id);
									onOpen(id, pointerOpenSource((event.nativeEvent as PointerEvent).pointerType));
								}
							}}
						>
							{notch && <NotchEars ear={ear} earHeight={earHeight} tint={tint} transition={transition} />}
							<span
								data-island-bubble-backdrop
								className="pointer-events-none absolute inset-0 -z-1 rounded-[inherit]"
								style={surfacePaint(look.blurEffect, false, false)}
							/>
							{showRim &&
								(notch ? (
									<AttachedNotchRim
										look={look}
										width={width}
										height={height}
										ear={ear}
										earHeight={earHeight}
										radius={radius ?? 0}
										radiusY={radiusY ?? 0}
										thicknessScale={scale}
									/>
								) : (
									<Rim look={look} thicknessScale={0.75} />
								))}
							{role === "status" ? (
								status
							) : role === "overflow" ? (
								<span className="font-semibold" style={{ fontSize: 12 * scale }}>
									+{row.overflow}
								</span>
							) : splitDetail ? (
								<SidePill
									detail={splitDetail}
									fallbackIcon=<IslandIcon>{item?.view.compact?.icon ?? item?.view.icon}</IslandIcon>
									fallbackAccent={item?.view.accent}
									compactScale={Math.min(scale, width / 52)}
								/>
							) : secondaryContent ? (
								<span
									className="pointer-events-none relative grid shrink-0 place-items-center overflow-hidden"
									style={{ width, height }}
								>
									<span
										className="absolute top-1/2 left-1/2 flex min-w-max items-center justify-center"
										style={{ transform: `translate(-50%, -50%) scale(${secondaryScale})` }}
									>
										{secondaryContent}
									</span>
								</span>
							) : (
								<span
									data-side-island-icon-viewport
									className="relative block shrink-0 overflow-hidden"
									style={{ width: iconFit.viewportSize, height: iconFit.viewportSize }}
								>
									<span
										className="pointer-events-none absolute top-1/2 left-1/2 grid place-items-center"
										style={{
											width: SIDE_ICON_BASE_SIZE,
											height: SIDE_ICON_BASE_SIZE,
											transform: `translate(-50%, -50%) scale(${iconFit.scale})`,
											transformOrigin: "center",
										}}
									>
										<IslandIcon>{item?.view.compact?.icon ?? item?.view.icon}</IslandIcon>
									</span>
								</span>
							)}
						</motion.button>
					);
				})}
			</AnimatePresence>
		</div>
	);
}
