import { ChevronUp } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
	readIslandSize,
	readNumberSetting,
	taskCountSetting,
	topMarginSetting,
	useSettings,
	windowsExpandedScaleSetting,
} from "../core/settings";
import { INTELLIGENCE_MODULE_ID, moduleShortcutFocus } from "../core/shortcuts";
import { playIslandSound, resolveTransitionSound } from "../core/sound";
import type { IslandMode } from "../core/types";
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
	anchorIslandTop,
	balanceSideTasks,
	fitGeometry,
	fitMeasuredHeight,
	fitTaskBubbleSize,
	geometry,
	MAC_CAMERA_BAND,
	scalePanelGeometry,
	sideIslandLayout,
	splitIslandTasks,
	uniformSidePillWidth,
	variantOf,
	windowsPanelDensity,
} from "./island/geometry";
import { launcherSize } from "./island/Launcher";
import { MacCamera } from "./island/MacCamera";
import { NotchEars } from "./island/NotchEars";
import { PostUpdateNotice, usePostUpdateNotice } from "./island/PostUpdateNotice";
import { AmbientGlow, AttachedNotchRim, Rim } from "./island/Rim";
import { StatusRing } from "./island/StatusRing";
import { Surface, surfaceTint } from "./island/Surface";
import { useIslandFileDrop } from "./island/useIslandFileDrop";
import { useIslandTransition } from "./island/useIslandTransition";

