import { motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAppearance } from "../core/appearance";
import { command, isTauri, useTauriEvent } from "../core/bridge";
import { cn } from "../core/cn";
import { useSyncLocale, useT } from "../core/i18n";
import { type IslandApi, IslandContext, tabNavigation } from "../core/island";
import { isIslandOverlayPlugin } from "../core/plugins/appearancePlugin";
import { useAutomaticPluginChecks } from "../core/plugins/catalog";
import { useAvailableCommunityPlugins, useInstalledPlugins } from "../core/plugins/registry";
import { ExternalPluginAppearance, PluginBackgrounds } from "../core/plugins/runtime";
import { islandStatusRing, STATUS_RING_PLUGIN } from "../core/plugins/statusRing";
import type { IslandOverlayLayout, IslandOverlayRect } from "../core/plugins/types";
import {
	mainTaskCountSetting,
	readIslandSize,
	readNumberSetting,
	taskCountSetting,
	topMarginSetting,
	useSettings,
} from "../core/settings";
import { moduleShortcutFocus } from "../core/shortcuts";
import { playIslandSound, resolveTransitionSound } from "../core/sound";
import type { IslandMode, SplitDetail } from "../core/types";
import { useActivitySwipe } from "../core/useActivitySwipe";
import { useHitRects } from "../core/useHitRects";
import { useIslandController } from "../core/useIslandController";
import { useIslandDrag } from "../core/useIslandDrag";
import { builtinModules } from "../modules";
import { requestAskFocus } from "../modules/ask/store";
import { requestFindFocus } from "../modules/find/store";
import { AmbientBubbles, SideBubbles } from "./island/Bubbles";
import { islandContent } from "./island/content";
import {
	ambientWidth,
	fitGeometry,
	fitTaskBubbleSize,
	geometry,
	MAC_CAMERA_BAND,
	partitionSymmetricTasks,
	SECONDARY_TASK_WIDTH,
	sideIslandLayout,
	splitIslandTasks,
	variantOf,
} from "./island/geometry";
import { launcherSize } from "./island/Launcher";
import { MacCamera } from "./island/MacCamera";
import { NotchEars } from "./island/NotchEars";
import { AmbientGlow, AttachedNotchRim, Rim } from "./island/Rim";
import { StatusRing } from "./island/StatusRing";
import { Surface, surfaceTint } from "./island/Surface";
import { useIslandFileDrop } from "./island/useIslandFileDrop";
import { useIslandTransition } from "./island/useIslandTransition";

function estimateSplitDetailWidth(detail: SplitDetail): number {
	const valueLen = typeof detail.value === "string" ? detail.value.length : 5;
	const subText = typeof detail.sub === "string" ? detail.sub : typeof detail.label === "string" ? detail.label : "";
	const chars = Math.max(valueLen, Math.min(subText.length, 14));
	return Math.max(108, Math.min(168, Math.round(56 + chars * 7.5)));
}

