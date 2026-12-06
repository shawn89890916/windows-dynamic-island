import { useEffect, useRef } from "react";
import { useTauriEvent } from "../../../core/bridge";
import { cn } from "../../../core/cn";
import { LEVEL_EVENT } from "../hooks/useMusic";

const WEIGHTS = [0.6, 0.9, 1, 0.8, 0.55];
const FLOOR = 0;

export function shouldRenderVisualizer(inViewport: boolean, documentVisible: boolean, islandHidden: boolean) {
	return inViewport && documentVisible && !islandHidden;
}

/**
 * Audio bars driven by the music level event. Rendering pauses when the island
 * is outside the viewport or its WebView is hidden.
 */
export function Visualizer({
	playing,
	color,
	height = 22,
	barWidth = 3,
	className,
}: {
	playing: boolean;
	color: string;
	height?: number;
	barWidth?: number;
	className?: string;
}) {
	const host = useRef<HTMLDivElement>(null);
	const bars = useRef<(HTMLSpanElement | null)[]>([]);
	const raw = useRef(0);

	useTauriEvent<number>(LEVEL_EVENT, (level) => {
		raw.current = level;
	});

	useEffect(() => {
		const element = host.current;
		if (!element) return;
		let raf = 0;
		let inViewport = !("IntersectionObserver" in window);
		let t = 0;
		let peak = 0.05;
		let avg = 0;
		const current = WEIGHTS.map(() => FLOOR);
		const islandShell = element.closest<HTMLElement>("[data-island-shell]");
		const canRender = () =>
			shouldRenderVisualizer(
				inViewport,
				document.visibilityState === "visible",
				islandShell?.dataset.islandNotVisible === "true",
			);
		const stop = () => {
			if (!raf) return;
			cancelAnimationFrame(raf);
			raf = 0;
		};
		const start = () => {
			if (canRender() && !raf) raf = requestAnimationFrame(loop);
		};
		const loop = () => {
			raf = 0;
			if (!canRender()) return;
			t += 1;
			const level = playing ? raw.current : 0;
			peak = Math.max(level, peak * 0.995, 0.02);
			avg += (level - avg) * 0.05;
			const norm = level / peak;
			const punch = Math.max(0, (level - avg) / peak) * 2.2;
			const energy = level < 0.004 ? 0 : Math.min(1, norm * 0.55 + punch);

			current.forEach((v, i) => {
				const wobble = 0.7 + 0.3 * Math.sin(t / (4 + i * 1.3) + i * 2.1);
				const goal = Math.max(FLOOR, energy * WEIGHTS[i] * wobble);
				const k = goal > v ? 0.5 : 0.14;
				current[i] = v + (goal - v) * k;
				const el = bars.current[i];
				if (el) el.style.height = `${(barWidth + (height - barWidth) * current[i]).toFixed(1)}px`;
			});
			start();
		};

		const observer =
			"IntersectionObserver" in window
				? new IntersectionObserver(([entry]) => {
						inViewport = Boolean(entry?.isIntersecting && entry.intersectionRatio > 0);
						if (canRender()) start();
						else stop();
					})
				: undefined;
		observer?.observe(element);
		const onVisibilityChange = () => {
			if (canRender()) start();
			else stop();
		};
		const islandVisibilityObserver = islandShell ? new MutationObserver(onVisibilityChange) : undefined;
		if (islandVisibilityObserver && islandShell) {
			islandVisibilityObserver.observe(islandShell, {
				attributes: true,
				attributeFilter: ["data-island-not-visible"],
			});
		}
		document.addEventListener("visibilitychange", onVisibilityChange);
		if (canRender()) start();
		return () => {
			stop();
			observer?.disconnect();
			islandVisibilityObserver?.disconnect();
			document.removeEventListener("visibilitychange", onVisibilityChange);
		};
	}, [playing, height, barWidth]);

	return (
		<div ref={host} className={cn("flex items-center", className)} style={{ height, gap: barWidth * 0.75 }}>
			{WEIGHTS.map((_, i) => (
				<span
					className="flex-none transition-[background] duration-600 ease-[ease]"
					// biome-ignore lint/suspicious/noArrayIndexKey: fixed number of bars, never reordered
					key={i}
					ref={(el) => {
						bars.current[i] = el;
					}}
					style={{
						width: barWidth,
						height: barWidth,
						borderRadius: barWidth,
						background: color,
						boxShadow: `0 0 10px ${color}55`,
					}}
				/>
			))}
		</div>
	);
}
