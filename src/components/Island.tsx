import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAppearance } from "../core/appearance";
import { command, isTauri, useTauriEvent } from "../core/bridge";
import { cn } from "../core/cn";
import { useSyncLocale, useT } from "../core/i18n";
import { type IslandApi, IslandContext, tabNavigation } from "../core/island";
import { canDismissTouchOpenedPanel, compactClickTarget, pointerOpenSource } from "../core/islandTouchDismiss";
import { expandedDimensions, suggestedSize } from "../core/moduleSizes";
import { isIslandOverlayPlugin } from "../core/plugins/appearancePlugin";
import { useAutomaticPluginChecks } from "../core/plugins/catalog";
import { PET_ID, petState } from "../core/plugins/coopanionHost";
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
import { LAUNCHER, useIslandController } from "../core/useIslandController";
import { useIslandDrag } from "../core/useIslandDrag";
import { builtinModules } from "../modules";
import { requestAskFocus } from "../modules/ask/store";
import { requestFindFocus } from "../modules/find/store";
import { AmbientBubbles, SideBubbles } from "./island/Bubbles";
import { islandContent } from "./island/content";
import { PanelMeasurement, usePanelHeight } from "./island/ExpandedPanelLayout";
import {
	ambientLayout,
	anchorIslandTop,
	balanceSideTasks,
	fitGeometry,
	fitTaskBubbleSize,
	geometry,
	MAC_CAMERA_BAND,
	monitorAmbientPlacement,
	scalePanelGeometry,
	sideIslandLayout,
	splitIslandTasks,
	uniformSidePillWidth,
	variantOf,
} from "./island/geometry";
import { MacCamera } from "./island/MacCamera";
import { NotchEars } from "./island/NotchEars";
import { PetSideIsland } from "./island/PetSideIsland";
import { PostUpdateNotice, usePostUpdateNotice } from "./island/PostUpdateNotice";
import { panelPresetFor } from "./island/panelPresets";
import { type PetAnchor, petPanelReserve, petPlacement } from "./island/petPlacement";
import { AttachedNotchRim, Rim } from "./island/Rim";
import { StatusRing } from "./island/StatusRing";
import { Surface, surfaceTint } from "./island/Surface";
import { useIslandFileDrop } from "./island/useIslandFileDrop";
import { useSwipeToDismiss } from "./island/useSwipeToDismiss";

// Clamp only the rendered translation. Motion keeps its spring velocity for
// interrupted restores, and the shell, ears and side bubbles share one transform.
function pinNotchTop({ y }: { y?: unknown }, generated: string) {
	return Number.parseFloat(String(y)) > 0 ? generated.replace(/translateY\([^)]+\)/, "").trim() || "none" : generated;
}

