import { motion, useReducedMotion } from "motion/react";
import { type ReactNode, type RefObject, useLayoutEffect, useRef } from "react";
import type { Appearance } from "../../core/appearance";
import { cn } from "../../core/cn";
import type { TabNavigationOptions } from "../../core/island";
import type { IslandController } from "../../core/useIslandController";
import { IdleClock } from "../IdleClock";
import type { Variant } from "./geometry";
import { Launcher } from "./Launcher";
import { Tabs } from "./Tabs";

export type PanelHeightReport = (key: string, height: number | null, toolbarHeight: number) => void;

function readToolbarHeight(nav: HTMLElement | null) {
	const bar = nav?.firstElementChild as HTMLElement | null;
	if (!bar) return 0;
	const barStyle = getComputedStyle(bar);
	return (
		bar.offsetHeight + (Number.parseFloat(barStyle.marginTop) || 0) + (Number.parseFloat(barStyle.marginBottom) || 0)
	);
}

/** 内容单独淡入，导航栏和共享滑块在切换时保持挂载。 */
function Panel({
	panelKey,
	shellRef,
	navRef,
	onMeasure,
	children,
	duration,
}: {
	panelKey: string;
	shellRef: RefObject<HTMLDivElement | null>;
	navRef?: RefObject<HTMLDivElement | null>;
	onMeasure?: PanelHeightReport;
	children: ReactNode;
	duration: number;
}) {
	const reducedMotion = useReducedMotion();
	const measureRef = useRef<HTMLDivElement>(null);

	useLayoutEffect(() => {
		if (!onMeasure) return;
		const el = measureRef.current;
		if (!el) return;
		let lastHeight: number | null | undefined;
		let lastToolbarHeight: number | undefined;
		const update = () => {
			const firstChild = el.firstElementChild;
			const toolbarHeight = readToolbarHeight(navRef?.current ?? null);
			const shellStyle = shellRef.current ? getComputedStyle(shellRef.current) : null;
			const padding =
				(Number.parseFloat(shellStyle?.paddingTop ?? "") || 0) +
				(Number.parseFloat(shellStyle?.paddingBottom ?? "") || 0);
			const next =
				firstChild?.hasAttribute("data-panel-fill") === true
					? null
					: Math.ceil(el.offsetHeight + padding + toolbarHeight);
			if (next === lastHeight && toolbarHeight === lastToolbarHeight) return;
			lastHeight = next;
			lastToolbarHeight = toolbarHeight;
			onMeasure(panelKey, next, toolbarHeight);
		};
		update();
		const observer = new ResizeObserver(update);
		observer.observe(el);
		const mutationObserver = new MutationObserver(update);
		mutationObserver.observe(el, {
			childList: true,
			subtree: true,
			attributes: true,
			attributeFilter: ["data-panel-fill"],
		});
		const bar = navRef?.current?.firstElementChild;
		if (bar) observer.observe(bar);
		return () => {
			observer.disconnect();
			mutationObserver.disconnect();
		};
	}, [panelKey, shellRef, navRef, onMeasure]);

	return (
		<motion.div
			className="island-panel min-h-0 flex-1 overflow-y-auto no-scrollbar select-none"
			data-scroll
			initial={{ opacity: reducedMotion || !duration ? 1 : 0 }}
			animate={{ opacity: 1 }}
			transition={{ duration: duration / 1000 }}
		>
			<div ref={measureRef} className="island-panel-measure">
				{children}
			</div>
		</motion.div>
	);
}