export function Island() {
	const plugins = useAvailableCommunityPlugins();
	const installed = useInstalledPlugins();
	useAutomaticPluginChecks(installed);
	const t = useT();
	const statusReading = islandStatusRing.use();
	const navigation = tabNavigation.use();
	const ctl = useIslandController(builtinModules);
	const { primary, focused } = ctl;
	const [touchOpen, setTouchOpen] = useState(false);
	const touchRequested = useRef(false);
	const releaseTouch = () => {
		touchRequested.current = false;
		setTouchOpen(false);
		ctl.keepOpen(false, "touch");
	};
	useEffect(() => {
		if (!touchRequested.current || ctl.mode === "expanded" || ctl.mode === "peek") return;
		touchRequested.current = false;
		setTouchOpen(false);
		if (ctl.mode === "hidden" || ctl.mode === "swallowed") ctl.collapse();
	}, [ctl.mode, ctl.collapse]);
	const updateNotice = usePostUpdateNotice(ctl.collapse);
	const updateVersion = ctl.mode === "hidden" || ctl.mode === "swallowed" ? null : updateNotice.version;
	const mode = updateVersion ? "expanded" : ctl.mode;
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
	const [avoiding, setAvoiding] = useState(false);
	useTauriEvent<boolean>("island://avoidance", setAvoiding);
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
	useEffect(() => {
		if (!isTauri) return;
		const timer = window.setTimeout(() => {
			void command("diagnostics_island_state", {
				mode,
				style: look.style,
				layout: "single",
				maxTasks: taskCount,
				animation: "idle",
				activeTasks: ctl.activeTasks.length,
				widthPercent: size.width,
				heightPercent: size.height,
				regions: collectIslandRegions(),
			});
		}, 250);
		return () => window.clearTimeout(timer);
	}, [mode, look.style, taskCount, ctl.activeTasks.length, size.width, size.height]);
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
	const idleSize = readIslandSize(s, look.style, "idle");
	const idleHeight = Math.round(
		(geometry(v, look, "idle", undefined, undefined, macCompact).height * idleSize.height) / 100,
	);
	const shellTop = anchorIslandTop(effectiveTop, taskbarAligned ? taskbarCenter : null, Math.max(1, idleHeight));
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
	const layout = splitIslandTasks(ctl.activeTasks, taskCount, (entry) => entry.view.sideEligible !== false);
	const standalonePanel = Boolean(updateVersion) || (big && !ctl.launcher && focused?.view.standalonePanel === true);
	const omitToolbar = standalonePanel || ctl.hidePopupToolbar;
	const activePanelKey = updateVersion
		? "post-update"
		: !big
			? null
			: ctl.launcher
				? "launcher"
				: (focused?.module.id ?? null);
	const [measuredHeight, setMeasuredHeight] = useState<{ key: string; height: number | null } | null>(null);
	const handlePanelMeasure = useCallback((key: string, height: number | null) => {
		setMeasuredHeight((prev) => (prev?.key === key && prev?.height === height ? prev : { key, height }));
	}, []);
	const sideStatus = windows && resting && !(macCompact && macCompactHidden) ? status : null;
	const panelSize = updateVersion
		? { width: 510, height: 138 }
		: ((ctl.launcher ? launcherSize(ctl.entries.length) : focused?.view.expandedSize) ?? v.expanded);
	// A shared width keeps the top bar steady for ordinary modules without stretching narrow panels to 640px plugins.
	const sharedTopWidth = ctl.entries.reduce((widest, { view }) => {
		const width = view.expandedSize?.width ?? 0;
		return Number.isFinite(width) ? Math.max(widest, Math.min(580, width)) : widest;
	}, v.expanded.width);
	const bigSize =
		big && !v.tabsAtBottom && !omitToolbar
			? {
					height: panelSize.height,
					width: Math.max(panelSize.width, sharedTopWidth),
				}
			: panelSize;
	const content = updateVersion
		? { key: "post-update", node: <PostUpdateNotice version={updateVersion} onClose={updateNotice.dismiss} /> }
		: islandContent(ctl, look, v, macCompact, navigation, toolbarStatus, handlePanelMeasure);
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
	const musicInFocus = !updateVersion && !ctl.launcher && focused?.module.id === "music" && focused.view.active;
	const intelligenceInFocus = !updateVersion && !ctl.launcher && focused?.module.id === INTELLIGENCE_MODULE_ID;
	const panelDensity = windowsPanelDensity(
		windows && !macCompact && big && !intelligenceInFocus,
		musicInFocus,
		readNumberSetting(s, windowsExpandedScaleSetting),
	);
	const baseGeometry = scalePanelGeometry(
		geometry(v, look, mode, bigSize, primary, macCompact, macCompactWidth, omitToolbar),
		panelDensity,
	);
	const visibleAmbientEntries = resting
		? ctl.entries.filter(
				(entry) =>
					entry.view.ambient &&
					!(
						mode === "compact" &&
						(entry.module.id === primary?.module.id || layout.side.some((st) => st.module.id === entry.module.id))
					),
			)
		: [];
	const ambientCount = Math.min(2, visibleAmbientEntries.length);
	const fitOptions = {
		widthPercent: size.width,
		heightPercent: size.height,
		maxHeight: viewport.height - shellTop,
		attachedNotch,
		extraWidth: 0,
	};
	const main = fitGeometry(baseGeometry, { ...fitOptions, maxWidth: Math.max(1, viewport.width - 24) });
	const pillWidth = uniformSidePillWidth(main.height);
	const sideTasks =
		mode === "compact"
			? layout.side.map((item) => {
					const split = !item.view.compact?.secondary ? item.view.split : undefined;
					return {
						item,
						label: item.view.compact?.sideLabel?.trim() || t(item.module.title),
						fixedWidth: item.view.compact?.secondary || split ? pillWidth : undefined,
						shape: item.view.compact?.secondaryShape ?? (split ? ("pill" as const) : undefined),
					};
				})
			: [];
	const { left: leftSideTasks, right: rightSideTasks } = balanceSideTasks(sideTasks, ambientCount, sideStatus ? 1 : 0);
	const layoutOptions = {
		tasks: rightSideTasks,
		labeled: false,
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
				status: false,
				main,
				space: Infinity,
			})
		: null;
	const ambientLeftExtra = ambientWidth(ambientCount, main.height / 38, main.height);
	const viewportWidth = Math.max(1, viewport.width - 24 - ambientLeftExtra);
	const mainReserve = Math.min(desiredRight.rightExtra + (desiredLeft?.rightExtra ?? 0), viewportWidth * 0.58);
	const fitted = fitGeometry(baseGeometry, {
		...fitOptions,
		maxWidth: viewportWidth - (attachedNotch ? main.ear : 0) - mainReserve,
	});
	const fluidPanel = !ctl.launcher && (resting ? primary : focused)?.module.id === "music";
	const g =
		big && !fluidPanel && activePanelKey && measuredHeight?.key === activePanelKey && measuredHeight.height !== null
			? fitMeasuredHeight(
					fitted,
					measuredHeight.height * panelDensity + (macCompact ? MAC_CAMERA_BAND : 0),
					attachedNotch,
					(omitToolbar ? 88 : 112) * panelDensity,
				)
			: fitted;
	const leftSpace = Math.max(0, (viewport.width - 24 - g.width) / 2 - ambientLeftExtra);
	const leftSide = leftSideTasks.length
		? sideIslandLayout({
				...layoutOptions,
				tasks: leftSideTasks,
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
	const ambientScale = g.height / 38;
	const ambientGap = 8 * ambientScale;
	const ambientOffset = 10 * ambientScale;
	for (let index = 0; index < ambientCount; index++) {
		separatedRects.push({
			x: leftExtra - leftTaskExtra - ambientOffset - g.height - index * (ambientGap + g.height),
			y: 0,
			width: g.height,
			height: g.height,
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
		separated: side.rects.some((rect) => rect.role === "task") || leftSide.rects.some((rect) => rect.role === "task"),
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
	const hideMacCompact = macCompact && macCompactHidden;
	const avoidanceProtected =
		mode === "peek" || focused?.view.forceExpanded === true || focused?.view.attention === true;
	const avoidanceHidden = avoiding && !avoidanceProtected;
	const avoidanceDepth = Math.max(g.height, ...side.rects.map((rect) => rect.y + rect.height));
	useEffect(() => {
		if (!isTauri) return;
		void command("set_avoidance_context", {
			resting,
			protected: avoidanceProtected || mode === "hidden" || mode === "swallowed" || hideMacCompact,
		});
	}, [resting, mode, avoidanceProtected, hideMacCompact]);
	useHitRects(islandLook.blurEffect, !attachedNotch, avoidanceHidden);
	const hidden = !macCompact && mode === "hidden";
	const swallowed = !macCompact && mode === "swallowed";
	const anchorOnly = macCompact && (mode === "hidden" || mode === "swallowed");
	const clickMusic = windows && mode === "compact" && primary?.module.id === "music";
	const intelligencePanel = mode === "expanded" && !ctl.launcher && focused?.module.id === INTELLIGENCE_MODULE_ID;
	const contentTop = macCompact && big && !intelligencePanel ? MAC_CAMERA_BAND : 0;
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
		if (id === INTELLIGENCE_MODULE_ID) {
			if (opened && updateNotice.version) updateNotice.clear();
			const marker = document.documentElement.dataset;
			if (opened) {
				// A keyboard entry stays open while the module loads and takes focus,
				// even if the pointer remains outside the island.
				ctl.keepOpen(true, "island-intelligence-entry");
				marker.islandIntelligenceShortcut = "1";
				window.dispatchEvent(new Event("island-intelligence-text-entry"));
			} else {
				delete marker.islandIntelligenceShortcut;
			}
		} else {
			delete document.documentElement.dataset.islandIntelligenceShortcut;
		}
		if (!opened) return;
		if (id === "ask") requestAskFocus();
		if (id === "find") requestFindFocus();
	});
	useEffect(() => {
		if (!intelligencePanel) return;
		const release = () => ctl.keepOpen(false, "island-intelligence-entry");
		window.addEventListener("blur", release);
		return () => {
			window.removeEventListener("blur", release);
			release();
		};
	}, [intelligencePanel, ctl.keepOpen]);
	useTauriEvent("island://toggle-mac-compact-visibility", () => {
		if (macCompact) setMacCompactHidden((hidden) => !hidden);
	});
	useTauriEvent("island://reveal", () => {
		if (mode === "hidden" || mode === "swallowed" || hideMacCompact) return;
		setAvoiding(false);
		ctl.expand();
	});

	const api: IslandApi = useMemo(
		() => ({ mode, tab: ctl.tab, expand: ctl.expand, collapse: ctl.collapse, keepOpen: ctl.keepOpen }),
		[mode, ctl.tab, ctl.expand, ctl.collapse, ctl.keepOpen],
	);

	const showCompactRim =
		windows &&
		!macCompact &&
		!look.rimExpandedOnly &&
		look.compactRim &&
		look.rim.length > 0 &&
		resting &&
		!hidden &&
		!swallowed;
	const rim =
		!macCompact && !attachedNotch && (big || showCompactRim) ? (
			<Rim look={look} openTop={!windows} thicknessScale={big ? 1 : 0.75} />
		) : null;
	const bubble = { transition: v.shellSpring, look: islandLook, showRim: showCompactRim, onOpen: ctl.expand };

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
					initial={false}
					aria-hidden={hideMacCompact || avoidanceHidden || undefined}
					inert={avoidanceHidden}
					animate={
						swallowed || hideMacCompact
							? {
									scale: 0.25,
									opacity: 0,
									y: reducedMotion ? 0 : -14,
									filter: reducedMotion ? "none" : "blur(6px)",
								}
							: {
									scale: 1,
									opacity: avoidanceHidden ? 0 : 1,
									y: avoidanceHidden && !reducedMotion ? -avoidanceDepth - shellTop - 20 : 0,
									filter: "blur(0px)",
								}
					}
					transition={{ type: "spring", stiffness: 420, damping: 28, mass: 0.85 }}
				>
					<motion.div
						ref={swipe.shellRef}
						className={cn(
							"pointer-events-auto relative will-change-[width,height,transform]",
							resting && "touch-none",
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
							marginTop: shellTop,
						}}
						onPointerDown={(event) => {
							if (event.pointerType !== "mouse" && big) return;
							if (!swipe.onPointerDown(event)) drag.onPointerDown(event);
						}}
						onClickCapture={(event) => {
							swipe.onClickCapture(event);
							if (!event.defaultPrevented) drag.onClickCapture(event);
							if (
								!event.defaultPrevented &&
								(resting || mode === "peek") &&
								["touch", "pen"].includes((event.nativeEvent as PointerEvent).pointerType)
							) {
								ctl.keepOpen(true, "touch");
								touchRequested.current = true;
								setTouchOpen(true);
							}
						}}
						onPointerMove={(event) => {
							if (touchOpen && event.pointerType === "mouse" && (event.movementX || event.movementY)) releaseTouch();
						}}
						onUpdate={drag.onShellUpdate}
						onKeyDown={(event) => {
							if (event.key === "Escape" && big && !event.defaultPrevented) {
								releaseTouch();
								ctl.collapse();
							}
						}}
						onWheel={updateVersion ? undefined : ctl.onWheel}
						initial={false}
						animate={{
							width: displayGeo.width,
							height: displayGeo.height,
							opacity: hidden ? 0 : 1,
							y: hidden ? -displayGeo.height - 12 - shellTop : 0,
						}}
						transition={transition}
						onClick={() => {
							if (resting || mode === "peek") ctl.expand(clickMusic ? "music" : undefined);
						}}
						onMouseEnter={() => {
							if (
								(!isTauri || ctl.pointerHoverArmed) &&
								!ctl.swipeEnabled &&
								macCompact &&
								!clickMusic &&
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
							data-blur={!intelligencePanel && islandLook.blurEffect !== "none"}
						>
							{resting && !anchorOnly && !hideMacCompact && (
								<div
									aria-hidden="true"
									className="pointer-events-none absolute inset-x-0 top-0 h-11 [@media(any-pointer:coarse)]:pointer-events-auto"
									data-touch-target
								/>
							)}
							{attachedNotch && !intelligencePanel && (
								<NotchEars {...displayGeo} tint={tint} transition={transition} hit />
							)}
							<AmbientGlow
								look={islandLook}
								g={displayGeo}
								transition={transition}
								visible={
									!macCompact &&
									!intelligencePanel &&
									windows &&
									islandLook.glow &&
									islandLook.rim.length > 0 &&
									(big || showCompactRim) &&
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
								unpainted={intelligencePanel}
								fluidContent={fluidPanel}
								density={panelDensity}
								macCompact={macCompact}
								macCompactInline={macCompact && mode === "compact"}
								rim={intelligencePanel ? null : rim}
							>
								{content.node}
							</Surface>
							{attachedNotch && !intelligencePanel && !macCompact && big && !anim.isRetracting && (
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
							{touchOpen && mode === "expanded" && !updateVersion && (
								<button
									type="button"
									data-no-drag
									data-touch-collapse
									aria-label={t("settings.collapseIsland")}
									className="absolute -bottom-4 left-1/2 z-40 grid h-11 w-12 -translate-x-1/2 cursor-pointer place-items-center rounded-full touch-manipulation"
									onClick={(event) => {
										event.stopPropagation();
										releaseTouch();
										ctl.collapse();
									}}
								>
									<span className="mt-3 grid size-6 place-items-center rounded-full bg-neutral-800 text-white">
										<ChevronUp size={14} aria-hidden />
									</span>
								</button>
							)}
							{macCompact && macCameraVisible && !intelligencePanel && <MacCamera />}
						</div>

						<AmbientBubbles
							entries={ctl.entries}
							excludeIds={
								mode === "compact" ? [primary?.module.id, ...sideTasks.map((st) => st.item.module.id)] : undefined
							}
							visible={resting && !anim.isRetracting}
							height={g.height}
							offsetExtra={leftTaskExtra}
							hoverEnabled={!isTauri || ctl.pointerHoverArmed}
							{...bubble}
						/>
						<SideBubbles
							row={anim.isRetracting ? { ...leftSide, rects: [] } : leftSide}
							side="left"
							look={islandLook}
							showRim={showCompactRim}
							tint={tint}
							swipeEnabled={ctl.swipeEnabled}
							hoverEnabled={!isTauri || ctl.pointerHoverArmed}
							transition={v.shellSpring}
							onOpen={ctl.expand}
						/>
						<SideBubbles
							row={anim.isRetracting ? { ...side, rects: [] } : side}
							side="right"
							look={islandLook}
							showRim={showCompactRim}
							tint={tint}
							status={sideStatus}
							statusId={STATUS_RING_PLUGIN}
							statusLabel={t("statusRing.name")}
							swipeEnabled={ctl.swipeEnabled}
							hoverEnabled={!isTauri || ctl.pointerHoverArmed}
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
