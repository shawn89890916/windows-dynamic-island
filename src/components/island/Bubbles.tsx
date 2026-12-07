import { AnimatePresence, motion, type Transition } from "motion/react";
import { type ReactNode, useEffect, useRef } from "react";
import type { Appearance } from "../../core/appearance";
import { useT } from "../../core/i18n";
import type { SplitIslandStyle } from "../../core/settings";
import type { ModuleEntry, SplitDetail } from "../../core/types";
import { Marquee } from "../Marquee";
import { cornerRadius, fitSideIslandIcon, SIDE_ICON_BASE_SIZE, type sideIslandLayout } from "./geometry";
import { NotchEars } from "./NotchEars";
import { AttachedNotchRim, Rim } from "./Rim";

const MAX_AMBIENT_BUBBLES = 3;
const MINI_RING_R = 11.5;
const MINI_RING_C = 2 * Math.PI * MINI_RING_R;
const ORB_RING_R = 15;
const ORB_RING_C = 2 * Math.PI * ORB_RING_R;

interface BubbleProps {
	transition: Transition;
	/** The rim drawn around each bubble (Windows Island style). */
	rim: ReactNode;
	splitStyle: SplitIslandStyle;
	onOpen: (moduleId: string) => void;
	hoverEnabled?: boolean;
}

