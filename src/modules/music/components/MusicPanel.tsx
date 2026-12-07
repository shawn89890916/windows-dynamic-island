import { MusicIcon, PauseIcon, PlayIcon } from "lucide-react";
import { Marquee } from "../../../components/Marquee";
import { useT } from "../../../core/i18n";
import { useSetting } from "../../../core/settings";
import { useLayoutBox } from "../../../core/useLayoutBox";
import { formatTime, type MusicState, musicAction, useLivePosition } from "../hooks/useMusic";
import { closePip, openPip, usePipOpen } from "../hooks/usePip";
import { fitExpandedMusic } from "../layout";
import { musicSettings } from "../settings";
import { Artwork } from "./Artwork";
import { Controls } from "./Controls";
import { MusicCompact } from "./MusicCompact";
import { Visualizer } from "./Visualizer";
import { VolumeSliders } from "./VolumeSliders";
import { useMirrorVideo, YouTubeMirror } from "./YouTubeMirror";

/** Expanded now-playing panel. */
export function MusicPanel({
	music,
	accent,
	showVisualizer = true,
}: {
	music: MusicState | undefined;
	accent: string;
	showVisualizer?: boolean;
}) {
	const position = useLivePosition(music);
	const t = useT();
	const pinned = usePipOpen();
	const videoEnabled = useSetting(musicSettings.video);
	const mirror = useMirrorVideo(music?.youtubeId);
	const { ref, width, height } = useLayoutBox<HTMLDivElement>();
	const layout = fitExpandedMusic(width, height);
	// While pinned, only the pinned window plays the video.
	const video = videoEnabled && !pinned ? mirror : null;

	if (!music?.available) {
		return (
			<div
				ref={ref}
				className="flex h-full min-h-0 min-w-0 items-center justify-center gap-2.5 font-semibold text-text-faint"
				data-music-panel
				data-panel-fill
			>
				<MusicIcon size={Math.min(26, height * 0.72)} className="shrink-0" />
				<span className="truncate" style={{ fontSize: Math.min(14, height * 0.55) }}>
					{t("music.nothingPlaying")}
				</span>
			</div>
		);
	}

	const progress = music.durationMs ? position / music.durationMs : 0;
	const subtitle = [music.artist, music.album].filter(Boolean).join(" — ") || music.appName;
	const openPlayer = (e: React.MouseEvent) => {
		e.stopPropagation();
		musicAction("focus");
	};

	return (
		<div ref={ref} className="flex h-full min-h-0 min-w-0 items-center" data-music-panel data-panel-fill>
			{width > 0 &&
				height > 0 &&
				(layout.compact ? (
					<div className="flex h-full w-full min-w-0 items-center gap-1">
						<MusicCompact music={music} accent={accent} showVisualizer={showVisualizer} rotation={false} />
						{width >= 80 && height >= 12 && (
							<button
								type="button"
								className="grid shrink-0 place-items-center rounded-full bg-white/8"
								style={{ width: Math.min(height * 0.75, 26), height: Math.min(height * 0.75, 26) }}
								aria-label={t(music.playing ? "music.pause" : "music.play")}
								onClick={(event) => {
									event.stopPropagation();
									musicAction("toggle");
								}}
							>
								{music.playing ? (
									<PauseIcon size={Math.min(height * 0.48, 17)} />
								) : (
									<PlayIcon size={Math.min(height * 0.48, 17)} />
								)}
							</button>
						)}
					</div>
				) : (
					<div
						className="flex h-28 w-full min-w-0 items-center gap-4.5"
						style={{ "--accent": accent, zoom: layout.scale, width: width / layout.scale } as React.CSSProperties}
						data-music-full
					>
						{video ? (
							// YouTube in a browser: the video itself plays here (muted, in sync with the tab).
							<div className="group/video relative h-28 w-50 flex-none overflow-hidden rounded-2xl bg-black">
								<YouTubeMirror videoId={video} positionMs={position} playing={music.playing} live={!music.durationMs} />
								<button
									type="button"
									className="absolute top-1.5 right-1.5 rounded-[11px] bg-black/65 px-2.25 py-0.75 text-[11.5px] font-semibold text-white opacity-0 transition-[opacity,background] duration-200 group-hover/video:opacity-100 hover:bg-[rgba(28,28,30,0.92)]"
									onClick={(e) => {
										e.stopPropagation();
										openPip();
									}}
								>
									{t("music.pin")}
								</button>
							</div>
						) : (
							<button
								type="button"
								className="relative block flex-none text-left transition-[opacity,color,transform] duration-200 hover:opacity-82 active:scale-97"
								title={music.appName}
								onClick={openPlayer}
							>
								<Artwork
									src={music.thumbnail}
									size={112}
									radius={20}
									trackKey={music.title}
									glow={accent}
									zoom={layout.scale === 1}
								/>
								{music.appIcon && !pinned && (
									<span className="pointer-events-none absolute -right-1 -bottom-1 grid size-6.5 place-items-center rounded-[9px] bg-[#1c1c1f] shadow-[0_0_0_2.5px_#000]">
										<img src={music.appIcon} alt="" draggable={false} className="size-4" />
									</span>
								)}
								{pinned && (
									<span
										className="absolute inset-x-1.5 bottom-1.5 cursor-pointer rounded-[11px] bg-black/65 px-2.25 py-0.75 text-center text-[10.5px] font-semibold text-white transition-[opacity,background] duration-200 hover:bg-[rgba(28,28,30,0.92)]"
										title={t("music.unpin")}
										onClick={(e) => {
											e.stopPropagation();
											closePip();
										}}
									>
										{t("music.pinned")}
									</span>
								)}
							</button>
						)}

						<div className="flex h-28 min-w-0 flex-1 flex-col justify-between">
							<div className="flex items-start gap-3">
								<div className="min-w-0 flex-1">
									<button
										type="button"
										className="relative block flex-none text-left transition-[opacity,color,transform] duration-200 hover:opacity-82 active:scale-97 w-full min-w-0"
										title={music.appName}
										onClick={openPlayer}
									>
										<Marquee text={music.title} className="text-[17px]/[1.3] font-[650] tracking-[-0.01em]" />
									</button>
									<Marquee text={subtitle} className="text-[13.5px]/[1.35] text-text-dim" />
								</div>
								{showVisualizer && (
									<Visualizer playing={music.playing} color={accent} height={30} barWidth={4.5} className="mt-1" />
								)}
							</div>

							<div className="flex items-center gap-2.5">
								<span className="min-w-9.5 text-[11px] text-text-faint">{formatTime(position)}</span>
								<div
									data-no-drag
									className="relative h-1.25 flex-1 cursor-pointer overflow-hidden rounded-full bg-white/14 transition-[height] duration-200 ease-[ease] hover:h-2"
									onClick={(e) => {
										if (!music.durationMs) return;
										const r = e.currentTarget.getBoundingClientRect();
										musicAction("seek", Math.round(((e.clientX - r.left) / r.width) * music.durationMs));
									}}
								>
									<div
										data-playing={music.playing}
										data-indeterminate={!music.durationMs}
										className="music-progress absolute inset-0 origin-left rounded-[inherit] bg-[linear-gradient(90deg,color-mix(in_srgb,var(--accent)_70%,#fff),#fff)]"
										style={
											music.durationMs ? { transform: `scaleX(${Math.max(0, Math.min(1, progress))})` } : undefined
										}
									/>
								</div>
								<span className="min-w-9.5 text-[11px] text-text-faint text-right">
									{music.durationMs ? `-${formatTime(music.durationMs - position)}` : "--:--"}
								</span>
							</div>

							<div className="-ml-1 flex items-center justify-between gap-2">
								<Controls music={music} />
								{/* Dragging a slider must not drag the island. */}
								<div className="flex min-w-0 flex-1 justify-end gap-1.5" data-no-drag>
									<VolumeSliders music={music} />
								</div>
							</div>
						</div>
					</div>
				))}
		</div>
	);
}
