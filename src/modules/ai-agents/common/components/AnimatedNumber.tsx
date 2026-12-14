// biome-ignore-all lint/suspicious/noArrayIndexKey: Digit columns keep a fixed position while their rolling track changes in place.
import { animate, motion, useMotionValue, useTransform } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

const ROLL_DURATION = 0.3;
const DIGIT_ROWS = 30;
const DIGIT_STRIP = Array.from({ length: DIGIT_ROWS }, (_, row) => String(row % 10)).join("\n");
const visibleSubscribers = new Map<Element, (visible: boolean) => void>();
let visibilityObserver: IntersectionObserver | null = null;
const motionSubscribers = new Set<() => void>();
const documentSubscribers = new Set<() => void>();
let motionMedia: MediaQueryList | null = null;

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

function subscribeDocumentVisibility(callback: () => void) {
	if (typeof document === "undefined") return () => {};
	documentSubscribers.add(callback);
	if (documentSubscribers.size === 1) document.addEventListener("visibilitychange", notifyDocumentSubscribers);
	return () => {
		documentSubscribers.delete(callback);
		if (documentSubscribers.size === 0) document.removeEventListener("visibilitychange", notifyDocumentSubscribers);
	};
}

function notifyDocumentSubscribers() {
	for (const subscriber of documentSubscribers) subscriber();
}

function isDocumentVisible() {
	return typeof document === "undefined" || document.visibilityState === "visible";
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

/** Positive values roll toward the next higher digit; negative values roll down. */
export function digitRollStep(previous: number, next: number, direction: 1 | -1): number {
	let difference = next - previous;
	if (direction > 0 && difference < 0) difference += 10;
	if (direction < 0 && difference > 0) difference -= 10;
	return difference;
}

function RollingDigit({
	digit,
	direction,
	shouldAnimate,
}: {
	digit: number;
	direction: 1 | -1;
	shouldAnimate: boolean;
}) {
	const start = 10 + digit;
	const position = useMotionValue(start);
	const y = useTransform(position, (row) => `${-(row / DIGIT_ROWS) * 100}%`);
	const directionRef = useRef(direction);
	directionRef.current = direction;
	const logicalPosition = useRef(start);
	const previousDigit = useRef(digit);
	const generation = useRef(0);
	const stopAnimation = useRef<(() => void) | null>(null);

	useLayoutEffect(() => {
		const prior = previousDigit.current;
		previousDigit.current = digit;
		generation.current += 1;
		const currentGeneration = generation.current;
		stopAnimation.current?.();
		stopAnimation.current = null;

		if (!shouldAnimate) {
			logicalPosition.current = 10 + digit;
			position.set(logicalPosition.current);
			return;
		}

		const step = digitRollStep(prior, digit, directionRef.current);
		if (step === 0) return;

		const target = logicalPosition.current + step;
		logicalPosition.current = target;
		const controls = animate(position, target, {
			duration: ROLL_DURATION,
			ease: "easeOut",
			onComplete: () => {
				if (generation.current !== currentGeneration) return;
				// Three copies of 0–9 make this rebase visually identical, keeping
				// transforms small after arbitrarily long running sessions.
				logicalPosition.current = 10 + digit;
				position.set(logicalPosition.current);
				stopAnimation.current = null;
			},
		});
		stopAnimation.current = () => controls.stop();
		return () => {
			generation.current += 1;
			controls.stop();
			if (stopAnimation.current) stopAnimation.current = null;
		};
	}, [digit, position, shouldAnimate]);

	useEffect(
		() => () => {
			generation.current += 1;
			stopAnimation.current?.();
		},
		[],
	);

	return (
		<span
			aria-hidden="true"
			className="relative inline-grid h-[1em] w-[var(--digit-width,0.62em)] flex-none overflow-hidden leading-[1em]"
		>
			<span aria-hidden="true" className="invisible col-start-1 row-start-1 text-center">
				{digit}
			</span>
			<motion.span
				style={{ y, height: `${DIGIT_ROWS}em`, lineHeight: "1em", whiteSpace: "pre" }}
				className="absolute inset-x-0 top-0 block text-center leading-[1em]"
			>
				{DIGIT_STRIP}
			</motion.span>
		</span>
	);
}

/** A visibility-aware odometer. Motion values interrupt and retarget instead of queuing transitions. */
export function AnimatedNumber({
	value,
	format = String,
	className,
	tight = false,
}: {
	value: number;
	format?: (value: number) => string;
	className?: string;
	/** Natural tabular glyph widths with compact spacing between flex characters. */
	tight?: boolean;
}) {
	const text = format(value);
	const root = useRef<HTMLSpanElement>(null);
	const previousValue = useRef(value);
	const [visible, setVisible] = useState(false);
	const reduceMotion = usePrefersReducedMotion();
	const documentVisible = useSyncExternalStore(subscribeDocumentVisibility, isDocumentVisible, () => false);
	const direction: 1 | -1 = value >= previousValue.current ? 1 : -1;
	const shouldAnimate = visible && !reduceMotion && documentVisible;

	useEffect(() => {
		const element = root.current;
		if (!element) return;
		return observeVisibility(element, setVisible);
	}, []);

	useLayoutEffect(() => {
		previousValue.current = value;
	}, [value]);

	return (
		<span
			ref={root}
			className={`inline-flex items-baseline whitespace-nowrap [font-variant-numeric:tabular-nums] ${tight ? "[--digit-width:1ch] [&>span:not(:last-child)]:-mr-[0.055em]" : ""} ${className ?? ""}`}
			role="img"
			aria-label={text}
		>
			{Array.from(text).map((character, index) => {
				if (/\d/.test(character)) {
					return (
						<RollingDigit
							key={`digit-${index}`}
							digit={Number(character)}
							direction={direction}
							shouldAnimate={shouldAnimate}
						/>
					);
				}
				return (
					<span key={`text-${index}`} aria-hidden="true" className="leading-[1em]">
						{character}
					</span>
				);
			})}
		</span>
	);
}
