import { describe, expect, it } from "bun:test";
import { fitCompactMusic, fitExpandedMusic } from "./layout";

describe("music layout within the measured island viewport", () => {
	it("preserves the standard compact artwork, typography and waveform", () => {
		expect(fitCompactMusic(324, 38, true, true)).toMatchObject({
			showArtist: true,
			artwork: 24,
			title: 12.5,
			artist: 10.5,
			time: 12,
			wave: 22,
		});
		expect(fitCompactMusic(188, 34, true, true)).toMatchObject({ title: 12.5, artist: 10.5, artwork: 24 });
	});

	it("keeps both lines when they fit and drops the artist on short islands", () => {
		expect(fitCompactMusic(212, 29, true, true).showArtist).toBe(true);
		expect(fitCompactMusic(212, 22, true, true).showArtist).toBe(false);
		for (const width of [52, 86, 150, 270, 340]) {
			for (const height of [2, 8, 12, 17, 22, 27, 35, 38, 68]) {
				const fit = fitCompactMusic(width, height, true, true);
				const textHeight = (fit.title + (fit.showArtist ? fit.artist : 0)) * fit.lineHeight;
				expect(Math.max(fit.artwork, textHeight, fit.wave, fit.time * 1.5)).toBeLessThanOrEqual(height * 0.86 + 1e-5);
				expect(fit.wave).toBeGreaterThanOrEqual(0);
			}
		}
	});

	it("fits the expanded panel on either axis and uses the single-row layout at smaller sizes", () => {
		expect(fitExpandedMusic(520, 144)).toEqual({ scale: 1, compact: false });
		expect(fitExpandedMusic(520, 84)).toEqual({ scale: 0.7, compact: false });
		expect(fitExpandedMusic(408, 144)).toEqual({ scale: 1, compact: false });
		expect(fitExpandedMusic(200, 144)).toEqual({ scale: 0.5, compact: true });
		expect(fitExpandedMusic(520, 52).compact).toBe(true);
	});
});
