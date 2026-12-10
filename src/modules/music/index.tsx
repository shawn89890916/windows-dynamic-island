import { MusicIcon } from "lucide-react";
import { variantOf, WINDOWS_BARE_IDLE_HEIGHT } from "../../components/island/geometry";
/**
 * Music module — Spotify and any other player exposed through the Windows
 * media controls (browsers, Apple Music, VLC…). Everything music-related lives
 * in this folder; its backend counterpart is `src-tauri/src/providers/music/`.
 */
import { useAppearance } from "../../core/appearance";
import { macAppearanceEnabled } from "../../core/plugins/appearancePlugin";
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
		const macCompact = macAppearanceEnabled(useAvailableCommunityPlugins());
		const look = useAppearance();
		const slim = look.style === "windows" && !macCompact;
		const videoEnabled = useSetting(musicSettings.video);
		const musicCard = slim && Boolean(music?.available) && !(videoEnabled && music?.youtubeId);
		const accent = useAccentColor(music?.thumbnail);
		const autoExpand = useSetting(musicSettings.autoExpand);
		const showVisualizer = useSetting(musicSettings.visualizer);

		return {
			active,
			swipeActivityKey: music ? JSON.stringify([music.appId, music.title, music.artist]) : undefined,
			priority: music?.playing ? 50 : 10,
			accent,
			icon: <Artwork src={music?.thumbnail} size={22} radius={11} />,
			split: music
				? {
						icon: <Artwork src={music.thumbnail} size={20} radius={10} />,
						value: music.title || music.appName,
						accent,
						pulse: music.playing,
						marquee: true,
					}
				: undefined,
			compact: music && {
				icon: <MusicCompactArtwork music={music} size={22} />,
				sideLabel: music.title.trim() || undefined,
				content: macCompact ? undefined : slim ? (
					<MusicEdges music={music} accent={accent} showVisualizer={showVisualizer} />
				) : (
					<MusicCompact music={music} accent={accent} showVisualizer={showVisualizer} />
				),
				left: macCompact ? <MusicCover music={music} /> : undefined,
				right: macCompact ? <MusicWaveform music={music} accent={accent} showVisualizer={showVisualizer} /> : undefined,
				width: slim ? 168 : 320,
				height: slim ? (look.idleClock ? variantOf(look).idle.height : WINDOWS_BARE_IDLE_HEIGHT) : undefined,
			},
			expanded: <MusicPanel music={music} accent={accent} showVisualizer={showVisualizer} compactCard={musicCard} />,
			expandedSize: musicCard
				? { width: 300, height: 126, radius: 22 }
				: music?.available
					? { width: 560, height: 220 }
					: { width: 560, height: 96 },
			standalonePanel: musicCard,
			activityKey: autoExpand && music?.playing ? `${music.title}|${music.artist}` : undefined,
		};
	},
};
