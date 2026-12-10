import { XIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { IconButton } from "../../components/ui/button";
import { Row } from "../../components/ui/card";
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
	shortcutStateIds,
	showKeys,
} from "../../core/shortcuts";
import { useSettingsToast } from "./SettingsToast";

/** A global shortcut: click, then press the new combination (Esc cancels). */
export function ShortcutRow({
	id,
	values,
	actionLabel,
	actionNames,
	shortcutDefaults,
}: {
	id: ShortcutId;
	values: Record<string, unknown>;
	actionLabel?: string;
	actionNames?: Record<string, string>;
	shortcutDefaults?: Record<string, string>;
}) {
	const t = useT();
	const notify = useSettingsToast();
	const def = shortcutSetting(id, shortcutDefaults?.[id]);
	const status = useProvider<ShortcutsState>(SHORTCUTS_PROVIDER)?.[id];
	const chosen = readSetting(values, def);
	const [recording, setRecording] = useState(false);
	const [held, setHeld] = useState<string[]>([]);

	useEffect(() => {
		if (!recording) return;
		// The current combination would fire instead of reaching this window.
		providerAction(SHORTCUTS_PROVIDER, "pause");
		const stop = () => setRecording(false);
		const onKey = (e: KeyboardEvent) => {
			e.preventDefault();
			e.stopPropagation();
			if (e.type === "keyup") return setHeld(modifiersOf(e));
			if (e.code === "Escape" && !modifiersOf(e).length) return stop();
			const combo = comboOf(e);
			if (!combo) return setHeld(modifiersOf(e));
			const other = shortcutStateIds(values, Object.keys(shortcutDefaults ?? {})).find(
				(o) =>
					o !== id &&
					(readSetting(values, shortcutSetting(o, shortcutDefaults?.[o])) ??
						shortcutSetting(o, shortcutDefaults?.[o]).fallback) === combo,
			);
			if (other) {
				notify({
					message: t("shortcuts.duplicate", {
						keys: showKeys(combo),
						action: actionNames?.[other] ?? t(shortcutSetting(other).label),
					}),
					error: true,
				});
			} else {
				setSetting(def, combo);
			}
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
	}, [recording, id, def, values, t, actionNames, notify, shortcutDefaults]);

	const keys = chosen ?? (def.fallback || null);
	const label = recording
		? held.length
			? `${showKeys(held.join("+"))}+…`
			: t("shortcuts.press")
		: keys
			? showKeys(status?.keys && chosen === null ? status.keys : keys)
			: t("shortcuts.off");
	const taken = !recording && status?.taken;

	return (
		<Row
			label={actionLabel ?? t("shortcuts.label")}
			desc={taken ? t("shortcuts.taken", { keys: showKeys(taken) }) : undefined}
			descTone={taken ? "error" : undefined}
		>
			<div className="grid w-60 max-w-[68%] shrink-0 grid-cols-[auto_minmax(0,1fr)_1.75rem] items-center gap-2">
				<button
					type="button"
					disabled={chosen === null}
					className={cn("text-[12px] font-semibold text-text-faint hover:text-text", chosen === null && "invisible")}
					onClick={() => setSetting(def, null)}
				>
					{t("shortcuts.reset")}
				</button>
				<button
					type="button"
					data-shortcut-recorder
					title={label}
					className={cn(
						"h-8 w-full min-w-0 truncate rounded-[10px] bg-white/8 px-2 font-[Cascadia_Code,Consolas,monospace] text-[12px] text-text shadow-[inset_0_0_0_1px_var(--hairline)]",
						!keys && "text-text-faint",
						recording && "text-[#d97757] shadow-[inset_0_0_0_1.5px_#d97757]",
					)}
					onClick={() => {
						setRecording((r) => !r);
					}}
				>
					{label}
				</button>
				<span className="grid size-7 place-items-center">
					{keys && !recording && (
						<IconButton size="sm" tone="danger" title={t("shortcuts.disable")} onClick={() => setSetting(def, "")}>
							<XIcon size={10} />
						</IconButton>
					)}
				</span>
			</div>
		</Row>
	);
}