export function Island() {
	const plugins = useAvailableCommunityPlugins();
	const installed = useInstalledPlugins();
	const pet = petState.use();
	useAutomaticPluginChecks(installed);
	const t = useT();
	const statusReading = islandStatusRing.use();
	const navigation = tabNavigation.use();
	const ctl = useIslandController(builtinModules);
	const { primary, focused } = ctl;
	useEffect(() => {
		if (ctl.touchOpened && (ctl.mode === "hidden" || ctl.mode === "swallowed")) ctl.collapse();
	}, [ctl.touchOpened, ctl.mode, ctl.collapse]);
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
	const [panelSummaries, setPanelSummaries] = useState<Record<string, boolean>>({});
	const setPanelSummary = useCallback<NonNullable<IslandApi["setPanelSummary"]>>((id, summary) => {
		setPanelSummaries((current) => {
			if (current[id] === summary) return current;
			const next = { ...current };
			if (summary === undefined) delete next[id];
			else next[id] = summary;
			return next;
		});
	}, []);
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
	useTauriEvent("island://refresh-overlay", () =>
		setViewport({ width: window.innerWidth, height: window.innerHeight }),
	);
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
				frontendGeometry: collectFrontendGeometry(viewport),
			});
		}, 250);
		return () => window.clearTimeout(timer);
	}, [mode, look.style, taskCount, ctl.activeTasks.length, size.width, size.height, viewport]);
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
	const idleHeight = Math.round((geometry(v, look, "idle", undefined, macCompact).height * idleSize.height) / 100);
	const baseShellTop = anchorIslandTop(effectiveTop, taskbarAligned ? taskbarCenter : null, Math.max(1, idleHeight));
	// Leave room for the live pet's ears in floating mode, never detach the notch from the screen edge.
	const nativePetHeadroom = !attachedNotch && pet?.nativeDock ? Math.max(4, Math.round(idleHeight * 0.12) + 1) : 0;
	const shellTop = Math.max(baseShellTop, nativePetHeadroom);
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
	const panelId = ctl.launcher ? LAUNCHER : (focused?.module.id ?? null);
	const panelPreset = updateVersion
		? "compact"
		: panelPresetFor(panelId, ctl.hidePopupToolbar, panelId ? panelSummaries[panelId] : undefined);
	const notificationPreset =
		!updateVersion && !ctl.launcher && ctl.hidePopupToolbar ? focused?.view.notificationPreset : undefined;
	const specialPreset =
		!updateVersion && panelId === "music" ? (ctl.hidePopupToolbar ? "music-preview" : "music") : notificationPreset;
	const sideStatus = windows && resting && !(macCompact && macCompactHidden) ? status : null;
	const content = updateVersion
		? { key: "post-update", node: <PostUpdateNotice version={updateVersion} onClose={updateNotice.dismiss} /> }
		: islandContent(ctl, look, v, macCompact, navigation, toolbarStatus);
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
	const regular = big && !updateVersion && !ctl.hidePopupToolbar && (ctl.launcher || !focused?.view.standalonePanel);
	const panelDensity =
		!regular && windows && !macCompact && big ? readNumberSetting(s, windowsExpandedScaleSetting) / 100 : 1;
	const requested = scalePanelGeometry(
		geometry(v, look, mode, primary, macCompact, macCompactWidth, panelPreset, specialPreset),
		panelDensity,
	);
	const hint = regular ? plugins.find((p) => p.enabled && p.manifest.id === panelId)?.manifest.expandedSize : undefined;
	const preferred = suggestedSize(requested, hint);
	// Toolbar-free reminders need their own sample. A short alert must not inherit
	// a full tab's preset, saved height or previous measurement.
	const popup = big && !updateVersion && ctl.hidePopupToolbar && !!panelId && panelId !== INTELLIGENCE_MODULE_ID;
	const sampleKey = popup ? `popup:${panelId}` : regular ? panelId : null;
	const panel = usePanelHeight(sampleKey, preferred.height, size.height, popup);
	const dimensions = regular
		? expandedDimensions(s, panelId, { width: preferred.width, height: panel.height })
		: popup
			? { ...requested, height: panel.height }
			: requested;
	const baseGeometry =
		regular || popup
			? {
					...requested,
					width: dimensions.width,
					height: dimensions.height + (macCompact ? MAC_CAMERA_BAND : 0),
				}
			: requested;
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
	const monitorPlacement = monitorAmbientPlacement(
		mode,
		attachedNotch,
		visibleAmbientEntries.map((entry) => entry.module.id),
	);
	const ambientEntries =
		monitorPlacement === "hidden"
			? visibleAmbientEntries.filter((entry) => entry.module.id !== "monitor")
			: visibleAmbientEntries;
	const ambientCount = monitorPlacement === "embedded" ? 0 : Math.min(2, ambientEntries.length);
	const fitOptions = {
		widthPercent: regular ? 100 : size.width,
		heightPercent: regular || popup ? 100 : size.height,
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
	const ambientLeftExtra = ambientLayout(ambientCount, main.height, 0, attachedNotch).width;
	const viewportWidth = Math.max(1, viewport.width - 24 - ambientLeftExtra);
	const mainReserve = Math.min(desiredRight.rightExtra + (desiredLeft?.rightExtra ?? 0), viewportWidth * 0.58);
	// Keep the last committed idle/compact dimensions across peek, alerts and tab
	// changes. Only horizontal space follows the live shell as it springs open.
	const [restingPet, setRestingPet] = useState<PetAnchor | null>(null);
	const petPresent = !!pet && !pet.hidden;
	const petVisible =
		(pet?.place === "island" || pet?.place === "desktop") &&
		!pet.hidden &&
		!updateVersion &&
		mode !== "hidden" &&
		mode !== "swallowed" &&
		(!focused?.view.forceExpanded || pet.nativeDock) &&
		ctl.entries.some((e) => e.module.id === PET_ID);
	const petAnchor = {
		...(resting
			? { height: main.height, scale: taskBubbleSize.scale }
			: (restingPet ?? {
					height: Math.max(1, Math.min(idleHeight, fitOptions.maxHeight)),
					scale: fitTaskBubbleSize(idleSize.width, idleSize.height).scale,
				})),
		inkAspect: pet?.inkAspect,
	};
	const petAttached = !windows || macCompact;
	const petReserve = petVisible ? petPanelReserve(petAnchor, petAttached) : 0;
	const panelMaxWidth = Math.max(1, viewportWidth - (attachedNotch ? main.ear : 0) - mainReserve - petReserve);
	const g = fitGeometry(baseGeometry, { ...fitOptions, maxWidth: panelMaxWidth });
	const fluidPanel = !ctl.launcher && (resting ? primary : focused)?.module.id === "music";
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
	const ambient = ambientLayout(
		monitorPlacement === "embedded" ? 1 : ambientCount,
		g.height,
		leftTaskExtra || (attachedNotch ? g.ear : 0),
		attachedNotch,
	);
	const leftExtra = monitorPlacement === "embedded" || ambientCount === 0 ? 0 : ambient.width;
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
			x: leftExtra - ambient.offset - g.height - index * (ambient.gap + g.height),
			y: 0,
			width: g.height,
			height: g.height,
			shape: ambient.notch ? "notch" : "circle",
			radius: g.height / 2,
			radiusY: g.height / 2,
			role: "task",
		});
	}
	const petLayout = petVisible
		? petPlacement({
				mainWidth: g.width,
				anchor: petAnchor,
				viewportWidth: viewport.width,
				left: leftExtra,
				right: side.rightExtra,
				attached: petAttached,
			})
		: null;
	const petSide = petLayout?.side;
	useLayoutEffect(() => {
		if (!petPresent) setRestingPet(null);
		else if (resting) setRestingPet({ height: main.height, scale: taskBubbleSize.scale, side: petSide });
	}, [petPresent, resting, main.height, taskBubbleSize.scale, petSide]);
	const leftGroupExtra = petLayout?.side === "left" ? petLayout.offset + petLayout.width : leftExtra;
	const rightGroupExtra = petLayout?.side === "right" ? petLayout.offset + petLayout.width : side.rightExtra;
	const groupWidth = leftGroupExtra + g.width + rightGroupExtra;
	for (const rect of separatedRects) rect.x += leftGroupExtra - leftExtra;
	if (petLayout) {
		separatedRects.push({
			x:
				petLayout.side === "right"
					? leftGroupExtra + g.width + petLayout.offset
					: leftGroupExtra - petLayout.offset - petLayout.width,
			y: petLayout.top,
			width: petLayout.width,
			height: petLayout.height,
			radius: petLayout.height / 2,
			radiusY: petLayout.height / 2,
			shape: "pill",
			role: "task",
		});
	}
	const overlayLayout: IslandOverlayLayout = {
		mode,
		style: windows ? "windows" : "dynamic",
		attachedNotch,
		macCompact,
		separated:
			Boolean(petLayout) ||
			side.rects.some((rect) => rect.role === "task") ||
			leftSide.rects.some((rect) => rect.role === "task"),
		groupWidth,
		groupHeight: Math.max(g.height, ...separatedRects.map((rect) => rect.y + rect.height)),
		notch: attachedNotch ? { ear: g.ear, earHeight: g.earHeight, radius: g.radius, radiusY: g.radiusY } : undefined,
		main: {
			x: leftGroupExtra,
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
	const dismissOnOutsideTap =
		canDismissTouchOpenedPanel(ctl.mode, ctl.touchOpened, ctl.hidePopupToolbar || Boolean(updateVersion)) &&
		!avoidanceHidden;
	useHitRects(islandLook.blurEffect, !attachedNotch, avoidanceHidden, dismissOnOutsideTap);
	const hidden = !macCompact && mode === "hidden";
	const swallowed = !macCompact && mode === "swallowed";
	const anchorOnly = macCompact && (mode === "hidden" || mode === "swallowed");
	const compactTarget = compactClickTarget(mode, primary?.module.id, windows);
	const intelligencePanel = mode === "expanded" && !ctl.launcher && focused?.module.id === INTELLIGENCE_MODULE_ID;
	const contentTop = macCompact && big && !intelligencePanel ? MAC_CAMERA_BAND : 0;
	const transition = reducedMotion
		? { duration: 0.01 }
		: regular
			? { ...v.expandTransition, height: { type: "spring" as const, stiffness: 520, damping: 46, mass: 1 } }
			: big
				? v.expandTransition
				: v.collapseSpring;

	const drag = useIslandDrag({
		floating: windows && !macCompact,
		reducedMotion: Boolean(reducedMotion),
		width: g.width,
		leftExtra: leftGroupExtra,
		rightExtra: rightGroupExtra,
		centerSideBubbles: side.rects.length > 0 || leftSide.rects.length > 0,
		canReturn: !big,
		onDragChange: ctl.lockHover,
	});
	const swipe = useActivitySwipe({ enabled: ctl.swipeEnabled, onSwipe: ctl.swipeTask, lockHover: ctl.lockHover });
	const [blurDismissal, setBlurDismissal] = useState(false);
	useEffect(() => {
		if (big) setBlurDismissal(false);
	}, [big]);

	const dismissPanel = () => {
		if (!big || avoidanceHidden) return;
		setBlurDismissal(true);
		if (updateVersion) updateNotice.clear();
		ctl.dismiss();
	};
	useSwipeToDismiss(swipe.shellRef, big && !avoidanceHidden, dismissPanel);
	useTauriEvent("island://outside-tap", () => {
		// A native event may have been queued before a reminder took over.
		if (dismissOnOutsideTap) dismissPanel();
	});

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
	useTauriEvent("island://toggle-panel", () => {
		if (
			mode === "hidden" ||
			mode === "swallowed" ||
			hideMacCompact ||
			ctl.hidePopupToolbar ||
			focused?.view.forceExpanded
		)
			return;
		if (mode === "expanded") ctl.collapse();
		else {
			setAvoiding(false);
			ctl.expand();
		}
	});
	useTauriEvent("island://reveal", () => {
		if (mode === "hidden" || mode === "swallowed" || hideMacCompact) return;
		setAvoiding(false);
		ctl.expand();
	});

	const api: IslandApi = useMemo(
		() => ({ mode, tab: ctl.tab, expand: ctl.expand, collapse: ctl.collapse, keepOpen: ctl.keepOpen, setPanelSummary }),
		[mode, ctl.tab, ctl.expand, ctl.collapse, ctl.keepOpen, setPanelSummary],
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
	const bubble = { transition, look: islandLook, showRim: showCompactRim, onOpen: ctl.expand };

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
					transformTemplate={attachedNotch && !swallowed && !hideMacCompact ? pinNotchTop : undefined}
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
						}}
						onPointerMove={(event) => {
							if (ctl.touchOpened && event.pointerType === "mouse" && (event.movementX || event.movementY))
								ctl.releaseTouch();
						}}
						onUpdate={drag.onShellUpdate}
						onKeyDown={(event) => {
							if (event.key === "Escape" && big && !event.defaultPrevented) {
								ctl.collapse();
							}
						}}
						onWheel={updateVersion ? undefined : ctl.onWheel}
						initial={false}
						animate={{
							width: g.width,
							height: g.height,
							opacity: hidden ? 0 : 1,
							y: hidden ? -g.height - 12 - shellTop : 0,
						}}
						transition={transition}
						onClick={(event) => {
							if (event.defaultPrevented) return;
							const source = pointerOpenSource((event.nativeEvent as PointerEvent).pointerType);
							if (resting || mode === "peek") {
								ctl.expand(mode === "peek" ? focused?.module.id : compactTarget, source);
								return;
							}
							// Do not intercept controls or let a background tap skip an automatic reminder.
							if (
								dismissOnOutsideTap &&
								source === "touch" &&
								event.target instanceof Element &&
								!event.target.closest(
									"button, a, input, textarea, select, label, [contenteditable], [role], [tabindex], [data-no-drag]",
								)
							) {
								dismissPanel();
							}
						}}
						onMouseEnter={() => {
							if (
								(!isTauri || ctl.pointerHoverArmed) &&
								!ctl.swipeEnabled &&
								macCompact &&
								compactTarget !== "music" &&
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
							data-custom-height={("fixedHeight" in dimensions && dimensions.fixedHeight) || undefined}
							data-panel-preset={big ? panelPreset : undefined}
							data-notification-preset={big ? notificationPreset : undefined}
							{...(hidden || swallowed || anchorOnly || hideMacCompact ? {} : { "data-hit": true })}
							data-hit-tight={big || undefined}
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
							{attachedNotch && !intelligencePanel && <NotchEars {...g} tint={tint} transition={transition} hit />}
							<Surface
								g={g}
								big={big}
								look={islandLook}
								transition={transition}
								contentKey={content.key}
								blurOnExit={blurDismissal && !big}
								contentTop={contentTop}
								unpainted={intelligencePanel}
								fluidContent={fluidPanel}
								density={panelDensity}
								macCompact={macCompact}
								macCompactInline={macCompact && mode === "compact"}
								rim={intelligencePanel ? null : rim}
							>
								<PanelMeasurement.Provider value={sampleKey ? panel.report : null}>
									{content.node}
								</PanelMeasurement.Provider>
							</Surface>
							{attachedNotch && !intelligencePanel && !macCompact && big && (
								<AttachedNotchRim
									look={look}
									width={g.width}
									height={g.height}
									ear={g.ear}
									earHeight={g.earHeight}
									radius={g.radius}
									radiusY={g.radiusY}
								/>
							)}
							{macCompact && macCameraVisible && !intelligencePanel && <MacCamera />}
						</div>

						<AmbientBubbles
							entries={ctl.entries}
							excludeIds={[
								...(mode === "compact" ? [primary?.module.id, ...sideTasks.map((st) => st.item.module.id)] : []),
								...(monitorPlacement === "hidden" ? ["monitor"] : []),
							]}
							visible={resting}
							layout={ambient}
							embedded={monitorPlacement === "embedded"}
							hoverEnabled={!isTauri || ctl.pointerHoverArmed}
							{...bubble}
						/>
						<SideBubbles
							row={leftSide}
							side="left"
							look={islandLook}
							showRim={showCompactRim}
							tint={tint}
							swipeEnabled={ctl.swipeEnabled}
							hoverEnabled={!isTauri || ctl.pointerHoverArmed}
							transition={v.shellSpring}
							onOpen={ctl.expand}
							onSelect={ctl.selectPrimaryTask}
						/>
						<SideBubbles
							row={side}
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
							onSelect={ctl.selectPrimaryTask}
						/>
						<AnimatePresence initial={false}>
							{petLayout && !avoidanceHidden && !anchorOnly && !hideMacCompact && (
								<PetSideIsland
									key={PET_ID}
									layout={petLayout}
									headroom={shellTop + petLayout.top}
									look={islandLook}
									rim={showCompactRim}
									transition={v.shellSpring}
								/>
							)}
						</AnimatePresence>
						{festivePlugin && mode !== "hidden" && mode !== "swallowed" && (
							<div
								aria-hidden="true"
								className="pointer-events-none absolute top-0 z-30 overflow-visible"
								style={{ left: -leftGroupExtra, width: overlayLayout.groupWidth, height: overlayLayout.groupHeight }}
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

function collectFrontendGeometry(viewport: { width: number; height: number }) {
	const root = document.documentElement;
	const surface = document.querySelector<HTMLElement>("[data-island-surface]");
	const rect = surface?.getBoundingClientRect();
	const style = surface ? getComputedStyle(surface) : null;
	return {
		viewportWidth: viewport.width,
		viewportHeight: viewport.height,
		devicePixelRatio: window.devicePixelRatio,
		documentClientWidth: root.clientWidth,
		documentClientHeight: root.clientHeight,
		documentScrollWidth: root.scrollWidth,
		documentScrollHeight: root.scrollHeight,
		surface:
			rect && style
				? {
						x: rect.x,
						y: rect.y,
						width: rect.width,
						height: rect.height,
						borderRadius: style.borderRadius,
						overflow: style.overflow,
						clipPath: style.clipPath,
						transform: style.transform,
					}
				: null,
	};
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
