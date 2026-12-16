import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";
import { Row } from "../../components/ui/card";
import { command, isTauri } from "../../core/bridge";
import { useT } from "../../core/i18n";
import { useSettingsToast } from "./SettingsToast";

type LocalState =
	| "local-not-found"
	| "local-unavailable"
	| "local-found"
	| "local-multiple"
	| "local-linked"
	| "cancelled";
type LocalAction = "local-link" | "local-choose" | "local-unlink";

const buttonClass =
	"rounded-lg bg-accent/15 px-2.5 py-1.5 text-xs font-medium text-accent hover:bg-accent/25 disabled:opacity-50";

type Result = "missing" | "present" | "installed" | "updated" | "update" | "cancelled" | "invalid";

export function CoopanionSetup({ allowStart }: { allowStart: boolean }) {
	const t = useT();
	const notify = useSettingsToast();
	const [status, setStatus] = useState<Result | null>(null);
	const [activity, setActivity] = useState<"install" | "reuse" | "update" | null>(null);
	const [progress, setProgress] = useState(0);
	const [local, setLocal] = useState<LocalState | null>(null);
	const [localBusy, setLocalBusy] = useState(false);
	const [opening, setOpening] = useState(false);

	async function openNativeSettings() {
		setOpening(true);
		try {
			await command("coopanion_control", { action: "start", data: {} });
			const deadline = performance.now() + 8_000;
			for (;;) {
				try {
					await command("coopanion_control", { action: "settings", data: {} });
					return;
				} catch (error) {
					if (performance.now() >= deadline || !/pet-ui-starting|Bridge busy/.test(String(error))) throw error;
					await new Promise((resolve) => setTimeout(resolve, 180));
				}
			}
		} catch (error) {
			notify({
				message: t(
					String(error).includes("standalone-running")
						? "pluginSettings.petStandaloneOpen"
						: "pluginSettings.companionNativeSettingsFailed",
				),
				error: true,
			});
		} finally {
			setOpening(false);
		}
	}

	useEffect(() => {
		if (!isTauri) return;
		let active = true;
		void command<Result>("coopanion_provision", { action: "status" })
			.then((status) => {
				if (active) setStatus(status);
			})
			.catch(() => {});
		void command<LocalState>("coopanion_provision", { action: "local-status" })
			.then((result) => {
				if (active) setLocal(result);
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

	async function provision(action: "install" | "reuse" | "update") {
		setActivity(action);
		setProgress(0);
		try {
			const result = await command<Result>("coopanion_provision", { action });
			if (result === "installed" || result === "present" || result === "updated") {
				setStatus("present");
				// The backend starts only with the user’s separate launch permission.
				void command("coopanion_control", { action: "start", data: {} }).catch(() => {});
				notify({
					message: t(result === "updated" ? "pluginSettings.companionUpdated" : "pluginSettings.companionInstalled"),
				});
			}
		} catch (error) {
			const message = String(error);
			notify({
				message: t(
					message.includes("disk-space")
						? "pluginSettings.companionUpdateDisk"
						: message.includes("unsupported-local")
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

	async function localSkin(action: LocalAction) {
		setLocalBusy(true);
		try {
			const next = await command<LocalState>("coopanion_provision", { action });
			if (next !== "cancelled") setLocal(next);
			if (next === "local-linked") notify({ message: t("pluginSettings.companionLocalLinkedNotice") });
		} catch (error) {
			if (String(error).includes("choose-local")) setLocal("local-multiple");
			notify({ message: t("pluginSettings.companionLocalNotVerified"), error: true });
		} finally {
			setLocalBusy(false);
		}
	}

	const localEligible = local !== null && local !== "local-unavailable";
	const localLinked = local === "local-linked";
	const localAction = localLinked ? "local-unlink" : local === "local-found" ? "local-link" : "local-choose";
	const localButton = localLinked
		? "pluginSettings.companionLocalUnlink"
		: local === "local-found"
			? "pluginSettings.companionLocalAttach"
			: "pluginSettings.companionLocalChoose";
	const localLabel = localLinked ? "pluginSettings.companionLocalLinked" : "pluginSettings.companionLocalTitle";
	const localRow = localEligible && (
		<Row label={t(localLabel)}>
			<button type="button" disabled={localBusy} className={buttonClass} onClick={() => void localSkin(localAction)}>
				{localBusy ? t("pluginSettings.companionChecking") : t(localButton)}
			</button>
		</Row>
	);
	if (status === "invalid")
		return (
			<>
				{localRow}
				<Row label={t("pluginSettings.companionFiles")}>
					<span role="status">{t("pluginSettings.companionKeepExisting")}</span>
				</Row>
			</>
		);
	if (status === "update")
		return (
			<>
				<Row label={t("pluginSettings.companionFiles")}>
					<button
						type="button"
						className={buttonClass}
						disabled={activity !== null}
						onClick={() => void provision("update")}
					>
						{t(activity === "update" ? "pluginSettings.companionUpdating" : "pluginSettings.companionUpdate")}
					</button>
				</Row>
				{localRow}
			</>
		);
	if (status === "present")
		return (
			<>
				{allowStart && (
					<Row label={t("pluginSettings.companionNativeSettings")}>
						<button type="button" className={buttonClass} disabled={opening} onClick={() => void openNativeSettings()}>
							{t(opening ? "pluginSettings.companionChecking" : "pluginSettings.companionOpenNativeSettings")}
						</button>
					</Row>
				)}
				{localRow}
			</>
		);
	if (status !== "missing") return localRow;
	return (
		<>
			{localRow}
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
		</>
	);
}
