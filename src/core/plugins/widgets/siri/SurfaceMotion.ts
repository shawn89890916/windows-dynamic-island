import { type RefObject, useLayoutEffect, useRef } from "react";

const clamp = (n: number) => Math.max(0, Math.min(1, n));
const falloff = (n: number) => {
	const p = clamp(n);
	return p * p * (3 - 2 * p);
};

/** One top-anchored surface and one spring. Reversing keeps the current velocity. */
export function useSurfaceMotion(ref: RefObject<HTMLDivElement | null>, input: boolean, reduced: boolean) {
	const spring = useRef({ p: 0, v: 0 });
	useLayoutEffect(() => {
		const el = ref.current;
		if (!el) return;
		const s = spring.current;
		const target = input ? 1 : 0;
		let previous = 0;
		let id = 0;
		const render = () => {
			const p = clamp(s.p);
			el.style.setProperty("--siri-shape", String(s.p));
			el.style.setProperty("--siri-lens", String(1 - falloff((p - 0.17) / 0.66)));
			el.style.setProperty("--siri-glass", String(falloff((p - 0.1) / 0.75)));
			el.style.setProperty("--siri-text", String(falloff((p - 0.55) / 0.42)));
			el.dataset.siriProgress = p.toFixed(3);
		};
		const tick = (now: number) => {
			const step = Math.min(0.033, previous ? (now - previous) / 1000 : 0.016) / 4;
			previous = now;
			for (let i = 0; i < 4; i++) {
				s.v += (370 * (target - s.p) - 26 * s.v) * step;
				s.p += s.v * step;
			}
			if (Math.abs(s.p - target) < 0.001 && Math.abs(s.v) < 0.008) {
				s.p = target;
				s.v = 0;
				render();
				return;
			}
			render();
			id = requestAnimationFrame(tick);
		};
		if (reduced || (s.p === target && s.v === 0)) {
			s.p = target;
			s.v = 0;
			render();
		} else id = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(id);
	}, [input, reduced, ref]);
}
