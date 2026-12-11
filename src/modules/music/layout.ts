const TITLE_SIZE = 12.5;
const ARTIST_SIZE = 10.5;
const LINE_HEIGHT = 1.25;
const WAVE_HEIGHT = 22;

/** Fit the main compact row to its measured slot, after the host reserves room for secondary tasks. */
export function fitCompactMusic(width: number, height: number, withArtist: boolean, withWave: boolean) {
	const usableHeight = Math.max(0, height * 0.86);
	const crowded = Math.min(1, Math.max(0, width) / 144);
	const scale = Math.min(crowded, usableHeight / 24);
	const pairHeight = (TITLE_SIZE + ARTIST_SIZE) * LINE_HEIGHT;
	const pairScale = Math.min(scale, usableHeight / pairHeight);
	const showArtist = withArtist && pairScale >= 0.72;
	const textScale = showArtist ? pairScale : scale;
	return {
		showArtist,
		artwork: 24 * scale,
		gap: 8 * scale,
		title: TITLE_SIZE * textScale,
		artist: ARTIST_SIZE * textScale,
		lineHeight: LINE_HEIGHT,
		time: 12 * scale,
		wave: withWave && width >= 90 ? WAVE_HEIGHT * scale : 0,
		bar: 3 * scale,
	};
}

/** Preserve the full panel at its designed size and use the compact row when controls would become too small. */
export function fitExpandedMusic(width: number, height: number, preview = false) {
	const bodyWidth = preview ? 304 : 368;
	const bodyHeight = preview ? 118 : 146;
	const scale = Math.min(1, Math.max(0, width) / bodyWidth, Math.max(0, height) / bodyHeight);
	return { scale, compact: scale < 0.53 };
}
