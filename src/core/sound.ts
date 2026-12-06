/**
 * Subtle synthesized UI micro-sounds via Web Audio API.
 * Zero external audio files; strictly gated behind `generalSettings.soundEffects`.
 */
import { generalSettings, getSetting } from "./settings";
import type { IslandMode } from "./types";

export type IslandSoundKind = "expand" | "collapse" | "pop" | "confirm" | "wake";

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
	if (typeof window === "undefined") return null;
	const Ctor =
		window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
	if (!Ctor) return null;
	if (!audioCtx) {
		try {
			audioCtx = new Ctor();
		} catch {
			return null;
		}
	}
	if (audioCtx.state === "suspended") {
		void audioCtx.resume().catch(() => {});
	}
	return audioCtx;
}

/** Determine which sound (if any) fits an island mode transition. */
export function resolveTransitionSound(previous: IslandMode | null, next: IslandMode): IslandSoundKind | null {
	if (previous === null || previous === next) return null;
	if (previous === "swallowed" && next !== "swallowed" && next !== "hidden") return "wake";
	if (next === "expanded" && previous !== "expanded") return "expand";
	if (previous === "expanded" && (next === "idle" || next === "compact")) return "collapse";
	if (previous === "idle" && (next === "compact" || next === "peek")) return "pop";
	return null;
}

function playTone(
	ctx: AudioContext,
	startOffset: number,
	duration: number,
	freqStart: number,
	freqEnd: number,
	peakGain: number,
	type: OscillatorType = "sine",
) {
	const now = ctx.currentTime + startOffset;
	const osc = ctx.createOscillator();
	const gain = ctx.createGain();
	osc.type = type;
	osc.frequency.setValueAtTime(freqStart, now);
	if (freqEnd !== freqStart) {
		osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
	}
	gain.gain.setValueAtTime(0.0001, now);
	gain.gain.linearRampToValueAtTime(peakGain, now + Math.min(0.012, duration * 0.25));
	gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
	osc.connect(gain);
	gain.connect(ctx.destination);
	osc.start(now);
	osc.stop(now + duration + 0.01);
}

/** Play a subtle UI micro-sound when enabled in General settings. */
export function playIslandSound(kind: IslandSoundKind): void {
	if (!getSetting(generalSettings.soundEffects)) return;
	const ctx = getAudioContext();
	if (!ctx) return;

	try {
		switch (kind) {
			case "expand":
				playTone(ctx, 0, 0.075, 420, 660, 0.045);
				break;
			case "collapse":
				playTone(ctx, 0, 0.065, 540, 340, 0.04);
				break;
			case "pop":
				playTone(ctx, 0, 0.075, 740, 500, 0.045);
				break;
			case "confirm":
				playTone(ctx, 0, 0.075, 880, 880, 0.05);
				playTone(ctx, 0.035, 0.075, 1320, 1320, 0.05);
				break;
			case "wake":
				playTone(ctx, 0, 0.12, 500, 780, 0.055);
				break;
		}
	} catch {
		// Audio feedback must never interrupt UI rendering.
	}
}
