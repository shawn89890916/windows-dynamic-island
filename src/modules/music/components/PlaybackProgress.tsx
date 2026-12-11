import { type PointerEvent, useEffect, useRef, useState } from "react";
import { cn } from "../../../core/cn";
import { useLocale } from "../../../core/i18n";
import { useIsland } from "../../../core/island";
import { formatTime, type MusicState, musicAction } from "../hooks/useMusic";

/** The native slider owns pointer, keyboard and assistive seeking; the thin bar is only its appearance. */
export function PlaybackProgress({
	music,
	position,
	trackKey,
	compact = false,
}: {
	music: MusicState;
	position: number;
	trackKey: string;
	compact?: boolean;
}) {
	const locale = useLocale();
	const { keepOpen } = useIsland();
	const [drag, setDragState] = useState<{ key: string; value: number } | null>(null);
	const setDrag = (value: number | null) => setDragState(value === null ? null : { key: trackKey, value });
	const dragValue = drag?.key === trackKey ? drag.value : null;
	const pointer = useRef<number | null>(null);
	const duration = Math.max(0, music.durationMs);
	const shown = Math.min(duration, Math.max(0, dragValue ?? position));
	const progress = duration ? shown / duration : 0;
	// biome-ignore lint/correctness/useExhaustiveDependencies: a track change must release the previous track’s seek capture.
	useEffect(
		() => () => {
			if (pointer.current !== null) {
				pointer.current = null;
				keepOpen(false, "music-seek");
			}
		},
		[keepOpen, trackKey],
	);
	const pointerValue = (event: PointerEvent<HTMLInputElement>) => {
		const bounds = event.currentTarget.getBoundingClientRect();
		return Math.round(duration * Math.min(1, Math.max(0, (event.clientX - bounds.left) / (bounds.width || 1))));
	};
	const clearDrag = () => {
		pointer.current = null;
		setDrag(null);
		keepOpen(false, "music-seek");
	};

	return (
		<div
			className={cn(
				"flex min-w-0 items-center text-white/65 tabular-nums",
				compact ? "gap-2 text-[10px]/3" : "gap-2.5 text-xs/4",
			)}
			data-music-seek
		>
			<span className="min-w-[5ch] shrink-0" aria-hidden="true">
				{formatTime(duration ? shown : position)}
			</span>
			<div
				className="relative flex h-full min-w-0 flex-1 items-center rounded-md outline-none focus-within:ring-2 focus-within:ring-white/75"
				data-no-drag
			>
				<div
					aria-hidden="true"
					className={cn("relative flex-1 overflow-hidden rounded-full bg-white/20", compact ? "h-1" : "h-[7px]")}
				>
					<div
						data-playing={music.playing}
						data-indeterminate={!duration}
						className={`music-progress absolute inset-0 origin-left rounded-[inherit] bg-white/75 ${duration && dragValue === null ? "motion-safe:transition-transform motion-safe:duration-180" : ""}`}
						style={duration ? { transform: `scaleX(${progress})` } : undefined}
					/>
				</div>
				{duration > 0 && (
					<input
						type="range"
						min={0}
						max={duration}
						step="any"
						value={shown}
						aria-label={locale.toLowerCase().startsWith("zh") ? "播放进度" : "Playback position"}
						aria-valuetext={`${formatTime(shown)} / ${formatTime(duration)}`}
						className="absolute inset-0 m-0 size-full cursor-pointer touch-none opacity-0"
						onPointerDown={(event) => {
							if (event.button !== 0 || pointer.current !== null) return;
							event.preventDefault();
							event.currentTarget.focus();
							pointer.current = event.pointerId;
							event.currentTarget.setPointerCapture(event.pointerId);
							setDrag(pointerValue(event));
							keepOpen(true, "music-seek");
						}}
						onPointerMove={(event) => {
							if (pointer.current === event.pointerId) setDrag(pointerValue(event));
						}}
						onChange={(event) => {
							if (pointer.current === null) void musicAction("seek", Math.round(event.currentTarget.valueAsNumber));
						}}
						onPointerUp={(event) => {
							if (pointer.current !== event.pointerId) return;
							void musicAction("seek", pointerValue(event));
							clearDrag();
						}}
						onKeyDown={(event) => {
							const delta = { ArrowRight: 5000, ArrowUp: 5000, ArrowLeft: -5000, ArrowDown: -5000 }[event.key];
							if (delta === undefined) return;
							event.preventDefault();
							event.stopPropagation();
							void musicAction("seek", Math.round(Math.min(duration, Math.max(0, shown + delta))));
						}}
						onPointerCancel={clearDrag}
						onLostPointerCapture={clearDrag}
						onClick={(event) => event.stopPropagation()}
					/>
				)}
			</div>
			<span className="min-w-[6ch] shrink-0 text-right" aria-hidden="true">
				{duration ? `−${formatTime(duration - shown)}` : "–:––"}
			</span>
		</div>
	);
}