/** 展开状态共用外层 key，模块内容单独过渡，让导航栏保持连续。 */
export function IslandExpandedShell({
	ctl,
	look,
	v,
	navigation,
	status,
	onMeasure,
	popupToolbar,
}: {
	ctl: IslandController;
	look: Appearance;
	v: Variant;
	navigation: TabNavigationOptions | null;
	status: ReactNode;
	onMeasure?: PanelHeightReport;
	popupToolbar: { hidden: boolean; offset: number };
}) {
	const shellRef = useRef<HTMLDivElement>(null);
	const navRef = useRef<HTMLDivElement>(null);
	const { focused } = ctl;
	const windows = look.style === "windows";
	const panelKey = ctl.launcher ? "launcher" : (focused?.module.id ?? "idle");

	if (!ctl.popup && !ctl.launcher && focused?.view.standalonePanel) {
		return (
			<div ref={shellRef} className="flex h-full min-h-0 flex-col overflow-hidden" data-island-standalone-panel>
				<Panel panelKey={panelKey} shellRef={shellRef} onMeasure={onMeasure} duration={navigation?.fadeDurationMs ?? 0}>
					{focused.view.expanded}
				</Panel>
			</div>
		);
	}

	const tabs = (
		<div
			ref={navRef}
			className={popupToolbar.hidden ? "pointer-events-none invisible absolute inset-x-5" : "contents"}
			style={popupToolbar.hidden ? { [v.tabsAtBottom ? "bottom" : "top"]: popupToolbar.offset } : undefined}
			inert={popupToolbar.hidden}
			data-music-panel-nav
		>
			<Tabs
				entries={ctl.tabs}
				current={ctl.tab}
				onSelect={(id, fromHover) => {
					ctl.setTab(id);
					if (!fromHover) ctl.expand(id);
				}}
				onReorder={ctl.reorderTabs}
				iconsOnly={windows}
				bottom={v.tabsAtBottom}
				transition={v.shellSpring}
				navigation={navigation}
				extra={ctl.launcher ? undefined : focused?.view.tabBarExtra}
				status={status}
				restoreHidden={ctl.hiddenTaskCount ? ctl.restoreHiddenTasks : undefined}
				backdropBlurred={look.blurEffect !== "none"}
				popup={ctl.popup}
				hidden={popupToolbar.hidden}
			/>
		</div>
	);

	return (
		<div
			ref={shellRef}
			className={cn("relative flex h-full flex-col px-5 pt-3.5 pb-3.5 overflow-hidden", v.tabsAtBottom && "pb-2.5")}
			data-music-panel-shell={!ctl.launcher && focused?.module.id === "music" ? true : undefined}
		>
			{!v.tabsAtBottom && tabs}
			<Panel
				key={panelKey}
				panelKey={panelKey}
				shellRef={shellRef}
				navRef={navRef}
				onMeasure={onMeasure}
				duration={navigation?.fadeDurationMs ?? 0}
			>
				{ctl.launcher ? <Launcher entries={ctl.entries} onSelect={ctl.setTab} /> : focused?.view.expanded}
			</Panel>
			{v.tabsAtBottom && tabs}
		</div>
	);
}

/** 展开状态共用外层 key，模块内容单独过渡，让导航栏保持连续。 */
export function islandContent(
	ctl: IslandController,
	look: Appearance,
	v: Variant,
	macCompact = false,
	navigation: TabNavigationOptions | null = null,
	status: ReactNode = null,
	onMeasure?: PanelHeightReport,
	popupToolbar = { hidden: false, offset: 0 },
): { key: string; node: ReactNode } {
	const { mode, primary, focused } = ctl;
	const windows = look.style === "windows";

	if (mode === "compact" && primary?.view.compact) {
		const compactProgress =
			typeof primary.view.compact.progress === "number" && Number.isFinite(primary.view.compact.progress)
				? Math.max(0, Math.min(100, primary.view.compact.progress))
				: null;
		return {
			key: `compact:${primary.module.id}`,
			node: (
				<div
					data-music-compact-shell={primary.view.compact.content !== undefined || undefined}
					className={cn(
						"relative flex h-full items-center justify-between",
						macCompact ? "gap-1 px-0" : "gap-1 pr-2 pl-2",
					)}
				>
					{primary.view.compact.content ?? (
						<div className="flex min-w-0 flex-1 items-center justify-between gap-2">
							<div className={cn("flex min-w-0 flex-1 items-center", macCompact ? "gap-1" : "gap-2")}>
								{primary.view.compact.left}
							</div>
							<div className={cn("flex shrink-0 items-center justify-end", macCompact ? "gap-1" : "gap-2")}>
								{primary.view.compact.right}
							</div>
						</div>
					)}
					{compactProgress !== null && (
						<div
							aria-hidden
							className="pointer-events-none absolute inset-x-3 bottom-[2px] h-[2px] overflow-hidden rounded-full bg-white/10"
						>
							<div
								className="h-full rounded-full transition-[width] duration-300"
								style={{
									width: `${compactProgress}%`,
									backgroundColor: primary.view.accent || "#a9a49b",
								}}
							/>
						</div>
					)}
				</div>
			),
		};
	}

	if ((mode === "expanded" || mode === "peek") && (focused || ctl.launcher)) {
		return {
			// Keep the toolbar mounted while the panel content changes underneath it.
			key: !ctl.popup && !ctl.launcher && focused?.view.standalonePanel ? `reminder:${focused.module.id}` : "big",
			node: (
				<IslandExpandedShell
					ctl={ctl}
					look={look}
					v={v}
					navigation={navigation}
					status={status}
					onMeasure={onMeasure}
					popupToolbar={popupToolbar}
				/>
			),
		};
	}

	if (windows && look.idleClock && (mode === "idle" || mode === "swallowed")) {
		return { key: "clock", node: <IdleClock /> };
	}

	return { key: "idle", node: null };
}
