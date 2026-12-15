/** CSS pixels relative to the monitor centre, including all side capsules. */
export function horizontalBounds(viewport: number, width: number, left: number, right: number, shift: number) {
	const half = (viewport - width) / 2 - 12;
	const min = -half + left - shift;
	const max = half - right - shift;
	if (min > max) return { min: (min + max) / 2, max: (min + max) / 2 };
	return { min, max };
}

export function anchoredOffset(anchor: number, min: number, max: number) {
	return anchor < 0 ? -anchor * min : anchor * max;
}
