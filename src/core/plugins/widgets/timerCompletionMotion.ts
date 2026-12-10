import { useLayoutEffect, useRef } from "react";

const motions = {
	zero: {
		frames: [
			{ transform: "translateY(-18px)" },
			{ transform: "translateY(2px)", offset: 0.78 },
			{ transform: "translateY(0)" },
		],
		options: { duration: 340, easing: "cubic-bezier(.22, 1, .36, 1)" },
	},
	halo: {
		frames: [{ opacity: 0 }, { opacity: 0.48, offset: 0.24 }, { opacity: 0 }],
		options: { duration: 560, easing: "cubic-bezier(.2, .9, .3, 1)" },
	},
	bell: {
		frames: [-17, 14, -9, 5, 0].map((degrees) => ({ transform: `rotate(${degrees}deg)` })),
		options: { duration: 540, easing: "cubic-bezier(.2, .9, .3, 1)" },
	},
	actions: {
		frames: [
			{ opacity: 0, transform: "translateY(4px)" },
			{ opacity: 1, transform: "translateY(0)" },
		],
		options: { duration: 240, delay: 80, fill: "backwards", easing: "cubic-bezier(.22, 1, .36, 1)" },
	},
	compactLabel: {
		frames: [
			{ opacity: 0, transform: "translateY(3px)" },
			{ opacity: 1, transform: "translateY(0)" },
		],
		options: { duration: 240, easing: "cubic-bezier(.22, 1, .36, 1)" },
	},
	compactZero: {
		frames: [
			{ transform: "translateY(-4px)" },
			{ transform: "translateY(1px)", offset: 0.72 },
			{ transform: "translateY(0)" },
		],
		options: { duration: 240, easing: "cubic-bezier(.22, 1, .36, 1)" },
	},
} satisfies Record<string, { frames: Keyframe[]; options: KeyframeAnimationOptions }>;

export function useTimerCompletionMotion<T extends HTMLElement>(kind: keyof typeof motions) {
	const ref = useRef<T>(null);
	useLayoutEffect(() => {
		const element = ref.current;
		const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
		if (!element || preference.matches || !element.animate) return;
		const { frames, options } = motions[kind];
		const animation = element.animate(frames, options);
		const stop = () => {
			if (preference.matches) animation.cancel();
		};
		preference.addEventListener("change", stop);
		return () => {
			preference.removeEventListener("change", stop);
			animation.cancel();
		};
	}, [kind]);
	return ref;
}
