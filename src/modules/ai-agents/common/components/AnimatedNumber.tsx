// biome-ignore-all lint/suspicious/noArrayIndexKey: Each character occupies a fixed odometer slot so only changed digits roll in place.
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

const ROLL_DURATION = 0.44;
const ROLL_EASE = [0.16, 1, 0.3, 1] as const;
const visibleSubscribers = new Map<Element, (visible: boolean) => void>();
let visibilityObserver: IntersectionObserver | null = null;
let motionMedia: MediaQueryList | null = null;
const motionSubscribers = new Set<() => void>();

function getMotionMedia() {
	if (!motionMedia && typeof window !== "undefined") {
		motionMedia = window.matchMedia("(prefers-reduced-motion: reduce)");
	}
	return motionMedia;
}

function subscribeReducedMotion(callback: () => void) {
	const media = getMotionMedia();
	motionSubscribers.add(callback);
	if (motionSubscribers.size === 1) media?.addEventListener("change", notifyMotionSubscribers);
	return () => {
		motionSubscribers.delete(callback);
		if (motionSubscribers.size === 0) media?.removeEventListener("change", notifyMotionSubscribers);
	};
}

function notifyMotionSubscribers() {
	for (const subscriber of motionSubscribers) subscriber();
}

function getReducedMotion() {
	return getMotionMedia()?.matches ?? false;
}

function observeVisibility(element: Element, callback: (visible: boolean) => void) {
	if (typeof IntersectionObserver === "undefined") {
		callback(true);
		return () => {};
	}
	visibleSubscribers.set(element, callback);
	visibilityObserver ??= new IntersectionObserver(
		(entries) => {
			for (const entry of entries) visibleSubscribers.get(entry.target)?.(entry.isIntersecting);
		},
		{ threshold: 0.01 },
	);
	visibilityObserver.observe(element);
	return () => {
		visibleSubscribers.delete(element);
		visibilityObserver?.unobserve(element);
		if (visibleSubscribers.size === 0) {
			visibilityObserver?.disconnect();
			visibilityObserver = null;
		}
	};
}

export function usePrefersReducedMotion() {
	return useSyncExternalStore(subscribeReducedMotion, getReducedMotion, () => false);
}

/**
 * A small, visibility-aware odometer for live usage values. Each changed
 * digit gets its own vertical transition; unchanged digits stay still.
 */
export function AnimatedNumber({
	value,
	format = String,
	className,
}: {
	value: number;
	format?: (value: number) => string;
	className?: string;
}) {
	const text = format(value);
	const root = useRef<HTMLSpanElement>(null);
	const previousValue = useRef(value);
	const [visible, setVisible] = useState(false);
	const reduceMotion = usePrefersReducedMotion();
	const [display, setDisplay] = useState(() => ({ text, direction: 1 as 1 | -1, animate: false }));

	useEffect(() => {
		const element = root.current;
		if (!element) return;
		return observeVisibility(element, setVisible);
	}, []);

	useEffect(() => {
		const priorValue = previousValue.current;
		previousValue.current = value;
		if (display.text === text) return;
		const direction: 1 | -1 = value >= priorValue ? 1 : -1;
		const animate = visible && !reduceMotion && document.visibilityState === "visible";
		setDisplay({ text, direction, animate });
	}, [display.text, reduceMotion, text, value, visible]);

	const direction = display.direction;
	const animate = display.animate && visible && !reduceMotion && document.visibilityState === "visible";
	const chars = Array.from(display.text);

	return (
		<span
			ref={root}
			className={className}
			role="img"
			aria-label={display.text}
			style={{ fontVariantNumeric: "tabular-nums" }}
		>
			{chars.map((character, index) => {
				const digit = /\d/.test(character);
				return (
					<span
						key={`slot-${index}`}
						aria-hidden="true"
						className={digit ? "relative inline-grid h-[1em] overflow-hidden align-[-0.08em]" : undefined}
						style={digit ? { minWidth: "0.58em" } : undefined}
					>
						{digit ? (
							<AnimatePresence initial={false} custom={direction} mode="sync">
								<motion.span
									key={character}
									custom={direction}
									className="col-start-1 row-start-1 text-center"
									initial={animate ? { y: direction > 0 ? "100%" : "-100%" } : false}
									animate={{ y: "0%" }}
									exit={{ y: direction > 0 ? "-100%" : "100%" }}
									transition={{ duration: animate ? ROLL_DURATION : 0, ease: ROLL_EASE }}
								>
									{character}
								</motion.span>
							</AnimatePresence>
						) : (
							character
						)}
					</span>
				);
			})}
		</span>
	);
}
