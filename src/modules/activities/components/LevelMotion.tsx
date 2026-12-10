import type { CSSProperties } from "react";
import type { Activity } from "../types";
import "./level-motion.css";

type LevelKind = "brightness" | "volume";

export function levelKind(activity: Pick<Activity, "source" | "style" | "progress">): LevelKind | null {
	if (activity.style !== "level" || activity.progress == null || !Number.isFinite(activity.progress)) return null;
	return activity.source === "brightness" || activity.source === "volume" ? activity.source : null;
}

export function clampLevel(level: number): number {
	return Math.min(1, Math.max(0, Number.isFinite(level) ? level : 0));
}

/** A glyph stays mounted through subsequent level changes, so the first reveal plays only once. */
export function LevelBadge({
	kind,
	level: raw,
	muted,
	color,
	size,
	glyphSize = size * 0.48,
	radius = size / 2,
}: {
	kind: LevelKind;
	level: number;
	muted?: boolean;
	color: string;
	size: number;
	glyphSize?: number;
	radius?: number;
}) {
	const level = clampLevel(raw);
	const silent = kind === "volume" && (muted || level === 0);
	const waves = silent ? 0 : level < 1 / 3 ? 1 : level < 2 / 3 ? 2 : 3;
	return (
		<span
			data-level-glyph={kind}
			className="grid flex-none place-items-center overflow-hidden"
			style={{
				width: size,
				height: size,
				borderRadius: radius,
				color,
				background: `color-mix(in srgb, ${color} 22%, transparent)`,
			}}
		>
			<svg
				viewBox="0 0 24 24"
				width={glyphSize}
				height={glyphSize}
				stroke="currentColor"
				strokeWidth="1.65"
				strokeLinecap="round"
				strokeLinejoin="round"
				fill="none"
				aria-hidden="true"
			>
				{kind === "brightness" ? (
					<g className="level-sun" style={{ "--level-ray": 0.86 + level * 0.22 } as CSSProperties}>
						<circle cx="12" cy="12" r="4.1" />
						{[0, 45, 90, 135, 180, 225, 270, 315].map((angle) => (
							<g key={angle} transform={`rotate(${angle} 12 12)`}>
								<path className="level-ray" d="M12 4.4v-2" />
							</g>
						))}
					</g>
				) : (
					<>
						<path data-muted={!!silent} className="level-speaker" d="M3 9.2h3.3L11 5.4v13.2l-4.7-3.8H3z" />
						{["M13.8 9.5a3.5 3.5 0 0 1 0 5", "M16.4 7.2a6.7 6.7 0 0 1 0 9.6", "M19 4.9a10 10 0 0 1 0 14.2"].map(
							(path, index) => (
								<path
									key={path}
									d={path}
									className="level-wave"
									data-visible={waves > index}
									style={{ "--level-wave-index": index } as CSSProperties}
								/>
							),
						)}
						<g className="level-mute" data-muted={!!silent}>
							<path d="M4 4l16 16" pathLength="1" />
						</g>
					</>
				)}
			</svg>
		</span>
	);
}

export function LevelFill({
	color,
	level,
	dragging = false,
	muted = false,
}: {
	color: string;
	level: number;
	dragging?: boolean;
	muted?: boolean;
}) {
	return (
		<span
			data-level-fill
			data-dragging={dragging}
			data-muted={muted}
			className="level-fill absolute inset-0 origin-left rounded-[inherit]"
			style={{ background: color, transform: `scaleX(${clampLevel(level)})` }}
		/>
	);
}
