import { useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";

export type TrackVisual = {
	key: string;
	src?: string | null;
	title?: string;
	artist?: string;
	accent?: string;
};

export type TrackHandover = {
	current: TrackVisual;
	previous?: TrackVisual;
	serial: number;
	duration: number;
	reduced: boolean;
	changedAt: number;
};

/** Decode offscreen; a superseded request is never allowed to publish its artwork or metadata. */
export function useTrackHandover(track: TrackVisual): TrackHandover {
	const { key, src, title, artist, accent } = track;
	const reduced = Boolean(useReducedMotion());
	const [display, setDisplay] = useState<TrackHandover>(() => ({
		current: { ...track, src: null },
		serial: 0,
		duration: 0,
		reduced: false,
		changedAt: -Infinity,
	}));

	useEffect(() => {
		let cancelled = false;
		const commit = (image: string | null) => {
			if (cancelled) return;
			const now = performance.now();
			setDisplay((old) => {
				const next = { key, src: image, title, artist, accent };
				const sameTrack = old.current.key === key;
				if (sameTrack && old.current.src === image) return { ...old, current: next };
				const duration = reduced || sameTrack ? 0 : now - old.changedAt < 380 ? 0.38 * 0.62 : 0.38;
				return {
					current: next,
					previous: duration ? old.current : undefined,
					serial: old.serial + 1,
					duration,
					reduced,
					changedAt: sameTrack ? old.changedAt : now,
				};
			});
		};
		if (src) {
			const image = new Image();
			image.src = src;
			void image.decode().then(
				() => commit(src),
				() => commit(null),
			);
		} else {
			commit(null);
		}
		return () => {
			cancelled = true;
		};
	}, [key, src, title, artist, accent, reduced]);

	const { serial, duration, previous } = display;
	useEffect(() => {
		if (!previous) return;
		const timer = setTimeout(
			() => setDisplay((old) => (old.serial === serial ? { ...old, previous: undefined } : old)),
			reduced ? 0 : duration * 1000,
		);
		return () => clearTimeout(timer);
	}, [serial, duration, previous, reduced]);
	return reduced ? { ...display, previous: undefined, duration: 0, reduced } : display;
}
