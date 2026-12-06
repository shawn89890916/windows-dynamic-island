import { useEffect, useRef } from "react";
import { useTauriEvent } from "../../../core/bridge";
import { cn } from "../../../core/cn";
import { spectrumGradient } from "../hooks/useAccentColor";
import { LEVEL_EVENT, SPECTRUM_EVENT } from "../hooks/useMusic";

const WEIGHTS = [0.6, 0.9, 1, 0.8, 0.55];
const FLOOR = 0;
const SPECTRUM_FRESH_MS = 250;

/**
 * Audio bars driven by 5-band WASAPI FFT (`music://spectrum`) when available,
 * falling back smoothly to the scalar session peak (`music://level`).
 */
export function Visualizer({
	playing,
	color,
	height = 22,
	barWidth = 3,
	className,
}: {
	playing: boolean;
	color: string;
	height?: number;
	barWidth?: number;
	className?: string;
}) {
	const bars = useRef<(HTMLSpanElement | null)[]>([]);
	const raw = useRef(0);
	const spectrum = useRef<number[]>([0, 0, 0, 0, 0]);
	const spectrumAt = useRef(0);

	useTauriEvent<number>(LEVEL_EVENT, (level) => {
		raw.current = level;
	});

	useTauriEvent<number[]>(SPECTRUM_EVENT, (bands) => {
		if (!Array.isArray(bands) || bands.length < 5) return;
		for (let i = 0; i < 5; i++) {
			const v = bands[i];
			spectrum.current[i] = typeof v === "number" && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
		}
		spectrumAt.current = performance.now();
	});

	useEffect(() => {
		let raf = 0;
		let t = 0;
		let peak = 0.05; // scalar auto-gain reference
		let avg = 0;
		const bandPeaks = [0.18, 0.18, 0.18, 0.18, 0.18];
		const current = WEIGHTS.map(() => FLOOR);

		const loop = () => {
			raf = requestAnimationFrame(loop);
			t += 1;

			const useSpectrum = playing && performance.now() - spectrumAt.current <= SPECTRUM_FRESH_MS;
			if (useSpectrum) {
				for (let i = 0; i < 5; i++) {
					const val = spectrum.current[i] ?? 0;
					bandPeaks[i] = Math.max(val, bandPeaks[i] * 0.994, 0.12);
					const goal = val < 0.01 ? FLOOR : Math.min(1, val / bandPeaks[i]);
					const k = goal > current[i] ? 0.55 : 0.18;
					current[i] = current[i] + (goal - current[i]) * k;
					const el = bars.current[i];
					if (el) el.style.height = `${(barWidth + (height - barWidth) * current[i]).toFixed(1)}px`;
				}
				return;
			}

			const level = playing ? raw.current : 0;
			peak = Math.max(level, peak * 0.995, 0.02);
			avg += (level - avg) * 0.05;
			const norm = level / peak;
			const punch = Math.max(0, (level - avg) / peak) * 2.2;
			const energy = level < 0.004 ? 0 : Math.min(1, norm * 0.55 + punch);

			current.forEach((v, i) => {
				// Per-bar wobble so the bars don't move in lockstep.
				const wobble = 0.7 + 0.3 * Math.sin(t / (4 + i * 1.3) + i * 2.1);
				const goal = Math.max(FLOOR, energy * WEIGHTS[i] * wobble);
				const k = goal > v ? 0.5 : 0.14; // fast attack, slow release
				current[i] = v + (goal - v) * k;
				// Animate height (not scaleY) so the rounded caps never get squashed;
				// the smallest bar is a perfect dot.
				const el = bars.current[i];
				if (el) el.style.height = `${(barWidth + (height - barWidth) * current[i]).toFixed(1)}px`;
			});
		};
		raf = requestAnimationFrame(loop);
		return () => cancelAnimationFrame(raf);
	}, [playing, height, barWidth]);

	return (
		<div className={cn("flex items-center", className)} style={{ height, gap: barWidth * 0.75 }}>
			{WEIGHTS.map((_, i) => (
				<span
					className="flex-none transition-[background] duration-600 ease-[ease]"
					// biome-ignore lint/suspicious/noArrayIndexKey: fixed number of bars, never reordered
					key={i}
					ref={(el) => {
						bars.current[i] = el;
					}}
					style={{
						width: barWidth,
						height: barWidth,
						borderRadius: barWidth,
						background: spectrumGradient(color),
						boxShadow: `0 0 10px ${color}55`,
					}}
				/>
			))}
		</div>
	);
}
