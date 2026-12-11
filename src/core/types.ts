import type { ComponentType, ReactNode } from "react";
import type { MessageKey } from "./i18n";
import type { SettingDef } from "./settings";
import type { ShortcutId } from "./shortcuts";

/** Single-line high-contrast live readout for a detached side-island pill. */
export interface SplitDetail {
	icon?: ReactNode;
	value: ReactNode;
	marquee?: boolean;
	/** 0..100 progress rendered as a clean circular ring on the leading side. */
	progress?: number;
	accent?: string;
	/** Trailing subtle live status dot (shown independently on the right, never overlapping the ring). */
	pulse?: boolean;
}

/** What a module wants the island to render right now. */
export type NotificationPreset = "brief" | "message";

export interface ModuleView {
	/** A toolbar-free notification with a shorter shell than a full panel. */
	notificationPreset?: NotificationPreset;
	/** Wants a spot in the compact island (e.g. music playing, Claude working). */
	active: boolean;
	/** Higher wins the main compact slot; the runner-up becomes the side bubble. */
	priority: number;
	/** Whether this active task may occupy a persistent secondary island. Defaults to true. */
	sideEligible?: boolean;
	/** Identifies a new activity in the same module without triggering a peek. */
	swipeActivityKey?: string;
	/** Whether opening the main island normally may select this panel. Defaults to true. */
	defaultTab?: boolean;
	/** Small glyph used in the tab bar and as the default activity icon. */
	icon: ReactNode;
	/** Compact pill content. Required when `active`. */
	compact?: {
		left?: ReactNode;
		right?: ReactNode;
		/** A module that needs to fit all of its contents together can own the whole slot. */
		content?: ReactNode;
		/** Optional icon when the activity is shown without its compact text. */
		icon?: ReactNode;
		/** Optional compact scoreboard/content when this module is a secondary task. */
		secondary?: ReactNode;
		/** Width of the custom secondary content before global scaling. */
		secondaryWidth?: number;
		/** Allows a custom secondary capsule in icon-only task layouts. */
		secondaryShape?: "pill";
		/** Optional label used by the task's separated capsule. */
		sideLabel?: string;
		/** Optional 0..100 progress bar drawn along the bottom edge of the compact pill. */
		progress?: number;
		/** Pill width in px (default 300). */
		width?: number;
		/** Pill height before user scaling; omitted follows the active island style. */
		height?: number;
	};
	/**
	 * Persistent bubble on the island's left while it is collapsed, shown even
	 * when the module isn't `active` (e.g. a counter). Clicking it opens the
	 * module's tab.
	 */
	ambient?: ReactNode;
	/** Single-line high-contrast content shown in detached side-island pills. */
	split?: SplitDetail;
	/** Full panel shown on hover / peek. */
	expanded: ReactNode;
	/** Render this self-contained panel without the standard module bars. */
	standalonePanel?: boolean;
	/** Small controls in the tab bar, next to the gear, while this tab is open (e.g. volume). */
	tabBarExtra?: ReactNode;
	/**
	 * Changing this value makes the island briefly auto-expand ("peek") to show
	 * this module, e.g. a new track started. `undefined` never peeks.
	 */
	activityKey?: string;
	/** A timed reminder may temporarily take over the current panel. */
	peekDuration?: number;
	/**
	 * Left out of the tab bar (e.g. an empty shelf). It can still own the
	 * compact island, peek, or be opened by `expand(id)`.
	 */
	hidden?: boolean;
	/** Color of the module's tab ring in the Windows Island style. */
	accent?: string;
	/**
	 * Waiting on the user (e.g. a permission to answer): opening the island
	 * goes to this module's tab instead of the last one used.
	 */
	attention?: boolean;
	/** Keeps the island open until this module's required action is resolved. */
	forceExpanded?: boolean;
}

export interface IslandModule {
	id: string;
	/** Translation key of the tab / settings card title. */
	title: MessageKey;
	/** Static glyph for the settings sidebar. */
	settingsIcon?: ReactNode;
	/** Whether the module starts on before the user toggles it. Defaults to true. */
	enabledByDefault?: boolean;
	/**
	 * React hook returning the module's current view. Called on every render of
	 * the island, in registry order, so it must follow the rules of hooks.
	 */
	useView: () => ModuleView;
	/** Toggles shown under this module in the settings window. */
	settings?: SettingDef[];
	/**
	 * Hook returning the keys of `settings` that don't apply to this machine
	 * (e.g. battery alerts on a desktop); the settings window leaves them out.
	 */
	useHiddenSettings?: () => string[];
	/** Extra custom UI for the settings window (e.g. integration status). */
	SettingsSection?: ComponentType;
	/** Global shortcut that opens it, editable on its settings page. */
	shortcut?: ShortcutId;
}

/** An enabled module together with its current view. */
export interface ModuleEntry {
	module: IslandModule;
	view: ModuleView;
}

/** `hidden`: a fullscreen app is in front. `swallowed`: hidden in the tray's black hole. */
export type IslandMode = "hidden" | "swallowed" | "idle" | "compact" | "peek" | "expanded";
