/** A companion uses leftover width and never squeezes activities or the main panel. */
export function petPlacement({
	mainWidth,
	mainHeight,
	viewportWidth,
	left,
	right,
	scale,
	attached,
}: {
	mainWidth: number;
	mainHeight: number;
	viewportWidth: number;
	left: number;
	right: number;
	scale: number;
	attached: boolean;
}) {
	const gap = Math.max(7, Math.round(scale * 8));
	const height = Math.min(mainHeight, Math.max(28, Math.min(46, Math.round(scale * 38))));
	const width = Math.max(24, Math.round(height * 1.18));
	const leftOffset = Math.max(0, left);
	const rightOffset = Math.max(0, right);
	// Floating layout centers the whole group and clamps drag bounds. An attached notch
	// retains the main anchor; in this mode each half of the monitor has a separate budget.
	const room = viewportWidth - 24 - mainWidth;
	const fits = (offset: number) =>
		attached ? room / 2 >= offset + gap + width : room >= leftOffset + rightOffset + gap + width;
	if (fits(rightOffset)) return { side: "right" as const, gap, width, height, offset: rightOffset + gap };
	if (fits(leftOffset)) return { side: "left" as const, gap, width, height, offset: leftOffset + gap };
	return null;
}

/** Allow the character's ears outside the capsule only when there is screen space above it. */
export function petPortraitSize(height: number, faceWidth: number, headroom: number) {
	return Math.min(height + Math.min(6, Math.max(0, headroom)), faceWidth + 2);
}