export function Island() {
	const plugins = useAvailableCommunityPlugins();
	const installed = useInstalledPlugins();
	useAutomaticPluginChecks(installed);
	const t = useT();
	const statusReading = islandStatusRing.use();
	const navigation = tabNavigation.use();
	const ctl = useIslandController(builtinModules);
	const { mode, primary, focused } = ctl;
	const reducedMotion = useReducedMotion();
	const prevMode = useRef<IslandMode | null>(null);
	useEffect(() => {
		const sound = resolveTransitionSound(prevMode.current, mode);
		prevMode.current = mode;
		if (sound) playIslandSound(sound);
	}, [mode]);
	const baseLook = useAppearance();
	const macCompactPlugin = plugins.find(
		(plugin) => plugin.enabled && Boolean(plugin.packageSha256) && plugin.manifest.appearance === "mac-compact",
	);
	const macCompact = Boolean(macCompactPlugin);
	const macCameraVisible = macCompactPlugin?.customSettings.showCamera !== false;
	const [macCompactWidth, setMacCompactWidth] = useState(128);
	const [macCompactHidden, setMacCompactHidden] = useState(false);
	const [ambientMeasuredWidth, setAmbientMeasuredWidth] = useState(0);
	const [islandAnimating, setIslandAnimating] = useState(false);
	const [taskbarCenter, setTaskbarCenter] = useState<number | null>(null);
	useTauriEvent<number | null>("island://taskbar-center", setTaskbarCenter);
	useEffect(() => {
		if (isTauri)
			void command<number | null>("island_taskbar_center")
				.then(setTaskbarCenter)
				.catch(() => {});
	}, []);
	const [viewport, setViewport] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }));
	useEffect(() => {
		const resize = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
		window.addEventListener("resize", resize);
		return () => window.removeEventListener("resize", resize);
	}, []);
	const look = macCompact ? { ...baseLook, style: "windows" as const, idleClock: false, rim: [] } : baseLook;
	const glassPluginEnabled = plugins.some(
		(plugin) => plugin.manifest.id === "com.island.desktop-glass" && plugin.enabled && Boolean(plugin.packageSha256),
	);
	const islandLook = glassPluginEnabled && !macCompact ? look : { ...look, blurEffect: "none" as const };
	const tint = surfaceTint(islandLook.blurEffect);
	const s = useSettings();
	const topMargin = readNumberSetting(s, topMarginSetting(look.style));
	const windows = look.style === "windows";
	const v = variantOf(look);
	const effectiveTop = Math.min(v.top + topMargin, Math.max(0, viewport.height - 64));
	const size = readIslandSize(
		s,
		look.style,
		mode === "expanded" || mode === "peek" ? "expanded" : mode === "compact" ? "collapsed" : "idle",
	);
	const taskCount = readNumberSetting(s, taskCountSetting);
	const taskArrangement = readNumberSetting(s, mainTaskCountSetting);
	useEffect(() => {
		if (!isTauri) return;
		void command("diagnostics_island_state", {
			mode,
			style: look.style,
			layout:
				taskArrangement === 1
					? "single"
					: taskArrangement === 2
						? "pair"
						: taskArrangement === 4
							? "symmetric"
							: "separated",
			maxTasks: taskCount,
			animation: islandAnimating ? "animating" : "idle",
			activeTasks: ctl.activeTasks.length,
			widthPercent: size.width,
			heightPercent: size.height,
			regions: collectIslandRegions(),
		});
	}, [mode, look.style, taskArrangement, taskCount, islandAnimating, ctl.activeTasks.length, size.width, size.height]);
	useEffect(() => {
		if (!isTauri) return;
		const report = (error: unknown, source = "") => {
			const stack = error instanceof Error ? error.stack?.split("\n").slice(1, 7).join("\n") : "";
			if (!stack) return;
			const category = source.includes("plugin") || stack.toLowerCase().includes("plugin") ? "plugin" : "rendering";
			const name = error instanceof Error ? error.name : "Error";
			void command("diagnostics_frontend_error", { category, message: `${name}\n${stack}` });
		};
		const onError = (event: ErrorEvent) => report(event.error, event.filename);
		const onRejection = (event: PromiseRejectionEvent) => report(event.reason);
		window.addEventListener("error", onError);
		window.addEventListener("unhandledrejection", onRejection);
		return () => {
			window.removeEventListener("error", onError);
			window.removeEventListener("unhandledrejection", onRejection);
		};
	}, []);
	const taskBubbleSize = fitTaskBubbleSize(size.width, size.height);
	// Notch mode attaches to the display edge even when a taskbar occupies it.
	const taskbarAligned = windows && taskbarCenter !== null;
	const attachedNotch = !taskbarAligned && !windows && effectiveTop <= 0;
	useSyncLocale();
	useIslandFileDrop(ctl);

	const big = mode === "expanded" || mode === "peek";
	const resting = mode === "compact" || mode === "idle";
	const statusPlugin = plugins.find(
		(plugin) => plugin.manifest.id === STATUS_RING_PLUGIN && plugin.enabled && Boolean(plugin.packageSha256),
	);
	const festivePlugin = plugins.find(
		(plugin) =>
			plugin.manifest.id === "com.island.festive-island" &&
			plugin.enabled &&
			Boolean(plugin.packageSha256) &&
			isIslandOverlayPlugin(plugin.manifest),
	);
	const status = statusPlugin?.customSettings.placement !== "taskbar" && statusPlugin && statusReading && (
		<StatusRing reading={statusReading} size={26 * taskBubbleSize.scale} />
	);
	const toolbarStatus =
		big && statusPlugin && statusPlugin.customSettings.placement !== "taskbar" && statusReading ? (
			<StatusRing reading={statusReading} size={24} onClick={() => ctl.expand(STATUS_RING_PLUGIN)} />
		) : null;
	const layout = splitIslandTasks(
		ctl.activeTasks,
		taskArrangement,
		taskCount,
		(entry) => entry.view.sideEligible !== false,
	);
	const secondaryTask = mode === "compact" ? layout.main[1] : undefined;
	const standalonePanel = big && !ctl.launcher && focused?.view.standalonePanel === true;
	const expandedTaskEntries =
		layout.labeled && big && !ctl.launcher && !standalonePanel
			? ctl.activeTasks
					.filter((entry) => entry.module.id === focused?.module.id || entry.view.sideEligible !== false)
					.slice(0, taskCount)
			: [];
	const sideTasks =
		mode === "compact"
			? layout.side.map((item) => {
					const hasDetail = look.splitStyle === "detail" && !item.view.compact?.secondary && item.view.split?.detail;
					return {
						item,
						label: item.view.compact?.sideLabel?.trim() || t(item.module.title),
						width:
							item.view.compact?.secondaryWidth ??
							(hasDetail && item.view.split?.detail ? estimateSplitDetailWidth(item.view.split.detail) : undefined),
						shape: item.view.compact?.secondaryShape ?? (hasDetail ? ("pill" as const) : undefined),
					};
				})
			: [];
	const sideStatus = windows && resting && !(macCompact && macCompactHidden) ? status : null;
	const basePanelSize = (ctl.launcher ? launcherSize(ctl.entries.length) : focused?.view.expandedSize) ?? v.expanded;
	const panelSize =
		expandedTaskEntries.length > 1 ? { ...basePanelSize, height: basePanelSize.height + 44 } : basePanelSize;
	// A shared width keeps the top bar in place as the body changes height and content.
	const bigSize =
		big && !v.tabsAtBottom && !standalonePanel
			? {
					height: panelSize.height,
					width: ctl.entries.reduce((widest, { view }) => {
						const width = view.expandedSize?.width ?? 0;
						return Number.isFinite(width) ? Math.max(widest, width) : widest;
					}, v.expanded.width),
				}
			: panelSize;
	const content = islandContent(
		ctl,
		look,
		v,
		t,
		macCompact,
		navigation,
		toolbarStatus,
		secondaryTask,
		expandedTaskEntries,
		taskBubbleSize.widthScale,
		taskBubbleSize.heightScale,
	);
	useEffect(() => {
		if (!macCompact || mode !== "compact") return;
		let element: HTMLElement | null = null;
		const measure = () => {
			const next = document.querySelector<HTMLElement>("[data-mac-compact-content]");
			if (next !== element) {
				if (element) observer.unobserve(element);
				element = next;
				if (element) observer.observe(element);
			}
			if (!element) return;
			const width = Math.max(88, Math.min(window.innerWidth - 24, element.offsetWidth));
			setMacCompactWidth((current) => (current === width ? current : width));
		};
		const observer = new ResizeObserver(measure);
		const mutations = new MutationObserver(measure);
		mutations.observe(document.body, { childList: true, subtree: true });
		measure();
		return () => {
			observer.disconnect();
			mutations.disconnect();
		};
	}, [macCompact, mode]);
	const baseGeometry = geometry(v, look, mode, bigSize, primary, macCompact, macCompactWidth, standalonePanel);
	const visibleAmbientEntries = resting
		? ctl.entries.filter(
				(entry) =>
					entry.view.ambient &&
					!(
						mode === "compact" &&
						(entry.module.id === primary?.module.id ||
							entry.module.id === secondaryTask?.module.id ||
							sideTasks.some((st) => st.item.module.id === entry.module.id))
					),
			)
		: [];
	const ambientCount = Math.min(3, visibleAmbientEntries.length);
	const ambientLeftExtra =
		ambientCount > 0 && ambientMeasuredWidth > 0
			? taskBubbleSize.offset + ambientMeasuredWidth
			: ambientWidth(ambientCount, taskBubbleSize.scale);
	const viewportWidth = Math.max(1, viewport.width - 24 - ambientLeftExtra);
	const fitOptions = {
		widthPercent: size.width,
		heightPercent: size.height,
		maxHeight: viewport.height - (taskbarAligned ? 0 : effectiveTop),
		attachedNotch,
		extraWidth:
			secondaryTask && !macCompact
				? (secondaryTask.view.compact?.secondaryWidth ?? SECONDARY_TASK_WIDTH) * taskBubbleSize.widthScale
				: 0,
	};
	const { left: leftSideTasks, right: rightSideTasks } =
		layout.symmetric && mode === "compact" ? partitionSymmetricTasks(sideTasks) : { left: [], right: sideTasks };
	const main = fitGeometry(baseGeometry, { ...fitOptions, maxWidth: viewportWidth });
	const layoutOptions = {
		tasks: rightSideTasks,
		labeled: layout.labeled,
		notch: attachedNotch,
		widthPercent: size.width,
		heightPercent: size.height,
		status: Boolean(sideStatus),
	};
	const desiredRight = sideIslandLayout({ ...layoutOptions, main, space: Infinity });
	const desiredLeft = leftSideTasks.length
		? sideIslandLayout({
				...layoutOptions,
				tasks: leftSideTasks,
				labeled: false,
				status: false,
				main,
				space: Infinity,
			})
		: null;
	const mainReserve = Math.min(desiredRight.rightExtra + (desiredLeft?.rightExtra ?? 0), viewportWidth * 0.58);
	const g = fitGeometry(baseGeometry, {
		...fitOptions,
		maxWidth: viewportWidth - (attachedNotch ? main.ear : 0) - mainReserve,
	});
	const leftSpace = Math.max(0, (viewport.width - 24 - g.width) / 2 - ambientLeftExtra);
	const leftSide = leftSideTasks.length
		? sideIslandLayout({
				...layoutOptions,
				tasks: leftSideTasks,
				labeled: false,
				status: false,
				main: g,
				space: leftSpace,
			})
		: { rects: [], rightExtra: 0, overflow: 0, size: taskBubbleSize };
	const leftTaskExtra = leftSide.rects.length ? leftSide.rightExtra : 0;
	const leftExtra = (attachedNotch ? g.ear : 0) + ambientLeftExtra + leftTaskExtra;
	const side = sideIslandLayout({
		...layoutOptions,
		main: g,
		space: Math.max(0, viewport.width - 24 - leftExtra - g.width),
	});
	const separatedRects: IslandOverlayRect[] = [
		...side.rects.map(({ item: _item, label: _label, ...rect }) => ({
			...rect,
			x: rect.x + leftExtra + g.width,
		})),
		...leftSide.rects.map(({ item: _item, label: _label, ...rect }) => ({
			...rect,
			x: leftExtra - rect.x - rect.width,
		})),
	];
	for (let index = 0; index < ambientCount; index++) {
		separatedRects.push({
			x:
				leftExtra -
				leftTaskExtra -
				taskBubbleSize.offset -
				taskBubbleSize.diameter -
				index * (taskBubbleSize.gap + taskBubbleSize.diameter),
			y: 0,
			width: taskBubbleSize.diameter,
			height: taskBubbleSize.diameter,
			shape: "circle",
			role: "task",
		});
	}
	const groupWidth = leftExtra + g.width + side.rightExtra;
	const overlayLayout: IslandOverlayLayout = {
		mode,
		style: windows ? "windows" : "dynamic",
		attachedNotch,
		macCompact,
		separated:
			layout.labeled &&
			(side.rects.some((rect) => rect.role === "task") || leftSide.rects.some((rect) => rect.role === "task")),
		groupWidth,
		groupHeight: Math.max(g.height, ...separatedRects.map((rect) => rect.y + rect.height)),
		notch: attachedNotch ? { ear: g.ear, earHeight: g.earHeight, radius: g.radius, radiusY: g.radiusY } : undefined,
		main: {
			x: leftExtra,
			y: 0,
			width: g.width,
			height: g.height,
			radius: g.radius,
			radiusY: g.radiusY,
			shape: attachedNotch ? "notch" : "pill",
			role: "main",
		},
		side: separatedRects,
	};
	useHitRects(islandLook.blurEffect, !attachedNotch);
	const hidden = !macCompact && mode === "hidden";
	const swallowed = !macCompact && mode === "swallowed";
	const hideMacCompact = macCompact && macCompactHidden;
	const anchorOnly = macCompact && (mode === "hidden" || mode === "swallowed");
	const macMusic = macCompact && mode === "compact" && primary?.module.id === "music";
	const contentTop = macCompact && big ? MAC_CAMERA_BAND : 0;
	const anim = useIslandTransition(mode, g, attachedNotch, windows, Boolean(reducedMotion));
	const displayGeo = anim.displayGeo;
	const transition = reducedMotion
		? { duration: 0.01 }
		: anim.phase === "retracting"
			? v.retractSpring
			: anim.phase === "open"
				? v.expandTransition
				: v.collapseSpring;

	const drag = useIslandDrag({
		width: displayGeo.width,
		leftExtra,
		rightExtra: side.rightExtra,
		centerSideBubbles: side.rects.length > 0 || leftSide.rects.length > 0,
		canReturn: !big,
		onDragChange: ctl.lockHover,
	});
	const swipe = useActivitySwipe({ enabled: ctl.swipeEnabled, onSwipe: ctl.swipeTask, lockHover: ctl.lockHover });

	// Global shortcut: the page opens (controller) and its input takes the keyboard.
	useTauriEvent<string>("island://toggle-module", (id) => {
		const opened = ctl.toggleShortcut(id);
		moduleShortcutFocus.set(opened ? id : null);
		if (!opened) return;
		if (id === "ask") requestAskFocus();
		if (id === "find") requestFindFocus();
	});
	useTauriEvent("island://toggle-mac-compact-visibility", () => {
		if (macCompact) setMacCompactHidden((hidden) => !hidden);
	});

	const api: IslandApi = useMemo(
		() => ({ mode, tab: ctl.tab, expand: ctl.expand, collapse: ctl.collapse, keepOpen: ctl.keepOpen }),
		[mode, ctl.tab, ctl.expand, ctl.collapse, ctl.keepOpen],
	);

	const showCompactRim = windows && look.compactRim && look.rim.length > 0 && resting && !hidden && !swallowed;
	const rim =
		!macCompact && !attachedNotch && (big || showCompactRim) ? (
			<Rim look={look} openTop={!windows} thicknessScale={big ? 1 : 0.75} />
		) : null;
	const bubble = { transition: v.shellSpring, rim, splitStyle: look.splitStyle, onOpen: ctl.expand };

	return (
		<IslandContext.Provider value={api}>
			<PluginBackgrounds plugins={plugins} />
			<div
				data-mac-compact-stage={macCompact || undefined}
				className="pointer-events-none fixed inset-0 flex items-start justify-center"
			>
				{/* Scale into the tray and spring back out when the island is hidden or restored. */}
				<motion.div
					className="pointer-events-none relative flex origin-center justify-center"
					style={taskbarAligned ? { top: taskbarCenter, translate: `0 max(-50%, ${-taskbarCenter}px)` } : undefined}
					initial={false}
					aria-hidden={hideMacCompact || undefined}
					animate={
						swallowed || hideMacCompact
							? {
									scale: 0.25,
									opacity: 0,
									y: reducedMotion ? 0 : -14,
									filter: reducedMotion ? "none" : "blur(6px)",
								}
							: { scale: 1, opacity: 1, y: 0, filter: "blur(0px)" }
					}
					transition={{ type: "spring", stiffness: 420, damping: 28, mass: 0.85 }}
				>
					<motion.div
						ref={swipe.shellRef}
						className={cn(
							"pointer-events-auto relative touch-none will-change-[width,height,transform]",
							(anchorOnly || hideMacCompact) && "pointer-events-none",
							drag.dragging && "cursor-grabbing **:cursor-grabbing",
						)}
						data-swipe-main={
							ctl.swipeEnabled && (mode === "compact" || (mode === "idle" && ctl.hiddenTaskCount > 0))
								? (primary?.module.id ?? "")
								: undefined
						}
						{...ctl.domHover}
						style={{
							...drag.style,
							marginTop: taskbarAligned ? 0 : effectiveTop,
							transformOrigin: taskbarAligned ? "50% 50%" : drag.style.transformOrigin,
						}}
						onPointerDown={(event) => {
							if (!swipe.onPointerDown(event)) drag.onPointerDown(event);
						}}
						onClickCapture={(event) => {
							swipe.onClickCapture(event);
							if (!event.defaultPrevented) drag.onClickCapture(event);
						}}
						onUpdate={drag.onShellUpdate}
						onKeyDown={(event) => {
							if (event.key === "Escape" && big && !event.defaultPrevented) ctl.collapse();
						}}
						onWheel={ctl.onWheel}
						initial={false}
						animate={{
							width: displayGeo.width,
							height: displayGeo.height,
							opacity: hidden ? 0 : 1,
							y: hidden ? -displayGeo.height - 12 - effectiveTop : 0,
						}}
						transition={transition}
						onAnimationStart={() => setIslandAnimating(true)}
						onAnimationComplete={() => setIslandAnimating(false)}
						onClick={() => {
							if (resting || mode === "peek") ctl.expand(macMusic ? "music" : undefined);
						}}
						onMouseEnter={() => {
							if (
								(!isTauri || ctl.pointerHoverArmed) &&
								!ctl.swipeEnabled &&
								macCompact &&
								!macMusic &&
								mode === "compact" &&
								primary
							) {
								ctl.expand(primary.view.defaultTab === false ? undefined : primary.module.id);
							} else ctl.domHover.onMouseEnter?.();
						}}
					>
						<div
							className="absolute inset-0"
							data-swipe-surface
							{...(hidden || swallowed || anchorOnly || hideMacCompact ? {} : { "data-hit": true })}
							data-hit-module={mode === "compact" ? primary?.module.id : undefined}
							data-blur={islandLook.blurEffect !== "none"}
						>
							{attachedNotch && <NotchEars {...displayGeo} tint={tint} transition={transition} hit />}
							<AmbientGlow
								look={islandLook}
								g={displayGeo}
								transition={transition}
								visible={
									!macCompact &&
									windows &&
									islandLook.glow &&
									islandLook.rim.length > 0 &&
									(big || islandLook.compactRim) &&
									!hidden &&
									!swallowed
								}
								compact={!big}
							/>
							<Surface
								g={displayGeo}
								big={big}
								retracting={anim.isRetracting}
								attachedNotch={attachedNotch}
								look={islandLook}
								transition={transition}
								contentKey={content.key}
								contentTop={contentTop}
								macCompact={macCompact}
								macCompactInline={macCompact && mode === "compact"}
								rim={rim}
							>
								{content.node}
							</Surface>
							{attachedNotch && !macCompact && big && !anim.isRetracting && (
								<AttachedNotchRim
									look={look}
									width={displayGeo.width}
									height={displayGeo.height}
									ear={displayGeo.ear}
									earHeight={displayGeo.earHeight}
									radius={displayGeo.radius}
									radiusY={displayGeo.radiusY}
								/>
							)}
							{macCompact && macCameraVisible && <MacCamera />}
						</div>

						<AmbientBubbles
							entries={ctl.entries}
							excludeIds={
								mode === "compact"
									? [primary?.module.id, secondaryTask?.module.id, ...sideTasks.map((st) => st.item.module.id)]
									: undefined
							}
							visible={resting && !anim.isRetracting}
							shrunk={mode === "idle" && !windows}
							size={taskBubbleSize.scale}
							offsetExtra={leftTaskExtra}
							hoverEnabled={!isTauri || ctl.pointerHoverArmed}
							onWidthChange={setAmbientMeasuredWidth}
							{...bubble}
						/>
						<SideBubbles
							row={anim.isRetracting ? { ...leftSide, rects: [] } : leftSide}
							side="left"
							labeled={false}
							look={look}
							tint={islandLook.blurEffect === "none" ? tint : "rgb(0 0 0 / 80%)"}
							swipeEnabled={ctl.swipeEnabled}
							hoverEnabled={!isTauri || ctl.pointerHoverArmed}
							splitStyle={look.splitStyle}
							transition={v.shellSpring}
							onOpen={ctl.expand}
						/>
						<SideBubbles
							row={anim.isRetracting ? { ...side, rects: [] } : side}
							side="right"
							labeled={layout.labeled}
							look={look}
							tint={islandLook.blurEffect === "none" ? tint : "rgb(0 0 0 / 80%)"}
							status={sideStatus}
							statusId={STATUS_RING_PLUGIN}
							statusLabel={t("statusRing.name")}
							swipeEnabled={ctl.swipeEnabled}
							hoverEnabled={!isTauri || ctl.pointerHoverArmed}
							splitStyle={look.splitStyle}
							transition={v.shellSpring}
							onOpen={ctl.expand}
						/>
						{festivePlugin && mode !== "hidden" && mode !== "swallowed" && (
							<div
								aria-hidden="true"
								className="pointer-events-none absolute top-0 z-30 overflow-visible"
								style={{ left: -leftExtra, width: overlayLayout.groupWidth, height: overlayLayout.groupHeight }}
							>
								<ExternalPluginAppearance plugin={festivePlugin} layout={overlayLayout} />
							</div>
						)}
					</motion.div>
				</motion.div>
			</div>
		</IslandContext.Provider>
	);
}

function collectIslandRegions() {
	const regions: { label: string; x: number; y: number; width: number; height: number; visible: boolean }[] = [];
	const main = document.querySelector<HTMLElement>("[data-island-surface]");
	if (main) regions.push(toIslandRegion(main, "main-island"));
	for (const [index, element] of Array.from(
		document.querySelectorAll<HTMLElement>("[data-island-secondary-bubble]"),
	).entries()) {
		regions.push(toIslandRegion(element, `side-island-${index + 1}`));
	}
	return regions;
}

function toIslandRegion(element: HTMLElement, label: string) {
	const rect = element.getBoundingClientRect();
	return {
		label,
		x: rect.x,
		y: rect.y,
		width: rect.width,
		height: rect.height,
		visible: rect.width > 0 && rect.height > 0 && getComputedStyle(element).visibility !== "hidden",
	};
}
