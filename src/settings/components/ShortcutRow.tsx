import { XIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useEffectEvent, useState } from "react";
import { Card, Row } from "../../components/ui/card";
import { providerAction, useProvider } from "../../core/bridge";
import { cn } from "../../core/cn";
import { useT } from "../../core/i18n";
import { readSetting, setSetting } from "../../core/settings";
import {
	comboOf,
	modifiersOf,
	SHORTCUTS_PROVIDER,
	type ShortcutId,
	type ShortcutsState,
	shortcutSetting,
	showKeys,
} from "../../core/shortcuts";
import { useSettingsToast } from "./SettingsToast";
import { useShortcutCatalog } from "./shortcutCatalog";

/** A global shortcut: click, then press the new combination (Esc cancels). */
export function ShortcutRow(props: ShortcutProps) {
	if (!props.actionNames) return <IndependentRow {...props} />;
	return <Recorder {...props} />;
}
function IndependentRow(props: ShortcutProps) {
	const catalog = useShortcutCatalog(props.values);
	const entry = [...catalog.controls, ...catalog.builtins].find((x) => x.id === props.id);
	return (
		<Recorder
			{...props}
			inactive={entry?.active === false}
			actionLabel={entry?.label}
			actionNames={catalog.actionNames}
			shortcutDefaults={catalog.pluginDefaults}
		/>
	);
}
export function PluginBindings({ pluginId, values }: { pluginId: string; values: Record<string, unknown> }) {
	const t = useT();
	const catalog = useShortcutCatalog(values);
	const section = catalog.pluginSections.find((x) => x.id === pluginId);
	return section ? (
		<Card collapsible defaultOpen={false} heading={t("shortcuts.title")}>
			{section.entries.map((e) => (
				<Recorder
					key={e.id}
					id={e.id}
					values={values}
					actionLabel={e.label}
					icon={e.icon}
					inactive={!e.pluginActive}
					actionNames={catalog.actionNames}
					shortcutDefaults={catalog.pluginDefaults}
				/>
			))}
		</Card>
	) : null;
}
type ShortcutProps = Parameters<typeof Recorder>[0];
function Recorder({
	id,
	values,
	actionLabel,
	actionNames,
	shortcutDefaults,
	icon,
	inactive = false,
}: {
	id: ShortcutId;
	values: Record<string, unknown>;
	actionLabel?: string;
	actionNames?: Record<string, string>;
	shortcutDefaults?: Record<string, string>;
	icon?: ReactNode;
	inactive?: boolean;
}) {
	const t = useT();
	const notify = useSettingsToast();
	const def = shortcutSetting(id, shortcutDefaults?.[id]);
	const status = useProvider<ShortcutsState>(SHORTCUTS_PROVIDER)?.[id];
	const chosen = readSetting(values, def);
	const [recording, setRecording] = useState(false);
	const [held, setHeld] = useState<string[]>([]);

	const conflictFor = (keys: string) =>
		keys &&
		Object.keys(actionNames ?? {}).find((o) => {
			const other = shortcutSetting(o, shortcutDefaults?.[o]);
			return o !== id && (readSetting(values, other) ?? other.fallback).toLowerCase() === keys.toLowerCase();
		});
	const save = (combo: string | null) => {
		const keys = combo ?? def.fallback;
		const other = conflictFor(keys);
		if (other)
			notify({
				message: t("shortcuts.duplicate", { keys: showKeys(keys), action: actionNames?.[other] ?? other }),
				error: true,
			});
		else setSetting(def, combo);
	};
	const commit = useEffectEvent(save);
	useEffect(() => {
		if (!recording) return;
		// The current combination would fire instead of reaching this window.
		providerAction(SHORTCUTS_PROVIDER, "pause");
		const stop = () => setRecording(false);
		const onKey = (e: KeyboardEvent) => {
			e.preventDefault();
			e.stopPropagation();
			if (e.type === "keyup") return setHeld(modifiersOf(e));
			if (e.code === "Escape") return stop();
			const combo = comboOf(e);
			if (!combo) return setHeld(modifiersOf(e));
			commit(combo);
			stop();
		};
		window.addEventListener("keydown", onKey, true);
		window.addEventListener("keyup", onKey, true);
		window.addEventListener("blur", stop);
		return () => {
			window.removeEventListener("keydown", onKey, true);
			window.removeEventListener("keyup", onKey, true);
			window.removeEventListener("blur", stop);
			setHeld([]);
			providerAction(SHORTCUTS_PROVIDER, "resume");
		};
	}, [recording]);

	const keys = chosen ?? (def.fallback || null);
	const label = recording
		? held.length
			? `${showKeys(held.join("+"))}+…`
			: t("shortcuts.press")
		: chosen === ""
			? t("shortcuts.unset")
			: keys
				? showKeys(status?.keys && chosen === null ? status.keys : keys)
				: t("shortcuts.unset");
	const taken = !recording && status?.taken;
	const duplicate = keys && conflictFor(keys);
	const statusMessages = [
		inactive ? t("shortcuts.disabled") : undefined,
		duplicate && keys
			? t("shortcuts.duplicate", { keys: showKeys(keys), action: actionNames?.[duplicate] ?? duplicate })
			: status?.invalid
				? t("shortcuts.invalid")
				: taken
					? t("shortcuts.taken", { keys: showKeys(taken) })
					: undefined,
	].filter(Boolean);

	return (
		<Row
			label={
				<span className="flex min-w-0 items-center gap-2.5">
					{icon && (
						<span className="grid size-5 shrink-0 place-items-center text-text-dim [&>svg]:shrink-0">{icon}</span>
					)}
					<span className="min-w-0 truncate">{actionLabel ?? t(def.label)}</span>
				</span>
			}
			desc={statusMessages.length ? statusMessages.join(" · ") : undefined}
			descTone={taken || duplicate ? "error" : inactive ? "warn" : undefined}
			className="group/shortcut min-h-11 flex-wrap gap-x-2 gap-y-1 py-1.5"
		>
			<div className="flex w-fit max-w-full shrink-0 items-center justify-end gap-1.5">
				<button
					type="button"
					disabled={chosen === null}
					aria-label={t("shortcuts.reset")}
					title={t("shortcuts.reset")}
					className={cn(
						"grid size-7 shrink-0 place-items-center rounded-lg text-text-faint opacity-0 transition hover:bg-white/6 hover:text-text focus-visible:opacity-100 group-hover/shortcut:opacity-100 group-focus-within/shortcut:opacity-100",
						chosen === null && "pointer-events-none",
					)}
					onClick={() => save(null)}
				>
					<RotateDefaultIcon />
				</button>
				<button
					type="button"
					data-shortcut-recorder
					aria-label={actionLabel ?? t(def.label)}
					title={label}
					className={cn(
						"flex min-h-8 min-w-0 flex-wrap items-center justify-end gap-1 rounded-lg px-2 text-[12px] text-text transition-colors hover:bg-[var(--settings-hover)] focus-visible:outline-2 focus-visible:outline-accent",
						!keys && "text-text-faint",
						recording && "text-[#d97757] shadow-[inset_0_0_0_1.5px_#d97757]",
					)}
					onBlur={() => setRecording(false)}
					onClick={() => {
						setRecording((r) => !r);
					}}
				>
					{recording || !keys ? (
						<span className="truncate">{label}</span>
					) : (
						label.split("+").map((key) => (
							<kbd
								key={key}
								className="inline-flex min-w-5 items-center justify-center rounded-[5px] bg-white/7 px-1.5 py-0.5 font-[Segoe_UI,Arial,sans-serif] text-[11px] font-medium text-text"
							>
								{key}
							</kbd>
						))
					)}
				</button>
				<button
					type="button"
					disabled={!keys || recording}
					aria-label={t("shortcuts.disable")}
					title={t("shortcuts.disable")}
					className="grid size-7 shrink-0 place-items-center rounded-lg text-text-faint opacity-0 transition hover:bg-white/6 hover:text-text focus-visible:opacity-100 group-hover/shortcut:opacity-100 group-focus-within/shortcut:opacity-100 disabled:pointer-events-none"
					onClick={() => setSetting(def, "")}
				>
					<XIcon size={13} />
				</button>
			</div>
		</Row>
	);
}

function RotateDefaultIcon() {
	return (
		<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none">
			<path
				d="M3 12a9 9 0 1 0 2.64-6.36L3 8"
				stroke="currentColor"
				strokeLinecap="round"
				strokeLinejoin="round"
				strokeWidth="1.8"
			/>
			<path d="M3 3v5h5" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" />
		</svg>
	);
}
