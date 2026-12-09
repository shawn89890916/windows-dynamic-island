import { BellIcon } from "lucide-react";
/**
 * Windows notifications — WhatsApp, Teams, Outlook… mirrored into the
 * island. New ones arrive as alerts (through the activities module); this
 * module keeps the recent history. Backend: `src-tauri/src/providers/notifications/`.
 */
import { useProvider } from "../../core/bridge";
import type { IslandModule, ModuleView } from "../../core/types";
import { NotificationsPanel } from "./components/NotificationsPanel";
import { NotificationsSettings } from "./components/NotificationsSettings";
import { NOTIFICATION_BLUE, NOTIFICATIONS_PROVIDER, type NotificationsState } from "./types";

const ROW = 52;

export const notificationsModule: IslandModule = {
	id: "notifications",
	title: "notifications.title",
	settingsIcon: <BellIcon size={14} />,
	SettingsSection: NotificationsSettings,
	useView(): ModuleView {
		const state = useProvider<NotificationsState>(NOTIFICATIONS_PROVIDER);
		const items = state?.items ?? [];
		return {
			// New items are shown once by the Activities peek. This view is history only.
			active: false,
			priority: 30,
			sideEligible: false,
			hidden: items.length === 0,
			accent: NOTIFICATION_BLUE,
			icon: <BellIcon size={14} color={NOTIFICATION_BLUE} />,
			expanded: <NotificationsPanel state={state} />,
			expandedSize: { width: 560, height: 66 + Math.min(Math.max(items.length, 1), 4) * ROW },
		};
	},
};
