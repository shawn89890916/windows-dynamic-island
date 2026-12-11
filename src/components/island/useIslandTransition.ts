import { useEffect, useRef, useState } from "react";
import type { IslandMode } from "../../core/types";
import type { FittedGeo } from "./geometry";

/** Anticipation squeeze duration (ms) before springing open, mirroring iPhone Dynamic Island. */
export const PRE_RETRACT_MS = 85;

export type IslandAnimPhase = "resting" | "retracting" | "open";

const isOpenMode = (m: IslandMode) => m === "expanded" || m === "peek";
const isRestingMode = (m: IslandMode) => m === "idle" || m === "compact";

/**
 * Computes the inward-compressed "anticipation" geometry before the shell
 * springs outward to its expanded dimensions.
 */
export function computeRetractGeo(from: FittedGeo, attachedNotch: boolean, windows: boolean): FittedGeo {
	// Notch idle bar (e.g. 150x8) contracts inward slightly without gaining pill height.
	if (from.height <= 12) {
		const width = Math.max(108, Math.round(from.width * 0.82));
		const height = Math.max(6, from.height - 2);
		const radius = Math.max(6, from.radius - 2);
		const ear = attachedNotch && !windows ? Math.max(4, from.ear - 1) : 0;
		return {
			width,
			height,
			radius,
			radiusY: Math.min(from.radiusY, height),
			ear,
			earHeight: ear ? Math.min(from.earHeight, height) : 0,
		};
	}

	const minWidth = from.width >= 200 ? 132 : Math.min(from.width, 112);
	const width = Math.max(minWidth, Math.round(from.width * 0.8));
	const height = Math.max(24, from.height - 4);
	const radius = Math.round(height / 2);
	const ear = attachedNotch && !windows ? Math.max(6, from.ear - 2) : 0;
	return {
		width,
		height,
		radius,
		radiusY: Math.min(radius, height),
		ear,
		earHeight: ear ? Math.min(from.earHeight, height) : 0,
	};
}

/**
 * Two-stage Dynamic Island transition: when expanding from `idle` or `compact`,
 * briefly squeezes inward (`PRE_RETRACT_MS`) while split bubbles suck back in,
 * then launches outward with an under-damped spring. Switching tabs while
 * already open skips retraction and morphs directly.
 */
export function useIslandTransition(
	mode: IslandMode,
	targetGeo: FittedGeo,
	attachedNotch: boolean,
	windows: boolean,
	reducedMotion = false,
) {
	const [isOpening, setOpening] = useState(false);
	const [retractGeo, setRetractGeo] = useState<FittedGeo | null>(null);
	const prevMode = useRef<IslandMode>(mode);
	const lastRestingGeo = useRef<FittedGeo>(targetGeo);
	const timerRef = useRef<number | undefined>(undefined);

	if (isRestingMode(mode)) {
		lastRestingGeo.current = targetGeo;
	}

	useEffect(() => {
		const prev = prevMode.current;
		prevMode.current = mode;

		if (isRestingMode(prev) && isOpenMode(mode) && !reducedMotion) {
			window.clearTimeout(timerRef.current);
			setOpening(true);
			setRetractGeo(computeRetractGeo(lastRestingGeo.current, attachedNotch, windows));
			timerRef.current = window.setTimeout(() => {
				setRetractGeo(null);
			}, PRE_RETRACT_MS);
			return;
		}

		if (!isOpenMode(mode) || reducedMotion) {
			setOpening(false);
			window.clearTimeout(timerRef.current);
			setRetractGeo(null);
		}
	}, [mode, attachedNotch, windows, reducedMotion]);

	useEffect(() => () => window.clearTimeout(timerRef.current), []);

	const isRetracting = isOpenMode(mode) && retractGeo !== null;
	const phase: IslandAnimPhase = isRetracting ? "retracting" : isOpenMode(mode) ? "open" : "resting";
	const displayGeo = isRetracting ? retractGeo : targetGeo;

	return {
		phase,
		displayGeo,
		isRetracting,
		isOpening: isOpenMode(mode) && isOpening,
		finishOpening: () => setOpening(false),
	};
}
