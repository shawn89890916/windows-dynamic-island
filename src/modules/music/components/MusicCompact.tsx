import { AudioLinesIcon } from "lucide-react";
import { Marquee } from "../../../components/Marquee";
import { cn } from "../../../core/cn";
import { useSetting } from "../../../core/settings";
import { useLayoutBox } from "../../../core/useLayoutBox";
import { formatTime, type MusicState, useLivePosition } from "../hooks/useMusic";
import { type TrackHandover, useTrackHandover } from "../hooks/useTrackHandover";
import { fitCompactMusic } from "../layout";
import { musicSettings } from "../settings";
import { Artwork, TrackArtwork } from "./Artwork";
import { TrackLine } from "./TrackLine";
import { Visualizer } from "./Visualizer";

export function MusicCompactArtwork({
	music,
	size,
	zoom = true,
	rotation = true,
	handover,
}: {
	music: MusicState;
	size: number;
	zoom?: boolean;
	rotation?: boolean;
	handover?: TrackHandover;
}) {
	const rotateArtwork = useSetting(musicSettings.rotateArtwork) && rotation;
	return (
		<span
			className={cn("inline-flex shrink-0", rotateArtwork && "motion-safe:animate-[spin_18s_linear_infinite]")}
			style={rotateArtwork ? { animationPlayState: music.playing ? "running" : "paused" } : undefined}
		>
			{handover ? (
				<TrackArtwork
					handover={handover}
					size={size}
					radius={rotateArtwork ? size / 2 : Math.min(4, size / 4)}
					zoom={zoom}
				/>
			) : (
				<Artwork
					src={music.thumbnail}
					size={size}
					radius={rotateArtwork ? size / 2 : Math.min(4, size / 4)}
					trackKey={music.title}
					zoom={zoom}
				/>
			)}
		</span>
	);
}

export function MusicCover({ music }: { music: MusicState }) {
	return (
		<>
			<MusicCompactArtwork music={music} size={16} />
			<span className="sr-only">{[music.title, music.artist].filter(Boolean).join(" · ")}</span>
		</>
	);
}

export function MusicWaveform({
	music,
	accent,
	showVisualizer,
}: {
	music: MusicState;
	accent: string;
	showVisualizer: boolean;
}) {
	return showVisualizer ? (
		<Visualizer playing={music.playing} color={accent} height={15} barWidth={2} />
	) : (
		<AudioLinesIcon aria-hidden size={16} color={accent} />
	);
}

/** The resting activity stays on either side of the camera-shaped negative space. */
export function MusicEdges({
	music,
	accent,
	showVisualizer,
}: {
	music: MusicState;
	accent: string;
	showVisualizer: boolean;
}) {
	const { ref, width, height } = useLayoutBox<HTMLDivElement>();
	const handover = useTrackHandover({
		key: JSON.stringify([music.appId, music.title, music.artist, music.album]),
		src: music.thumbnail,
		title: music.title,
		artist: music.artist,
		accent,
	});
	const art = Math.min(16, height * 0.76, Math.max(0, width * 0.28));
	return (
		<div ref={ref} className="flex h-full min-w-0 flex-1 items-center justify-between" data-music-edges>
			{art > 0 && (
				<span data-music-leading>
					<TrackArtwork handover={handover} size={art} radius={Math.min(4, art / 3)} zoom={false} />
				</span>
			)}
			<span className="sr-only">{[music.title, music.artist].filter(Boolean).join(" · ")}</span>
			{width >= 48 && height >= 14 && (
				<span data-music-trailing aria-hidden="true">
					<MusicWaveform music={music} accent={accent} showVisualizer={showVisualizer} />
				</span>
			)}
		</div>
	);
}

/** Fit artwork, both text lines, playback time and waveform to the same visible slot. */
export function MusicCompact({
	music,
	accent,
	showVisualizer,
	rotation = true,
}: {
	music: MusicState;
	accent: string;
	showVisualizer: boolean;
	rotation?: boolean;
}) {
	const position = useLivePosition(music);
	const { ref, width, height } = useLayoutBox<HTMLDivElement>();
	const handover = useTrackHandover({
		key: JSON.stringify([music.appId, music.title, music.artist, music.album]),
		src: music.thumbnail,
		title: music.title,
		artist: music.artist,
		accent,
	});
	const layout = fitCompactMusic(
		width,
		height,
		Boolean(handover.current.artist || handover.previous?.artist),
		showVisualizer,
	);
	return (
		<div
			ref={ref}
			className="flex h-full min-h-0 min-w-0 flex-1 items-center justify-between"
			style={{ gap: layout.gap }}
			data-music-compact
		>
			{width > 0 && height > 0 && (
				<>
					<div className="relative flex min-w-0 flex-1 items-center" style={{ gap: layout.gap }}>
						<MusicCompactArtwork music={music} size={layout.artwork} handover={handover} rotation={rotation} />
						<div className="flex max-w-47.5 min-w-0 flex-col" style={{ lineHeight: layout.lineHeight }}>
							<span className="block font-semibold text-text" style={{ fontSize: layout.title }}>
								<TrackLine handover={handover} field="title" render={(text) => <Marquee text={text} />} />
							</span>
							{layout.showArtist && (
								<span className="block font-medium text-text-dim" style={{ fontSize: layout.artist }} data-music-artist>
									<TrackLine handover={handover} field="artist" render={(text) => <Marquee text={text} />} />
								</span>
							)}
						</div>
					</div>
					<div className="flex shrink-0 items-center" style={{ gap: layout.gap }}>
						<span
							className={cn("font-semibold text-text-dim tabular-nums", !music.playing && "text-text-faint")}
							style={{ fontSize: layout.time, lineHeight: 1.5 }}
						>
							{formatTime(position)}
						</span>
						{layout.wave > 0 && (
							<Visualizer playing={music.playing} color={accent} height={layout.wave} barWidth={layout.bar} />
						)}
					</div>
				</>
			)}
		</div>
	);
}
