import { MusicIcon } from "lucide-react";
import { motion } from "motion/react";
import { useLayoutEffect, useRef } from "react";
import { type TrackHandover, useTrackHandover } from "../hooks/useTrackHandover";

export function Artwork({
	src,
	trackKey,
	glow,
	...layout
}: {
	src: string | null | undefined;
	size: number;
	radius: number;
	trackKey?: string;
	glow?: string;
	zoom?: boolean;
}) {
	const handover = useTrackHandover({ key: trackKey ?? src ?? "none", src, accent: glow });
	return <TrackArtwork handover={handover} {...layout} />;
}

export function TrackArtwork({
	handover,
	size,
	radius,
	zoom = true,
}: {
	handover: TrackHandover;
	size: number;
	radius: number;
	zoom?: boolean;
}) {
	const { current, previous, serial, duration } = handover;
	const cover = useRef<HTMLDivElement>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: consecutive rapid skips can have identical durations but must each restart the press.
	useLayoutEffect(() => {
		if (!zoom || duration === 0) return;
		const animation = cover.current?.animate(
			[
				{ transform: "scale(1)", offset: 0, easing: "ease-out" },
				{ transform: "scale(0.91)", offset: 0.25, easing: "ease-out" },
				{ transform: "scale(1.025)", offset: 0.68, easing: "ease-in-out" },
				{ transform: "scale(1)", offset: 1 },
			],
			{ duration: duration * 1000 },
		);
		return () => animation?.cancel();
	}, [serial, duration, zoom]);
	const layers = previous
		? [
				{ track: previous, outgoing: true, id: serial - 1 },
				{ track: current, outgoing: false, id: serial },
			]
		: [{ track: current, outgoing: false, id: serial }];
	return (
		<div className="relative flex-none" style={{ width: size, height: size }} data-track-artwork>
			<motion.div
				className="absolute inset-0"
				style={{ borderRadius: radius }}
				initial={false}
				animate={{
					boxShadow: current.accent ? `0 5px 16px -7px ${current.accent}` : "0 5px 16px -7px rgba(0, 0, 0, 0)",
				}}
				transition={{ duration }}
			>
				<div ref={cover} className="relative size-full overflow-hidden bg-[#1c1c1f]" style={{ borderRadius: radius }}>
					{layers.map(({ track, outgoing, id }) => (
						<motion.div
							key={id}
							data-track-artwork-layer={outgoing ? "outgoing" : "current"}
							className="absolute inset-0 grid place-items-center bg-[#1c1c1f] text-text-dim"
							initial={!outgoing && previous ? { opacity: 0, scale: zoom ? 1.05 : 1 } : false}
							animate={{ opacity: 1, scale: 1 }}
							transition={{ duration: outgoing ? 0 : duration * 0.8, delay: outgoing ? 0 : duration * 0.15 }}
						>
							{track.src ? (
								<img src={track.src} alt="" draggable={false} className="size-full object-contain" />
							) : (
								<MusicIcon size={size * 0.5} />
							)}
						</motion.div>
					))}
				</div>
			</motion.div>
		</div>
	);
}