function useMeasureWidth(onWidthChange?: (width: number) => void, active = true) {
	const ref = useRef<HTMLDivElement>(null);
	const lastWidth = useRef(-1);

	useEffect(() => {
		if (!onWidthChange) return;
		const el = ref.current;
		if (!el || !active) {
			if (lastWidth.current !== 0) {
				lastWidth.current = 0;
				onWidthChange(0);
			}
			return;
		}
		const report = () => {
			const w = Math.round(el.getBoundingClientRect().width);
			if (w !== lastWidth.current) {
				lastWidth.current = w;
				onWidthChange(w);
			}
		};
		report();
		if (typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(report);
		observer.observe(el);
		return () => observer.disconnect();
	}, [active, onWidthChange]);

	return ref;
}

function DetailSplitPill({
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

	return (
		<span
			className="relative flex h-full w-full min-w-0 items-center gap-2 overflow-hidden rounded-[inherit]"
			style={{
				paddingLeft: 7 * compactScale,
				paddingRight: 11 * compactScale,
				gap: 7 * compactScale,
			}}
		>
			<span
				className="relative grid shrink-0 place-items-center rounded-full"
				style={{
					width: 24 * compactScale,
					height: 24 * compactScale,
					backgroundColor: `${accent}22`,
					color: accent,
				}}
			>
				{progress !== null && (
					<svg className="pointer-events-none absolute inset-0 size-full -rotate-90" viewBox="0 0 28 28" aria-hidden>
						<circle cx="14" cy="14" r={MINI_RING_R} className="fill-none stroke-[2] stroke-white/12" />
						<circle
							cx="14"
							cy="14"
							r={MINI_RING_R}
							className="fill-none stroke-[2] [stroke-linecap:round] transition-[stroke-dasharray] duration-500 ease-[ease]"
							stroke={accent}
							strokeDasharray={`${(progress / 100) * MINI_RING_C} ${MINI_RING_C}`}
						/>
					</svg>
				)}
				<span
					className="relative grid place-items-center"
					style={{ transform: compactScale !== 1 ? `scale(${compactScale})` : undefined }}
				>
					{detail.icon ?? fallbackIcon}
				</span>
				{detail.pulse && (
					<span
						className="absolute -top-0.5 -right-0.5 size-1.75 rounded-full animate-pulse shadow-[0_0_0_2px_var(--island)]"
						style={{ backgroundColor: accent }}
					/>
				)}
			</span>

			<span className="flex min-w-0 flex-1 flex-col text-left leading-none">
				<span
					className="truncate font-semibold text-text tabular-nums"
					style={{ fontSize: Math.max(9.5, 11.5 * compactScale), lineHeight: 1.15 }}
				>
					{detail.value}
				</span>
				{(detail.sub || detail.label) && (
					<span
						className="truncate text-text-dim"
						style={{ fontSize: Math.max(8, 9.5 * compactScale), lineHeight: 1.15 }}
					>
						{detail.label && detail.sub ? (
							<>
								{detail.label} · {detail.sub}
							</>
						) : (
							(detail.sub ?? detail.label)
						)}
					</span>
				)}
			</span>

			{progress !== null && (
				<span
					className="pointer-events-none absolute inset-x-3 bottom-0 overflow-hidden rounded-full bg-white/10"
					style={{ height: Math.max(1.2, 1.5 * compactScale) }}
				>
					<span
						className="block h-full rounded-full transition-[width] duration-400 ease-[ease]"
						style={{ width: `${progress}%`, backgroundColor: accent }}
					/>
				</span>
			)}
		</span>
	);
}

function MinimalSynthesizedOrb({
	detail,
	fallbackIcon,
	fallbackAccent,
}: {
	detail: SplitDetail;
	fallbackIcon: ReactNode;
	fallbackAccent?: string;
}) {
	const accent = detail.accent ?? fallbackAccent ?? "#a0a4ff";
	const progress =
		typeof detail.progress === "number" && Number.isFinite(detail.progress)
			? Math.min(100, Math.max(0, detail.progress))
			: null;
	const shortText = typeof detail.value === "string" && detail.value.trim().length <= 5 ? detail.value.trim() : null;

	return (
		<span className="relative grid size-8.5 place-items-center" style={{ color: accent }}>
			{progress !== null && (
				<svg className="pointer-events-none absolute inset-0 -rotate-90" viewBox="0 0 36 36" aria-hidden>
					<circle cx="18" cy="18" r={ORB_RING_R} className="fill-none stroke-[2.5] stroke-white/12" />
					<circle
						cx="18"
						cy="18"
						r={ORB_RING_R}
						className="fill-none stroke-[2.5] [stroke-linecap:round] transition-[stroke-dasharray] duration-500 ease-[ease]"
						stroke={accent}
						strokeDasharray={`${(progress / 100) * ORB_RING_C} ${ORB_RING_C}`}
					/>
				</svg>
			)}
			{shortText ? (
				<span className="text-[10px] font-[750] tracking-[-0.03em] tabular-nums">{shortText}</span>
			) : (
				<span className="grid place-items-center">{detail.icon ?? fallbackIcon}</span>
			)}
			{detail.pulse && (
				<span
					className="absolute right-0.5 bottom-0.5 size-1.75 rounded-full animate-pulse shadow-[0_0_0_2px_var(--island)]"
					style={{ backgroundColor: accent }}
				/>
			)}
		</span>
	);
}

/** Modules with an `ambient` glyph, as bubbles left of the island (capped at 3). */
export function AmbientBubbles({
	entries,
	excludeIds,
	visible,
	shrunk,
	size = 1,
	offsetExtra = 0,
	hoverEnabled = true,
	onWidthChange,
	...bubble
}: BubbleProps & {
	entries: ModuleEntry[];
	excludeIds?: (string | undefined)[];
	visible: boolean;
	shrunk: boolean;
	size?: number;
	offsetExtra?: number;
	onWidthChange?: (width: number) => void;
}) {
	const t = useT();
	const excluded = new Set(excludeIds?.filter(Boolean));
	const ambientEntries = entries
		.filter((e) => e.view.ambient && !excluded.has(e.module.id))
		.sort((a, b) => b.view.priority - a.view.priority)
		.slice(0, MAX_AMBIENT_BUBBLES);
	const hasAny = visible && ambientEntries.length > 0;
	const ref = useMeasureWidth(onWidthChange, hasAny);

	return (
		<div
			ref={ref}
			data-island-ambient-bubbles
			className="pointer-events-none absolute top-0 right-[calc(100%+10px)] flex flex-row-reverse"
			style={{ gap: 8 * size, right: `calc(100% + ${10 * size + offsetExtra}px)` }}
		>
			<AnimatePresence>
				{visible &&
					ambientEntries.map(({ module, view }) => {
						const detail = bubble.splitStyle === "detail" ? view.split?.detail : undefined;
						const isDetail = Boolean(detail);
						return (
							<motion.button
								key={module.id}
								type="button"
								title={t(module.title)}
								aria-label={t(module.title)}
								data-no-drag
								data-hit
								data-island-bubble-backdrop
								className="pointer-events-auto relative grid flex-none origin-top cursor-pointer place-items-center rounded-full bg-black"
								style={{
									height: 38 * size,
									width: isDetail ? undefined : 38 * size,
									minWidth: isDetail ? 92 * size : undefined,
									maxWidth: isDetail ? 164 * size : undefined,
									boxShadow: bubbleShadow(size),
								}}
								initial={{ opacity: 0, scale: 0.45, x: 40 }}
								animate={{
									opacity: 1,
									scale: shrunk ? 0.84 : 1,
									x: 0,
									transition: { ...bubble.transition, delay: 0.04 },
								}}
								exit={{
									opacity: 0,
									scale: 0.38,
									x: 36,
									transition: { type: "spring", stiffness: 580, damping: 32, mass: 0.65 },
								}}
								transition={bubble.transition}
								onPointerEnter={hoverEnabled ? () => bubble.onOpen(module.id) : undefined}
								onClick={(event) => {
									event.stopPropagation();
									bubble.onOpen(module.id);
								}}
							>
								{detail ? (
									<DetailSplitPill
										detail={detail}
										fallbackIcon={view.icon}
										fallbackAccent={view.accent}
										compactScale={size}
									/>
								) : (
									(view.split?.minimal ?? view.ambient)
								)}
								{bubble.rim}
							</motion.button>
						);
					})}
			</AnimatePresence>
		</div>
	);
}

function bubbleShadow(scale: number, notch = false) {
	return `0 ${12 * scale}px ${28 * scale}px -${10 * scale}px rgba(0,0,0,.85)${notch ? "" : `, 0 0 0 ${scale}px rgba(255,255,255,.08)`}`;
}

/** The layout also feeds the overlay and native hit boxes. Coordinates are relative to the main island's edge. */
export function SideBubbles({
	row,
	side = "right",
	labeled,
	look,
	tint,
	status,
	statusId,
	statusLabel,
	swipeEnabled,
	hoverEnabled = true,
	splitStyle,
	transition,
	onOpen,
}: Omit<BubbleProps, "rim"> & {
	row: ReturnType<typeof sideIslandLayout<ModuleEntry>>;
	side?: "left" | "right";
	labeled: boolean;
	look: Appearance;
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
								? t("settings.mainTaskCount.overflow", { count: row.overflow })
								: rect.label;
					const hasLabel = labeled && role === "task";
					const secondaryContent = role === "task" ? item?.view.compact?.secondary : undefined;
					const splitDetail =
						role === "task" && !secondaryContent && splitStyle === "detail" ? item?.view.split?.detail : undefined;
					const splitMinimal =
						role === "task" && !secondaryContent && !splitDetail && !hasLabel ? item?.view.split?.minimal : undefined;
					const synthesizedMinimal =
						role === "task" && !secondaryContent && !splitDetail && !splitMinimal && !hasLabel
							? item?.view.split?.detail
							: undefined;
					const notch = shape === "notch";
					const scale = Math.min(row.size.scale, height / 38);
					// Fit against the final capsule bounds on both axes, with an inner
					// safety inset. A percentage-derived icon size could still meet the
					// clip edge after the rendered capsule height was constrained.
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
							style={cornerRadius(
								{ width, height, ear, earHeight, radius: radius ?? 0, radiusY: radiusY ?? 0 },
								!notch,
							)}
							initial={{
								opacity: 0,
								scale: 0.4,
								x: isLeft ? 22 : -22,
								...(isLeft ? { right: rect.x } : { left: rect.x }),
								top: rect.y,
								width,
								height,
							}}
							animate={{
								opacity: 1,
								scale: 1,
								x: 0,
								...(isLeft ? { right: rect.x } : { left: rect.x }),
								top: rect.y,
								width,
								height,
								transition: { ...transition, delay: 0.04 },
							}}
							exit={{
								opacity: 0,
								scale: 0.35,
								x: isLeft ? 20 : -20,
								transition: { type: "spring", stiffness: 580, damping: 32, mass: 0.65 },
							}}
							transition={transition}
							whileTap={notch ? undefined : { scale: 0.94 }}
							onPointerEnter={!swipeEnabled && hoverEnabled && id ? () => onOpen(id) : undefined}
							onClick={(event) => {
								event.stopPropagation();
								if (id) onOpen(id);
							}}
						>
							{notch && <NotchEars ear={ear} earHeight={earHeight} tint={tint} transition={transition} />}
							<span
								data-island-bubble-backdrop
								className="pointer-events-none absolute inset-0 -z-1 rounded-[inherit]"
								style={{
									background: role === "status" ? "rgb(0 0 0 / 75%)" : tint,
									boxShadow: bubbleShadow(scale, notch),
								}}
							/>
							{notch ? (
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
								<Rim look={look} thicknessScale={scale} />
							)}
							{role === "status" ? (
								status
							) : role === "overflow" ? (
								<span className="font-semibold" style={{ fontSize: 12 * scale }}>
									+{row.overflow}
								</span>
							) : splitDetail ? (
								<DetailSplitPill
									detail={splitDetail}
									fallbackIcon={item?.view.compact?.icon ?? item?.view.icon}
									fallbackAccent={item?.view.accent}
									compactScale={scale}
								/>
							) : splitMinimal ? (
								<span
									className="grid place-items-center"
									style={{ transform: scale !== 1 ? `scale(${scale})` : undefined }}
								>
									{splitMinimal}
								</span>
							) : synthesizedMinimal ? (
								<span
									className="grid place-items-center"
									style={{ transform: scale !== 1 ? `scale(${scale})` : undefined }}
								>
									<MinimalSynthesizedOrb
										detail={synthesizedMinimal}
										fallbackIcon={item?.view.compact?.icon ?? item?.view.icon}
										fallbackAccent={item?.view.accent}
									/>
								</span>
							) : (
								<span
									className={
										hasLabel || secondaryContent
											? "flex w-full min-w-0 items-center justify-center overflow-hidden"
											: "grid place-items-center"
									}
									style={{
										paddingInline: hasLabel && !secondaryContent ? 10 * row.size.widthScale : 0,
										gap: 7 * row.size.widthScale,
									}}
								>
									{secondaryContent ? (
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
												className="pointer-events-none absolute top-1/2 left-1/2 grid place-items-center [&_img]:size-full [&_svg]:size-full"
												style={{
													width: SIDE_ICON_BASE_SIZE,
													height: SIDE_ICON_BASE_SIZE,
													transform: `translate(-50%, -50%) scale(${iconFit.scale})`,
													transformOrigin: "center",
												}}
											>
												{item?.view.compact?.icon ?? item?.view.icon}
											</span>
										</span>
									)}
									{hasLabel &&
										!secondaryContent &&
										(item?.module.id === "com.island.schedule-assistant" ? (
											<span className="min-w-0 flex-1" style={{ fontSize: 11 * scale }}>
												<Marquee text={label ?? ""} className="min-w-0 text-left leading-none" />
											</span>
										) : (
											<span className="min-w-0 truncate text-left leading-none" style={{ fontSize: 11 * scale }}>
												{label}
											</span>
										))}
								</span>
							)}
						</motion.button>
					);
				})}
			</AnimatePresence>
		</div>
	);
}
