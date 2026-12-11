import { motion } from "motion/react";
import type { ReactNode } from "react";
import { cn } from "../../../core/cn";
import type { TrackHandover } from "../hooks/useTrackHandover";

export function TrackLine({
	handover,
	field,
	wrap = false,
	render = (text) => text,
}: {
	handover: TrackHandover;
	field: "title" | "artist";
	wrap?: boolean;
	render?: (text: string) => ReactNode;
}) {
	const { current, previous, serial, duration } = handover;
	const delay = field === "artist" ? duration * (0.045 / 0.38) : 0;
	const transition = { duration: duration - delay, delay };
	const layers = previous
		? [
				{ track: previous, outgoing: true, id: serial - 1 },
				{ track: current, outgoing: false, id: serial },
			]
		: [{ track: current, outgoing: false, id: serial }];
	return (
		<span className="relative grid min-w-0 overflow-hidden" data-track-line={field}>
			{layers.map(({ track, outgoing, id }) => (
				<motion.span
					key={outgoing ? `out-${id}` : id}
					aria-hidden={outgoing || undefined}
					className={cn("col-start-1 row-start-1 min-w-0", wrap ? "line-clamp-2 wrap-anywhere" : "block truncate")}
					initial={outgoing ? { opacity: 1, y: 0 } : previous ? { opacity: 0, y: 6 } : false}
					animate={outgoing ? { opacity: 0, y: -6 } : { opacity: 1, y: 0 }}
					transition={transition}
				>
					{render(track[field] || "")}
				</motion.span>
			))}
		</span>
	);
}
