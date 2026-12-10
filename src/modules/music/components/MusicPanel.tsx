import { MusicIcon, PauseIcon, PlayIcon } from "lucide-react";
import { useT } from "../../../core/i18n";
import { useSetting } from "../../../core/settings";
import { useLayoutBox } from "../../../core/useLayoutBox";
import { type MusicState, musicAction, useLivePosition } from "../hooks/useMusic";
import { closePip, openPip, usePipOpen } from "../hooks/usePip";
import { useTrackHandover } from "../hooks/useTrackHandover";
import { fitExpandedMusic } from "../layout";
import { musicSettings } from "../settings";
import { TrackArtwork } from "./Artwork";
import { Controls } from "./Controls";
import { MusicCompact } from "./MusicCompact";
import { PlaybackOutput } from "./PlaybackOutput";
import { PlaybackProgress } from "./PlaybackProgress";
import { TrackLine } from "./TrackLine";
import { Visualizer } from "./Visualizer";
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
	const handover = useTrackHandover({
		key: JSON.stringify([music?.appId, music?.title, music?.artist, music?.album]),
		src: music?.thumbnail,
		title: music?.title || music?.appName,
		artist: music?.artist || music?.album || music?.appName,
		accent,
	});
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
						className="grid w-full min-w-0 grid-rows-[72px_24px_44px] gap-2 px-1"
						style={{ zoom: layout.scale, width: width / layout.scale }}
						data-music-full
					>
						<div className="flex min-w-0 items-center gap-3.5" data-music-track>
							<div className="relative shrink-0">
								{video ? (
									// Only this window plays the muted, synchronized video unless pinned.
									<div className="group/video relative h-[72px] w-32 overflow-hidden rounded-[14px] bg-black">
										<YouTubeMirror
											videoId={video}
											positionMs={position}
											playing={music.playing}
											live={!music.durationMs}
										/>
										<button
											type="button"
											data-no-drag
											className="absolute top-1 right-1 rounded-lg bg-black/75 px-2 py-1 text-[11px] font-semibold text-white opacity-0 transition-opacity focus-visible:opacity-100 group-hover/video:opacity-100"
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
										data-no-drag
										className="block rounded-[14px] outline-none transition-opacity hover:opacity-85 focus-visible:ring-2 focus-visible:ring-white"
										title={pinned ? t("music.unpin") : music.appName}
										aria-label={pinned ? t("music.unpin") : music.appName}
										onClick={(e) => {
											if (!pinned) return openPlayer(e);
											e.stopPropagation();
											closePip();
										}}
									>
										<TrackArtwork handover={handover} size={72} radius={14} />
									</button>
								)}
							</div>
							<div className="min-w-0 flex-1">
								<button
									type="button"
									data-no-drag
									className="block w-full min-w-0 rounded-sm text-left text-white outline-none hover:opacity-85 focus-visible:ring-2 focus-visible:ring-white"
									title={handover.current.title}
									onClick={openPlayer}
								>
									<span className="block truncate text-[22px]/[1.13] font-semibold tracking-[-0.025em]">
										<TrackLine handover={handover} field="title" />
									</span>
								</button>
								<div title={handover.current.artist}>
									<span className="block truncate text-[19px]/[1.2] font-normal tracking-[-0.015em] text-white/62">
										<TrackLine handover={handover} field="artist" />
									</span>
								</div>
							</div>
							{showVisualizer && (
								<Visualizer
									playing={music.playing}
									color={accent}
									height={29}
									barWidth={3}
									className="mr-2 mt-1 self-start"
								/>
							)}
						</div>
						<PlaybackProgress
							trackKey={`${music.appId}-${music.title}-${music.durationMs}`}
							music={music}
							position={position}
						/>
						<div className="relative flex min-w-0 items-center justify-center" data-music-transport>
							<Controls music={music} />
							<PlaybackOutput music={music} />
						</div>
					</div>
				))}
		</div>
	);
}
