import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";
import { Row } from "../../components/ui/card";
import { command, isTauri } from "../../core/bridge";
import { useT } from "../../core/i18n";
import { useSettingsToast } from "./SettingsToast";

type Result = "missing" | "present" | "installed" | "cancelled" | "invalid";

export function CoopanionSetup() {
	const t = useT();
	const notify = useSettingsToast();
	const [status, setStatus] = useState<Result | null>(null);
	const [activity, setActivity] = useState<"install" | "reuse" | null>(null);
	const [progress, setProgress] = useState(0);

	useEffect(() => {
		if (!isTauri) return;
		let active = true;
		void command<Result>("coopanion_provision", { action: "status" })
			.then((status) => {
				if (active) setStatus(status);
			})
			.catch(() => {});
		const off = listen<number>("coopanion://install-progress", ({ payload }) => {
			if (active && Number.isInteger(payload) && payload >= 0 && payload <= 100) setProgress(payload);
		});
		return () => {
			active = false;
			void off.then((fn) => fn()).catch(() => {});
		};
	}, []);

	async function provision(action: "install" | "reuse") {
		setActivity(action);
		setProgress(0);
		try {
			const result = await command<Result>("coopanion_provision", { action });
			if (result === "installed" || result === "present") {
				setStatus("present");
				notify({ message: t("pluginSettings.companionInstalled") });
			}
		} catch (error) {
			const message = String(error);
			notify({
				message: t(
					message.includes("unsupported-local")
						? "pluginSettings.companionUnsupportedLocal"
						: message.includes("existing-invalid")
							? "pluginSettings.companionKeepExisting"
							: message.includes("network")
								? "pluginSettings.companionNetwork"
								: "pluginSettings.companionInstallFailed",
				),
				error: true,
			});
		} finally {
			setActivity(null);
		}
	}

	if (status === "invalid")
		return (
			<Row label={t("pluginSettings.companionFiles")}>
				<span role="status">{t("pluginSettings.companionKeepExisting")}</span>
			</Row>
		);
	if (status !== "missing") return null;
	const buttonClass =
		"rounded-lg bg-accent/15 px-2.5 py-1.5 text-xs font-medium text-accent hover:bg-accent/25 disabled:opacity-50";
	return (
		<Row label={t("pluginSettings.companionFiles")}>
			<div className="flex flex-wrap items-center justify-end gap-2">
				<button
					type="button"
					className={buttonClass}
					disabled={activity !== null}
					onClick={() => void provision("install")}
				>
					{activity === "install"
						? `${t("pluginSettings.companionInstalling")} ${progress}%`
						: t("pluginSettings.companionInstall")}
				</button>
				<button
					type="button"
					className={buttonClass}
					disabled={activity !== null}
					onClick={() => void provision("reuse")}
				>
					{activity === "reuse" ? t("pluginSettings.companionChecking") : t("pluginSettings.companionReuse")}
				</button>
			</div>
		</Row>
	);
}
