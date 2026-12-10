import { EyeIcon, LayoutGridIcon, SettingsIcon } from "lucide-react";
import { LayoutGroup, motion, Reorder, type Transition, useReducedMotion } from "motion/react";
import { type PointerEvent, type ReactNode, useCallback, useEffect, useId, useLayoutEffect, useRef } from "react";
import { tv } from "tailwind-variants";
import { command } from "../../core/bridge";
import { useT } from "../../core/i18n";
import type { TabNavigationOptions } from "../../core/island";
import { generalSettings, useSetting } from "../../core/settings";
import type { ModuleEntry } from "../../core/types";
import { LAUNCHER } from "../../core/useIslandController";
import { IslandIcon } from "./IslandIcon";

const tabs = tv({
	slots: {
		base: "mb-2.5 flex max-w-full shrink-0 items-center gap-1",
		scroll: "flex min-w-0 flex-1 items-center gap-1 overflow-x-auto overflow-y-hidden no-scrollbar",
		tab: "relative flex size-8 shrink-0 items-center justify-center rounded-full text-text-dim outline-none transition-colors duration-200 hover:text-text focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white",
		pill: "absolute inset-0 rounded-[inherit] bg-white/10",
		dot: "absolute top-0.75 right-0.75 size-1.25 rounded-full bg-ok",
		extra: "flex shrink-0 items-center gap-1.5",
		actions: "flex shrink-0 items-center gap-1",
		gear: "grid size-8 shrink-0 place-items-center rounded-full text-text-dim transition-colors duration-200 hover:bg-white/8 hover:text-text focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white",
	},
	variants: {
		active: { true: { tab: "text-text" } },
		/** The launcher's grid button, pushed right with the gear. */
		launcher: { true: { tab: "shrink-0 justify-center p-0" } },
		iconsOnly: {
			true: {
				tab: "shrink-0 justify-center p-0 opacity-75 transition-opacity hover:opacity-100",
			},
		},
		bottom: {
			true: { base: "m-0 mt-2", extra: "ml-1.5" },
		},
	},
	compoundVariants: [{ iconsOnly: true, active: true, class: { tab: "opacity-100" } }],
});

