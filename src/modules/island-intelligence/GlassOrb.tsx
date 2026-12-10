import { type CSSProperties, useEffect, useRef, useState } from "react";
import { createGlassRenderer } from "./glassRenderer";

export type GlassOrbPhase = "idle" | "activating" | "listening" | "thinking" | "speaking" | "dismissing";
type Props = {
	phase: GlassOrbPhase;
	level?: number;
	levelAt?: number;
	intensity?: number;
	speed?: number;
	reduceMotion?: boolean;
	alignTop?: boolean;
	style?: CSSProperties;
	className?: string;
};

const easing = (t: number) => t * t * (3 - 2 * t);
const unit = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0);

export function GlassOrb({
	phase,
	level = 0,
	levelAt = 0,
	intensity = 65,
	speed = 50,
	reduceMotion = false,
	alignTop = false,
	style,
	className,
}: Props) {
	const canvas = useRef<HTMLCanvasElement>(null);
	const settings = useRef({ phase, level, levelAt, intensity, speed });
	const redraw = useRef<() => void>(undefined);
	const [ready, setReady] = useState(false);
	useEffect(() => {
		const previous = settings.current;
		settings.current = { phase, level, levelAt, intensity, speed };
		if (previous.phase !== phase || previous.intensity !== intensity || previous.speed !== speed) redraw.current?.();
	}, [phase, level, levelAt, intensity, speed]);

	useEffect(() => {
		const surface = canvas.current;
		if (!surface) return;
		const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
		let reduced = reduceMotion || preference.matches;
		let renderer: ReturnType<typeof createGlassRenderer>;
		let frame = 0;
		let previous = 0;
		let started = performance.now();
		let clock = 0;
		let morph = 0;
		let velocity = 0;
		let fade = 0;
		let intro = 0;
		let smoothed = 0;
		let state: GlassOrbPhase | undefined;
		let visible = true;
		const stop = () => {
			cancelAnimationFrame(frame);
			frame = 0;
		};
		const request = () => {
			if (renderer && visible && !document.hidden && !frame) frame = requestAnimationFrame(paint);
		};
		const paint = (now: number) => {
			frame = 0;
			if (!renderer || !visible || document.hidden) return;
			if (!reduced && previous && now - previous < 29) {
				request();
				return;
			}
			const current = settings.current;
			if (state !== current.phase) {
				if (state === undefined && current.phase === "idle") {
					morph = 1;
					fade = 0.5;
					intro = 0.65;
				}
				state = current.phase;
				started = now;
			}
			const delta = previous ? Math.min(0.064, (now - previous) / 1000) : 0.016;
			previous = now;
			const closing = state === "dismissing";
			const target = closing ? 0 : 1;
			if (reduced) {
				morph = target;
				velocity = 0;
			} else {
				// Original demo spring: k=450, damping=28, mass=1; four substeps.
				const step = Math.min(delta, 0.033) / 4;
				for (let i = 0; i < 4; i++) {
					velocity += (-450 * (morph - target) - 28 * velocity) * step;
					morph += velocity * step;
				}
				if (Math.abs(velocity) < 0.0001 && Math.abs(morph - target) < 0.0001) {
					morph = target;
					velocity = 0;
				}
				if (!closing && morph > 0.99) {
					fade = Math.min(0.5, fade + delta);
					clock -= delta * 2.7 * (0.3 + unit(current.speed / 100) * 1.4);
					if (fade >= 0.5) intro = Math.min(0.65, intro + delta);
				} else if (closing) {
					fade = Math.max(0, fade - delta * (0.5 / 0.16));
					intro = 0;
					clock = 0;
				}
			}
			const voice = state === "listening" || state === "speaking";
			const audio = voice && now - current.levelAt < 300 ? unit(current.level) : 0;
			smoothed += (audio - smoothed) * (1 - Math.exp(-delta / (audio > smoothed ? 0.06 : 0.19)));
			const alpha = closing ? (reduced ? 0 : 1 - easing(unit((now - started) / 220))) : 1;
			renderer.draw(
				reduced ? -1.35 : clock,
				reduced ? 0 : smoothed,
				unit(current.intensity / 100),
				alpha,
				reduced ? 1 : easing(fade / 0.5),
				reduced ? 1 : intro / 0.65,
				morph,
			);
			if (!reduced && alpha > 0 && (state !== "idle" || morph !== 1 || intro < 0.65)) request();
		};
		const resize = () => {
			const bounds = surface.getBoundingClientRect();
			const dpr = Math.min(1.5, window.devicePixelRatio || 1);
			const w = Math.min(800, Math.max(1, Math.round(bounds.width * dpr)));
			const h = Math.min(640, Math.max(1, Math.round(bounds.height * dpr)));
			if (surface.width !== w) surface.width = w;
			if (surface.height !== h) surface.height = h;
			request();
		};
		const init = () => {
			renderer = createGlassRenderer(surface, alignTop);
			setReady(Boolean(renderer));
			resize();
		};
		const lose = (event: Event) => {
			event.preventDefault();
			stop();
			renderer = undefined;
			setReady(false);
		};
		const visibility = () => {
			previous = 0;
			if (document.hidden) stop();
			else request();
		};
		const motion = () => {
			reduced = reduceMotion || preference.matches;
			request();
		};
		redraw.current = request;
		init();
		const sizeObserver = new ResizeObserver(resize);
		sizeObserver.observe(surface);
		const observer = new IntersectionObserver(([entry]) => {
			visible = Boolean(entry?.isIntersecting);
			previous = 0;
			if (visible) request();
			else stop();
		});
		observer.observe(surface);
		surface.addEventListener("webglcontextlost", lose);
		surface.addEventListener("webglcontextrestored", init);
		document.addEventListener("visibilitychange", visibility);
		preference.addEventListener("change", motion);
		return () => {
			redraw.current = undefined;
			stop();
			sizeObserver.disconnect();
			observer.disconnect();
			surface.removeEventListener("webglcontextlost", lose);
			surface.removeEventListener("webglcontextrestored", init);
			document.removeEventListener("visibilitychange", visibility);
			preference.removeEventListener("change", motion);
			renderer?.dispose();
		};
	}, [alignTop, reduceMotion]);

	return (
		<div
			data-intelligence-glass={ready ? "webgl" : "fallback"}
			data-phase={phase}
			className={className}
			style={{ ...style, pointerEvents: "none" }}
			aria-hidden="true"
		>
			{!ready && phase !== "dismissing" && (
				<svg
					viewBox="0 0 160 124"
					className="absolute inset-0 size-full"
					style={alignTop ? { transform: "translateY(-10.3%)" } : undefined}
					aria-hidden="true"
				>
					<path
						d="M13 58C13 23 32 13 80 13s67 10 67 45-15 53-67 53S13 94 13 58Z"
						fill="#21253a"
						fillOpacity=".69"
						stroke="#9ea7c4"
						strokeOpacity=".48"
					/>
					<path d="M36 100c18 9 70 14 90-3" fill="none" stroke="#eef2ff" strokeOpacity=".83" strokeWidth="2" />
					<path
						d="M30 67c25 1 38-16 51-16 18 0 25 17 49 16"
						fill="none"
						stroke={phase === "thinking" ? "#dce1e9" : "#f5f7fc"}
						strokeWidth="3"
						strokeLinecap="round"
						strokeOpacity=".9"
					/>
					<path d="M38 66c25-1 30 7 42 7s29-7 43-7" fill="none" stroke="#d3dbe6" strokeOpacity=".43" />
				</svg>
			)}
			<canvas
				ref={canvas}
				className="absolute inset-0 block size-full"
				style={{ visibility: ready ? "visible" : "hidden" }}
			/>
		</div>
	);
}
