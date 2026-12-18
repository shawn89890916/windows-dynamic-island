import { MusicIcon } from "lucide-react";
import { useEffect, useRef } from "react";
/**
 * Music module — Spotify and any other player exposed through the Windows
 * media controls (browsers, Apple Music, VLC…). Everything music-related lives
 * in this folder; its backend counterpart is `src-tauri/src/providers/music/`.
 */
import { useAppearance } from "../../core/appearance";
import { macAppearanceEnabled } from "../../core/plugins/appearancePlugin";
import { reactPet } from "../../core/plugins/coopanionEvents";
import { useAvailableCommunityPlugins } from "../../core/plugins/registry";
import { useSetting } from "../../core/settings";
import type { IslandModule, ModuleView } from "../../core/types";
import { Artwork } from "./components/Artwork";
import { MusicCompact, MusicCompactArtwork, MusicCover, MusicEdges, MusicWaveform } from "./components/MusicCompact";
import { MusicPanel } from "./components/MusicPanel";
import { SpotifySettings } from "./components/SpotifySettings";
import { useAccentColor } from "./hooks/useAccentColor";
import { useMusic } from "./hooks/useMusic";
import { musicSettings } from "./settings";

export const musicModule: IslandModule = {
	id: "music",
	title: "music.title",
	settingsIcon: <MusicIcon size={15} />,
	settings: Object.values(musicSettings),
	SettingsSection: SpotifySettings,
	useView(): ModuleView {
		const { music, active } = useMusic();
		const lastTrack = useRef<{ key: string; playing: boolean } | null>(null);
		const playing = active && music?.playing === true;
		// Never send song names or artist names to the companion.
		const trackKey = music ? JSON.stringify([music.appId, music.title, music.artist]) : "";
		useEffect(() => {
			const last = lastTrack.current;
			lastTrack.current = { key: trackKey, playing };
			if (!last) return;
			if (playing && !last.playing) reactPet("music.playing");
			else if (!playing && last.playing) reactPet("music.paused");
			else if (playing && trackKey !== last.key) reactPet("music.changed");
		}, [playing, trackKey]);
		const macCompact = macAppearanceEnabled(useAvailableCommunityPlugins());
		const look = useAppearance();
		const slim = look.style === "windows" && !macCompact;
		const accent = useAccentColor(music?.thumbnail);
		const autoExpand = useSetting(musicSettings.autoExpand);
		const showVisualizer = useSetting(musicSettings.visualizer);

		return {
			active,
			swipeActivityKey: music ? JSON.stringify([music.appId, music.title, music.artist]) : undefined,
			priority: music?.playing ? 50 : 10,
			accent,
			icon: <MusicIcon size={16} />,
			split: music
				? {
						icon: <Artwork src={music.thumbnail} size={music.thumbnail ? 22 : 16} radius={4} />,
						value: music.title || music.appName,
						accent,
						pulse: music.playing,
						marquee: true,
					}
				: undefined,
			compact: music && {
				icon: <MusicCompactArtwork music={music} size={16} />,
				sideLabel: music.title.trim() || undefined,
				content: macCompact ? undefined : slim ? (
					<MusicEdges music={music} accent={accent} showVisualizer={showVisualizer} />
				) : (
					<MusicCompact music={music} accent={accent} showVisualizer={showVisualizer} />
				),
				left: macCompact ? <MusicCover music={music} /> : undefined,
				right: macCompact ? <MusicWaveform music={music} accent={accent} showVisualizer={showVisualizer} /> : undefined,
				width: slim ? 168 : 320,
			},
			expanded: <MusicPanel music={music} accent={accent} showVisualizer={showVisualizer} />,
			activityKey: autoExpand && music?.playing ? `${music.title}|${music.artist}` : undefined,
		};
	},
};