export function Tabs({
	entries,
	current,
	onSelect,
	onReorder,
	iconsOnly,
	bottom,
	transition,
	navigation,
	extra,
	status,
	restoreHidden,
}: {
	entries: ModuleEntry[];
	current: string | null;
	onSelect: (id: string, fromHover?: boolean) => void;
	onReorder?: (ids: string[]) => void;
	iconsOnly: boolean;
	/** Below the content (Windows Island). */
	bottom: boolean;
	transition: Transition;
	navigation: TabNavigationOptions | null;
	/** The open module's `tabBarExtra`, shown next to the gear. */
	extra?: ReactNode;
	status?: ReactNode;
	restoreHidden?: () => void;
}) {
	const t = useT();
	const s = tabs({ iconsOnly, bottom });
	const groupId = useId();
	const reducedMotion = useReducedMotion();
	const hoverDelayMs = useSetting(generalSettings.switchPanelsOnHover) ? navigation?.hoverDelayMs : undefined;
	const timer = useRef<number | undefined>(undefined);
	const pending = useRef<string | null>(null);
	const dragging = useRef(false);
	const suppressClick = useRef(false);
	const scrollRef = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		const track = scrollRef.current;
		if (!track || !current) return;
		const revealSelected = () => {
			const selected = track.querySelector('[aria-pressed="true"]');
			if (!selected || !track.clientWidth || dragging.current) return;
			const frame = track.getBoundingClientRect();
			if (!frame.width) return;
			const item = selected.getBoundingClientRect();
			const delta = item.left < frame.left ? item.left - frame.left : Math.max(0, item.right - frame.right);
			if (Math.abs(delta) > 0.5) track.scrollLeft += (delta * track.clientWidth) / frame.width;
		};
		revealSelected();
		const observer = new ResizeObserver(revealSelected);
		observer.observe(track);
		return () => observer.disconnect();
	}, [current]);
	const latest = useRef({ current, entries, onSelect, hoverDelayMs });
	latest.current = { current, entries, onSelect, hoverDelayMs };
	const cancelHover = useCallback(() => {
		window.clearTimeout(timer.current);
		pending.current = null;
	}, []);
	useEffect(() => {
		if (hoverDelayMs !== undefined) return cancelHover;
	}, [hoverDelayMs, cancelHover]);
	const select = (id: string) => {
		cancelHover();
		if (dragging.current || suppressClick.current) return;
		onSelect(id);
	};
	// 只从实际指针移动开始计时，避免面板变宽时图标经过静止鼠标而连锁切换。
	const hover = (id: string, event: PointerEvent) => {
		// A mouse release outside the click-through window may never reach the WebView.
		if (
			hoverDelayMs === undefined ||
			event.pointerType !== "mouse" ||
			event.buttons ||
			dragging.current ||
			id === current
		) {
			return cancelHover();
		}
		if (pending.current === id) return;
		cancelHover();
		pending.current = id;
		timer.current = window.setTimeout(() => {
			pending.current = null;
			const next = latest.current;
			if (next.hoverDelayMs !== hoverDelayMs || dragging.current || next.current === id) return;
			if (id !== LAUNCHER && !next.entries.some((entry) => entry.module.id === id)) return;
			next.onSelect(id, true);
		}, hoverDelayMs);
	};
	const pill = (
		<motion.span
			layoutId="tab-pill"
			className={`${s.pill()} pointer-events-none`}
			transition={
				reducedMotion
					? { duration: 0 }
					: navigation
						? { type: "spring", visualDuration: navigation.slideDurationMs / 1000, bounce: 0.08 }
						: transition
			}
		/>
	);
	const renderTab = ({ module, view }: ModuleEntry, draggable = false) => {
		const selected = current === module.id;
		const className = `${s.tab({ active: selected })}${draggable ? " cursor-grab touch-none active:cursor-grabbing" : ""}`;
		return (
			<button
				type="button"
				key={module.id}
				className={className}
				aria-pressed={selected}
				title={t(module.title)}
				onPointerMove={(event) => hover(module.id, event)}
				onPointerLeave={cancelHover}
				onClick={() => select(module.id)}
			>
				{selected && pill}
				<IslandIcon>{view.icon}</IslandIcon>
				{view.active && !selected && <span className={s.dot()} />}
			</button>
		);
	};
	return (
		<LayoutGroup id={groupId}>
			<div
				className={s.base()}
				data-island-toolbar={bottom ? "bottom" : "top"}
				data-no-drag
				data-hit
				onPointerLeave={cancelHover}
				onKeyDownCapture={(event) => {
					if (event.key === "Enter" || event.key === " ") {
						cancelHover();
						suppressClick.current = false;
					}
				}}
				onPointerDownCapture={() => {
					cancelHover();
					suppressClick.current = false;
				}}
			>
				<div ref={scrollRef} className={s.scroll()} data-island-toolbar-tools>
					{iconsOnly ? (
						<Reorder.Group
							layout
							layoutRoot
							as="div"
							axis="x"
							className="flex shrink-0 items-center gap-1"
							values={entries.map((entry) => entry.module.id)}
							onReorder={(ids) => onReorder?.(ids)}
						>
							{entries.map(({ module, view }) => (
								<Reorder.Item
									as="button"
									type="button"
									key={module.id}
									value={module.id}
									className={`${s.tab({ active: current === module.id })} cursor-grab touch-none active:cursor-grabbing`}
									aria-label={t(module.title)}
									aria-pressed={current === module.id}
									title={`${t(module.title)} · ${t("layout.drag")}`}
									whileDrag={{ scale: 1.12, zIndex: 1, boxShadow: "0 8px 18px -8px rgba(0,0,0,0.65)" }}
									onPointerMove={(event) => hover(module.id, event)}
									onPointerLeave={cancelHover}
									onDragStart={() => {
										cancelHover();
										dragging.current = true;
										suppressClick.current = true;
									}}
									onDragEnd={() => {
										dragging.current = false;
									}}
									onClick={() => select(module.id)}
								>
									{current === module.id && pill}
									<IslandIcon>{view.icon}</IslandIcon>
									{view.active && current !== module.id && <span className={s.dot()} />}
								</Reorder.Item>
							))}
						</Reorder.Group>
					) : (
						entries.map((entry) => renderTab(entry))
					)}
					{/* Sliders inside: pressing them must not drag the island. */}
					{extra && (
						<div className={s.extra()} data-no-drag>
							{extra}
						</div>
					)}
					{restoreHidden && (
						<button
							type="button"
							className={s.gear()}
							title={t("settings.swipeToHide.restore")}
							aria-label={t("settings.swipeToHide.restore")}
							onClick={restoreHidden}
						>
							<IslandIcon>
								<EyeIcon />
							</IslandIcon>
						</button>
					)}
				</div>
				{status && <div className="grid size-8 shrink-0 place-items-center">{status}</div>}
				<div className={s.actions()} data-island-toolbar-actions>
					<button
						type="button"
						className={s.tab({ active: current === LAUNCHER, launcher: true })}
						title={t("layout.launcher")}
						onPointerMove={(event) => hover(LAUNCHER, event)}
						onPointerLeave={cancelHover}
						onClick={(e) => {
							e.stopPropagation();
							select(LAUNCHER);
						}}
					>
						{current === LAUNCHER && pill}
						<IslandIcon>
							<LayoutGridIcon />
						</IslandIcon>
					</button>
					<motion.button
						type="button"
						className={s.gear()}
						title={t("island.settings")}
						whileHover={{ rotate: 45 }}
						whileTap={{ scale: 0.85 }}
						transition={{ type: "spring", stiffness: 300, damping: 15 }}
						onClick={(e) => {
							e.stopPropagation();
							command("open_settings");
						}}
					>
						<IslandIcon>
							<SettingsIcon />
						</IslandIcon>
					</motion.button>
				</div>
			</div>
		</LayoutGroup>
	);
}
