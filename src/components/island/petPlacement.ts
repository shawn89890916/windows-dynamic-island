import { WINDOWS_RESTING_HEIGHT } from "./geometry";

export type PetAnchor = { height: number; scale: number; side?: "left" | "right" };

function petDimensions({ height: anchorHeight, scale }: PetAnchor) {
	const gap = Math.max(7, Math.round(scale * 8));
	// The empty notch can be 8px high, but the pet needs its own visible dock.
	const height = Math.max(
		WINDOWS_RESTING_HEIGHT,
		Math.min(anchorHeight, Math.max(28, Math.min(46, Math.round(scale * 38)))),
	);
	// Bind to the resting shell's bottom, never the live panel's animated bottom.
	const top = Math.max(0, anchorHeight - height);
	const width = Math.max(24, Math.round(height * 1.18));
	return { gap, width, height, top };
}

/** Leave the dock one slot, mirrored for a centered notch. */
export function petPanelReserve(anchor: PetAnchor, attached: boolean) {
	const { gap, width } = petDimensions(anchor);
	return (gap + width) * (attached ? 2 : 1);
}

/** Use the fitted shell and activity rail bounds to keep a clear drop target. */
export function petPlacement({
	mainWidth,
	anchor,
	viewportWidth,
	left,
	right,
	attached,
}: {
	mainWidth: number;
	anchor: PetAnchor;
	viewportWidth: number;
	left: number;
	right: number;
	attached: boolean;
}) {
	const { gap, width, height, top } = petDimensions(anchor);
	const leftOffset = Math.max(0, left);
	const rightOffset = Math.max(0, right);
	// Floating layout centers the whole group and clamps drag bounds. An attached notch
	// retains the main anchor; in this mode each half of the monitor has a separate budget.
	// Fractional notch ears can make mathematically equal widths differ by roundoff.
	const room = viewportWidth - 24 - mainWidth + 1e-6;
	const fits = (offset: number) =>
		attached ? room / 2 >= offset + gap + width : room >= leftOffset + rightOffset + gap + width;
	const useLeft = fits(leftOffset) && (anchor.side === "left" || !fits(rightOffset));
	if (!useLeft && !fits(rightOffset)) return null;
	const side = useLeft ? ("left" as const) : ("right" as const);
	return { side, gap, width, height, top, offset: (useLeft ? leftOffset : rightOffset) + gap };
}

/** Allow the character's ears outside the capsule only when there is screen space above it. */
export function petPortraitSize(height: number, faceWidth: number, headroom: number) {
	return Math.min(height + Math.min(6, Math.max(0, headroom)), faceWidth + 2);
}
