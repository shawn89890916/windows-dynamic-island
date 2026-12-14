import { useRef, useState } from "react";
import { Button } from "../../components/ui/button";
import { Card, Row } from "../../components/ui/card";
import { command, isTauri } from "../../core/bridge";
import { useT } from "../../core/i18n";
import { flushSettingsWrites } from "../../core/settings";
import { useSettingsToast } from "./SettingsToast";

const LOCAL_PREFS = [
	"island.ai.agents.selection",
	"island.games.favorites.v1",
	"island.games.options.v1",
	"island.games.keymap.v1",
] as const;

type ImportResult = {
	localPreferences: Record<string, unknown>;
	resetMissing: boolean;
};

function getPreferences() {
	const result: Record<string, unknown> = {};
	for (const key of LOCAL_PREFS) {
		try {
			const value = localStorage.getItem(key);
			if (value !== null) result[key] = key === "island.ai.agents.selection" ? value : JSON.parse(value);
		} catch {
			// Inaccessible or malformed renderer storage is not copied.
		}
	}
	return result;
}

function applyPreferences(result: ImportResult) {
	for (const key of LOCAL_PREFS) {
		if (Object.hasOwn(result.localPreferences, key)) {
			const value = result.localPreferences[key];
			const stored = key === "island.ai.agents.selection" && typeof value === "string" ? value : JSON.stringify(value);
			localStorage.setItem(key, stored);
		} else if (result.resetMissing) localStorage.removeItem(key);
	}
}

export function SettingsBackupCard() {
	const t = useT();
	const toast = useSettingsToast();
	const [busy, setBusy] = useState(false);
	const running = useRef(false);
	if (!isTauri) return null;

	async function transfer(action: "import" | "export") {
		if (running.current || (action === "import" && !window.confirm(t("settings.backup.confirm")))) return;
		running.current = true;
		setBusy(true);
		try {
			await flushSettingsWrites();
			const localPreferences = getPreferences();
			if (action === "import") {
				// Abort before committing native settings if this renderer cannot
				// persist the small list of carried-over local preferences.
				const testKey = "island.settings.backup.storage-probe";
				localStorage.setItem(testKey, "1");
				localStorage.removeItem(testKey);
			}
			if (action === "export") {
				if (await command<boolean>("export_settings_backup", { localPreferences }))
					toast({ message: t("settings.backup.done") });
				return;
			}
			const result = await command<ImportResult | null>("import_settings_backup", { localPreferences });
			if (!result) return;
			let localFailed = false;
			try {
				applyPreferences(result);
			} catch {
				localFailed = true;
			}
			toast({
				error: localFailed,
				message: localFailed ? t("settings.backup.localFailed") : t("settings.backup.restored"),
				action: {
					label: t("settings.backup.restart"),
					run: () => {
						void flushSettingsWrites()
							.then(() => command("restart_after_settings_import"))
							.catch(() => toast({ message: t("settings.backup.restartFailed"), error: true }));
					},
				},
			});
		} catch (error) {
			const message =
				error === "invalidBackup"
					? t("settings.backup.invalid")
					: error === "autostartFailed"
						? t("settings.backup.startupFailed")
						: error === "pluginMismatch"
							? t("settings.backup.pluginMismatch")
							: t(action === "import" ? "settings.backup.importFailed" : "settings.backup.exportFailed");
			toast({ message, error: true });
		} finally {
			running.current = false;
			setBusy(false);
		}
	}

	return (
		<Card heading={t("settings.backup.title")} collapsible>
			<Row label={t("settings.backup.title")} desc={t("settings.backup.description")}>
				<div className="flex flex-wrap justify-end gap-2">
					<Button disabled={busy} onClick={() => void transfer("export")}>
						{t("settings.backup.export")}
					</Button>
					<Button disabled={busy} onClick={() => void transfer("import")}>
						{t("settings.backup.import")}
					</Button>
				</div>
			</Row>
		</Card>
	);
}
