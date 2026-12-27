import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "motion/react";
import { createContext, type ReactNode, useCallback, useContext, useLayoutEffect, useRef, useState } from "react";
import { PANEL_PRESETS } from "./panelPresets";

type Measure = (height: number | null) => void;
export const PanelMeasurement = createContext<Measure | null>(null);

export function measuredHeight(natural: number | null, fallback: number, capPercent: number, popup: boolean) {
	const scaled = (fallback * capPercent) / 100;
	if (natural === null) return popup ? scaled : Math.max(116, Math.ceil(scaled));
	const cap = (PANEL_PRESETS.spacious.height * capPercent) / 100;
	return Math.max(popup ? 64 : 116, Math.ceil(Math.min(natural, cap)));
}

export function usePanelHeight(key: string | null, fallback: number, capPercent: number, popup = false) {
	const [sample, setSample] = useState<{ key: string | null; height: number | null }>();
	const report = useCallback(
		(height: number | null) => {
			if (!key) return;
			setSample((old) => (old?.key === key && old.height === height ? old : { key, height }));
		},
		[key],
	);
	const natural = key && sample?.key === key ? sample.height : null;
	return { report, height: measuredHeight(natural, fallback, capPercent, popup) };
}

function Body({ children }: { children: ReactNode }) {
	const body = useRef<HTMLDivElement>(null);
	const report = useContext(PanelMeasurement);
	const present = useIsPresent();
	useLayoutEffect(() => {
		const el = body.current;
		if (!el || !report || !present) return;
		const shell = el.closest<HTMLElement>(".island-panel-shell, [data-island-standalone-panel]");
		if (!shell) return;
		const nav = shell.querySelector<HTMLElement>("[data-panel-nav]");
		let timer = 0;
		let previous: number | null | undefined;
		const measure = () => {
			// A fill widget sizes itself to the host. Never feed its animated height back to the shell.
			const fill = el.matches(":has(> :is([data-panel-fill], .h-full))");
			if (fill && previous === null) return;
			const style = getComputedStyle(shell);
			const next = fill
				? null
				: el.offsetHeight + (nav?.offsetHeight ?? 0) + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
			if (next === previous) return;
			const first = previous === undefined;
			previous = next;
			window.clearTimeout(timer);
			if (first) report(next);
			else timer = window.setTimeout(() => report(next), 90);
		};
		measure();
		const resize = new ResizeObserver(measure);
		resize.observe(el);
		if (nav) resize.observe(nav);
		return () => {
			resize.disconnect();
			window.clearTimeout(timer);
		};
	}, [report, present]);
	return (
		<div inert={!present} ref={body} className="island-panel-body">
			{children}
		</div>
	);
}

export function ExpandedPanelLayout({
	children,
	duration,
	panelKey,
}: {
	children: ReactNode;
	duration: number;
	panelKey: string;
}) {
	const fade = useReducedMotion() ? 0 : Math.min(0.16, duration / 1000);
	return (
		<div className="relative min-h-0 flex-1 overflow-hidden">
			<AnimatePresence initial={false}>
				<motion.div
					key={panelKey}
					className="island-panel absolute inset-0 overflow-y-auto no-scrollbar select-none"
					data-scroll
					initial={{ opacity: fade ? 0.55 : 1 }}
					animate={{ opacity: 1 }}
					exit={{ opacity: 0, pointerEvents: "none" }}
					transition={{ duration: fade }}
				>
					<Body>{children}</Body>
				</motion.div>
			</AnimatePresence>
		</div>
	);
}
