import { motion, useIsPresent, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";
import type { Appearance } from "../../core/appearance";
import { cn } from "../../core/cn";
import type { TabNavigationOptions } from "../../core/island";
import { INTELLIGENCE_MODULE_ID } from "../../core/shortcuts";
import type { IslandController } from "../../core/useIslandController";
import { IdleClock } from "../IdleClock";
import type { Variant } from "./geometry";
import { Launcher } from "./Launcher";
import { Tabs } from "./Tabs";

/** The module scrolls inside a fixed shell. The toolbar stays mounted on tab changes. */
function Panel({ children, duration }: { children: ReactNode; duration: number }) {
	const reducedMotion = useReducedMotion();
	return (
		<motion.div
			className="island-panel min-h-0 flex-1 overflow-y-auto no-scrollbar select-none"
			data-scroll
			initial={{ opacity: reducedMotion || !duration ? 1 : 0 }}
			animate={{ opacity: 1 }}
			transition={{ duration: duration / 1000 }}
		>
			<div className="island-panel-body">{children}</div>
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
}: {
	ctl: IslandController;
	look: Appearance;
	v: Variant;
	navigation: TabNavigationOptions | null;
	status: ReactNode;
}) {
	const { focused } = ctl;
	const isPresent = useIsPresent();
	const windows = look.style === "windows";
	const music = !ctl.launcher && focused?.module.id === "music";
	const bottom = v.tabsAtBottom && !music;
	const duration = navigation?.fadeDurationMs ?? 0;
	const panelKey = ctl.launcher ? "launcher" : (focused?.module.id ?? "idle");

	if (!ctl.launcher && focused?.view.standalonePanel) {
		return (
			<div
				className="flex h-full min-h-0 flex-col overflow-hidden"
				data-island-standalone-panel
				inert={focused.module.id === INTELLIGENCE_MODULE_ID && !isPresent}
			>
				<Panel key={panelKey} duration={duration}>
					{focused.view.expanded}
				</Panel>
			</div>
		);
	}

	const tabs = !ctl.hidePopupToolbar && (
		<Tabs
			entries={ctl.tabs}
			current={ctl.tab}
			onSelect={(id, fromHover) => {
				ctl.setTab(id);
				if (!fromHover) ctl.expand(id);
			}}
			onReorder={ctl.reorderTabs}
			iconsOnly={windows}
			bottom={bottom}
			transition={v.shellSpring}
			navigation={navigation}
			extra={ctl.launcher ? undefined : focused?.view.tabBarExtra}
			status={status}
			restoreHidden={ctl.hiddenTaskCount ? ctl.restoreHiddenTasks : undefined}
		/>
	);

	return (
		<div
			className="island-panel-shell flex h-full min-h-0 flex-col overflow-hidden"
			data-music-panel-shell={music || undefined}
			data-toolbar-bottom={bottom || undefined}
		>
			{tabs && (
				<div className={cn("shrink-0", bottom && "order-last")} data-music-panel-nav={music || undefined}>
					{tabs}
				</div>
			)}
			<Panel key={panelKey} duration={duration}>
				{ctl.launcher ? <Launcher entries={ctl.entries} onSelect={ctl.setTab} /> : focused?.view.expanded}
			</Panel>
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
			key: !ctl.launcher && focused?.view.standalonePanel ? `reminder:${focused.module.id}` : "big",
			node: <IslandExpandedShell ctl={ctl} look={look} v={v} navigation={navigation} status={status} />,
		};
	}

	if (windows && look.idleClock && (mode === "idle" || mode === "swallowed")) {
		return { key: "clock", node: <IdleClock /> };
	}

	return { key: "idle", node: null };
}
