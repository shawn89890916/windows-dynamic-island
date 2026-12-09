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
		let clock: number | undefined;
		let waveStarted: number | undefined;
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
			const changed = state !== current.phase;
			if (changed) {
				state = current.phase;
				started = now;
				if (waveStarted === undefined || state === "activating") {
					waveStarted = state === "activating" ? now : now - 1_150;
					clock = state === "activating" ? 0 : -1.35;
				}
			}
			const dt = previous ? Math.min(64, now - previous) : 32;
			previous = now;
			const voice = state === "listening" || state === "speaking";
			const target = voice && now - current.levelAt < 300 ? unit(current.level) : 0;
			smoothed += (target - smoothed) * (1 - Math.exp(-dt / (target > smoothed ? 60 : 190)));
			const rate = state === "thinking" ? 0.55 : state === "speaking" ? 1.23 : 1;
			if (!reduced && state !== "idle")
				clock = (clock ?? 0) - (dt / 1000) * 2.7 * rate * (0.3 + unit(current.speed / 100) * 1.4);
			const elapsed = now - started;
			const entrance = state === "activating" && !reduced ? easing(unit(elapsed / 420)) : 1;
			const exit = state === "dismissing" ? (reduced ? 0 : 1 - easing(unit(elapsed / 175))) : 1;
			renderer.draw(
				reduced ? -1.35 : (clock ?? 0),
				reduced ? 0 : smoothed,
				unit(current.intensity / 100),
				entrance * exit,
				reduced ? 1 : easing(unit((now - (waveStarted ?? now)) / 500)),
				reduced ? 1 : unit((now - (waveStarted ?? now) - 500) / 650),
			);
			if (!reduced && state !== "idle" && exit > 0) request();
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
			renderer = createGlassRenderer(surface);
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
	}, [reduceMotion]);

	return (
		<div
			data-intelligence-glass={ready ? "webgl" : "fallback"}
			data-phase={phase}
			className={className}
			style={{ ...style, pointerEvents: "none" }}
			aria-hidden="true"
		>
			{!ready && phase !== "dismissing" && (
				<svg viewBox="0 0 160 124" className="absolute inset-0 size-full" aria-hidden="true">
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
						stroke={phase === "thinking" ? "#a5b6fa" : "#82d7ff"}
						strokeWidth="3"
						strokeLinecap="round"
						strokeOpacity=".9"
					/>
					<path d="M38 66c25-1 30 7 42 7s29-7 43-7" fill="none" stroke="#fbaac9" strokeOpacity=".82" />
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
