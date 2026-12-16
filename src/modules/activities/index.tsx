import { RefreshCwIcon } from "lucide-react";
import { useEffect } from "react";
/**
 * Live activities — alerts and ongoing activities from the local HTTP API,
 * plus the system's own (volume, battery, Bluetooth headphones) and alerts
 * other modules raise (a Windows notification arriving, Claude answering).
 * Backend: `src-tauri/src/providers/activities/`.
 *
 * An alert (with an expiry) takes over the compact island until it runs out;
 * ongoing activities stay until removed and are listed in the panel.
 */
import { Glyph } from "../../components/Glyph";
import { Empty } from "../../components/ui/text";
import { useProvider } from "../../core/bridge";
import { useT } from "../../core/i18n";
import { macAppearanceEnabled } from "../../core/plugins/appearancePlugin";
import { activityPetReaction, reactPet } from "../../core/plugins/coopanionEvents";
import { useAvailableCommunityPlugins } from "../../core/plugins/registry";
import { moduleEnabled, readSetting, useSettings } from "../../core/settings";
import type { IslandModule, ModuleView } from "../../core/types";
import { activityNotificationPreset, pickActivitySlots } from "./activityHelpers";
import { ActivityCard } from "./components/ActivityCard";
import { ActivityCompactLeft, ActivityCompactLevel, ActivityCompactRight } from "./components/ActivityCompact";
import { ApiSettings } from "./components/ApiSettings";
import { activitySettings, SOURCE_SETTING } from "./settings";
import { ACTIVITIES_PROVIDER, type ActivitiesState, type Activity } from "./types";

const MAX_ROWS = 4;

/** Sources owned by other modules: shown only while that module is on. */
const MODULE_SOURCES: Record<string, string> = {
	notification: "notifications",
	ask: "ask",
	monitor: "monitor",
};

export const activitiesModule: IslandModule = {
	id: "activities",
	title: "activities.title",
	settingsIcon: <RefreshCwIcon size={14} />,
	settings: Object.values(activitySettings),
	SettingsSection: ApiSettings,
	useHiddenSettings() {
		const state = useProvider<ActivitiesState>(ACTIVITIES_PROVIDER);
		return state?.hasBattery === false ? [activitySettings.battery.key] : [];
	},
	useView(): ModuleView {
		const state = useProvider<ActivitiesState>(ACTIVITIES_PROVIDER);
		const settings = useSettings();
		const macCompact = macAppearanceEnabled(useAvailableCommunityPlugins());

		const shown = (a: Activity) => {
			const owner = MODULE_SOURCES[a.source];
			if (owner) return readSetting(settings, moduleEnabled({ id: owner, title: "activities.title" }));
			return readSetting(settings, SOURCE_SETTING[a.source] ?? activitySettings.api);
		};
		const items = (state?.items ?? []).filter(shown);
		const { alert, ongoing, top } = pickActivitySlots(items);
		const reaction = activityPetReaction(alert ?? undefined);
		const reactionId = reaction && alert ? `${alert.id}:${alert.updatedAt}` : null;
		useEffect(() => {
			if (reactionId && reaction) reactPet(reaction);
		}, [reaction, reactionId]);

		const icon = top?.image ? (
			<img src={top.image} alt="" draggable={false} />
		) : top ? (
			<Glyph name={top.icon} size={16} color={top.color ?? "#fff"} />
		) : (
			<RefreshCwIcon size={16} />
		);
		return {
			active: !!top,
			priority: top?.priority ?? 0,
			sideEligible: top?.expiresAt == null,
			hidden: !top,
			accent: top?.color ?? undefined,
			icon,
			split: top
				? {
						icon,
						value: top.progress != null ? `${Math.round(top.progress * 100)}%` : top.title,
						progress: top.progress != null ? Math.round(top.progress * 100) : undefined,
						accent: top.color ?? undefined,
					}
				: undefined,
			compact: top && {
				content:
					top.style === "level" && top.progress != null && !macCompact ? (
						<ActivityCompactLevel activity={top} />
					) : undefined,
				left: <ActivityCompactLeft activity={top} />,
				right: <ActivityCompactRight activity={top} />,
				width: 320,
			},
			notificationPreset: alert?.expand ? activityNotificationPreset(alert) : undefined,
			expanded: alert ? (
				<div className="flex h-full min-h-0 flex-col" data-panel-fill>
					<div className="my-auto">
						<ActivityCard activity={alert} apiPort={state?.apiPort} />
					</div>
				</div>
			) : ongoing.length > MAX_ROWS ? (
				<div className="flex h-full flex-col gap-1 overflow-y-auto [scrollbar-width:none]" data-scroll data-panel-fill>
					{ongoing.map((a) => (
						<ActivityCard key={a.id} activity={a} compact apiPort={state?.apiPort} />
					))}
				</div>
			) : (
				<div className="flex flex-col gap-1">
					{ongoing.map((a) => (
						<ActivityCard key={a.id} activity={a} compact apiPort={state?.apiPort} />
					))}
					{!ongoing.length && <NothingYet />}
				</div>
			),
			// Alerts that ask for it (notifications, low battery, "Claude answered") open the island.
			activityKey: alert?.expand ? `${alert.id}:${alert.updatedAt}` : undefined,
		};
	},
};

/** Pinned to the tab bar with nothing going on. */
function NothingYet() {
	const t = useT();
	return <Empty>{t("activities.empty")}</Empty>;
}
