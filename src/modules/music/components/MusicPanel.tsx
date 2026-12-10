import { Grid2X2Icon, MusicIcon, PauseIcon, PlayIcon } from "lucide-react";
import type { CSSProperties } from "react";
import { cn } from "../../../core/cn";
import { useT } from "../../../core/i18n";
import { useIsland } from "../../../core/island";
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
	compactCard = false,
}: {
	music: MusicState | undefined;
	accent: string;
	showVisualizer?: boolean;
	compactCard?: boolean;
}) {
	const position = useLivePosition(music);
	const t = useT();
	const { expand } = useIsland();
	const pinned = usePipOpen();
	const videoEnabled = useSetting(musicSettings.video);
	const mirror = useMirrorVideo(music?.youtubeId);
	const { ref, width, height } = useLayoutBox<HTMLDivElement>();
	const layout = fitExpandedMusic(width, height);
	const tooSmall = compactCard ? width < 155 || height < 97 : layout.compact;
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
		<div
			ref={ref}
			className="flex h-full min-h-0 min-w-0 items-center"
			data-music-panel
			data-panel-fill
			data-music-card={compactCard || undefined}
		>
			{width > 0 &&
				height > 0 &&
				(tooSmall ? (
					<div className="flex h-full w-full min-w-0 items-center gap-1">
						<MusicCompact music={music} accent={accent} showVisualizer={showVisualizer} rotation={false} />
						{compactCard && width >= 110 && height >= 24 && (
							<button
								type="button"
								data-no-drag
								data-music-launcher
								aria-label={t("layout.launcher")}
								className="grid size-7 shrink-0 place-items-center rounded-full hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white"
								onClick={(event) => {
									event.stopPropagation();
									expand("launcher");
								}}
							>
								<Grid2X2Icon size={13} aria-hidden="true" />
							</button>
						)}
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
						className={cn(
							"grid w-full min-w-0",
							compactCard ? "grid-rows-[40px_17px_34px] gap-1.5 px-3.5" : "grid-rows-[72px_24px_44px] gap-2 px-1",
						)}
						style={
							compactCard
								? ({ "--music-menu-height": `${Math.max(38, height - 60)}px` } as CSSProperties)
								: { zoom: layout.scale, width: width / layout.scale }
						}
						data-music-full
					>
						<div className={cn("flex min-w-0 items-center", compactCard ? "gap-2" : "gap-3.5")} data-music-track>
							<div className="relative shrink-0">
								{video && !compactCard ? (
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
										className={cn(
											"block outline-none transition-opacity hover:opacity-85 focus-visible:ring-2 focus-visible:ring-white",
											compactCard ? "rounded-[7px]" : "rounded-[14px]",
										)}
										title={pinned ? t("music.unpin") : music.appName}
										aria-label={pinned ? t("music.unpin") : music.appName}
										onClick={(e) => {
											if (!pinned) return openPlayer(e);
											e.stopPropagation();
											closePip();
										}}
									>
										<TrackArtwork handover={handover} size={compactCard ? 39 : 72} radius={compactCard ? 7 : 14} />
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
									<span
										className={cn(
											"block truncate font-semibold tracking-[-0.025em]",
											compactCard ? "text-[12px]/[1.2]" : "text-[22px]/[1.13]",
										)}
									>
										<TrackLine handover={handover} field="title" />
									</span>
								</button>
								<div title={handover.current.artist}>
									<span
										className={cn(
											"block truncate font-normal tracking-[-0.015em] text-white/62",
											compactCard ? "text-[11px]/[1.2]" : "text-[19px]/[1.2]",
										)}
									>
										<TrackLine handover={handover} field="artist" />
									</span>
								</div>
							</div>
							{showVisualizer && (
								<Visualizer
									playing={music.playing}
									color={accent}
									height={compactCard ? 14 : 29}
									barWidth={compactCard ? 2 : 3}
									className={compactCard ? "shrink-0 self-center" : "mr-2 mt-1 self-start"}
								/>
							)}
						</div>
						<PlaybackProgress
							trackKey={`${music.appId}-${music.title}-${music.durationMs}`}
							music={music}
							position={position}
							compact={compactCard}
						/>
						<div className="group/transport relative flex min-w-0 items-center justify-center" data-music-transport>
							{compactCard && (
								<button
									type="button"
									data-no-drag
									data-music-launcher
									aria-label={t("layout.launcher")}
									title={t("layout.launcher")}
									className="absolute left-0 grid size-7 place-items-center rounded-full opacity-0 outline-none hover:bg-white/10 group-hover/transport:opacity-75 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-white"
									onClick={(event) => {
										event.stopPropagation();
										expand("launcher");
									}}
								>
									<Grid2X2Icon size={14} aria-hidden="true" />
								</button>
							)}
							<Controls music={music} compact={compactCard} />
							<PlaybackOutput music={music} compact={compactCard} />
						</div>
					</div>
				))}
		</div>
	);
}
