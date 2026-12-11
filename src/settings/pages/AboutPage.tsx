import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";
import { AppLogo, GitHubIcon } from "../../components/icons";
import { Button } from "../../components/ui/button";
import { Card, Row } from "../../components/ui/card";
import { command, isTauri } from "../../core/bridge";
import { useT } from "../../core/i18n";
import { readSetting, updateSettings, type Values } from "../../core/settings";
import { useSettingsToast } from "../components/SettingsToast";
import { ToggleRow } from "../components/Toggle";

const REPO_URL = "https://github.com/shawn89890916/windows-dynamic-island";

type UpdateStatus = { state: "idle" | "checking" } | { state: "ready" | "installing"; version: string };

/** Show verified downloads from either the background check or the manual check. */
function UpdateRow() {
	const t = useT();
	const [status, setStatus] = useState<UpdateStatus>({ state: "idle" });
	const notify = useSettingsToast();

	useEffect(() => {
		if (!isTauri) return;
		let disposed = false;
		const showReady = (version: string | null) => {
			if (disposed || !version) return;
			setStatus((current) => (current.state === "installing" ? current : { state: "ready", version }));
		};
		const subscription = listen<string>("update://ready", ({ payload }) => showReady(payload));
		// Subscribe first so a download finishing while About opens cannot be missed.
		void subscription
			.then(() => command<string | null>("ready_update"))
			.then(showReady)
			.catch(() => {});
		return () => {
			disposed = true;
			void subscription.then((unlisten) => unlisten()).catch(() => {});
		};
	}, []);

	const install = async (version: string) => {
		setStatus({ state: "installing", version });
		try {
			await command("install_update");
		} catch {
			setStatus({ state: "ready", version });
			notify({ message: t("settings.about.updates.installError"), error: true });
		}
	};

	const check = async () => {
		setStatus({ state: "checking" });
		try {
			const version = await command<string | null>("check_update");
			setStatus((current) =>
				current.state === "checking" ? (version ? { state: "ready", version } : { state: "idle" }) : current,
			);
			notify({
				message: version ? t("settings.about.updates.ready", { version }) : t("settings.about.updates.latest"),
			});
		} catch (e) {
			const reason = e === "dev" || e === "portable" || e === "store" ? e : "error";
			setStatus((current) => (current.state === "checking" ? { state: "idle" } : current));
			notify({ message: t(`settings.about.updates.${reason}`), error: reason === "error" });
		}
	};

	return (
		<Row label={t("settings.about.updates.label")}>
			{"version" in status ? (
				<Button variant="primary" onClick={() => void install(status.version)} disabled={status.state === "installing"}>
					{t("settings.about.updates.install")} · v{status.version}
				</Button>
			) : (
				<Button onClick={check} disabled={status.state === "checking"}>
					{t(status.state === "checking" ? "settings.about.updates.checking" : "settings.about.updates.check")}
				</Button>
			)}
		</Row>
	);
}

export function AboutPage({ values }: { values: Values }) {
	const t = useT();
	const openRepo = () => (isTauri ? command("open_repo") : window.open(REPO_URL, "_blank"));

	return (
		<>
			<div className="flex flex-col items-center gap-2.5 pt-4.5 pb-2.5 [&_svg]:drop-shadow-[0_8px_24px_rgba(143,148,255,0.18)]">
				<AppLogo size={72} />
				<div className="mt-1 text-[22px] font-bold tracking-[-0.015em]">Island for Windows</div>
				<span className="rounded-full bg-white/6 px-2.5 py-0.75 text-[12px] font-semibold text-text-dim tabular-nums">
					{t("settings.about.version", { version: __APP_VERSION__ })}
				</span>
			</div>
			<Card collapsible={false}>
				<Row label={t("settings.about.source")}>
					<Button onClick={openRepo}>
						<GitHubIcon size={14} />
						GitHub
					</Button>
				</Row>
				<UpdateRow />
				<ToggleRow def={updateSettings.automatic} value={readSetting(values, updateSettings.automatic)} />
				<Row label={t("settings.about.license")}>GNU GPL v3.0</Row>
			</Card>
		</>
	);
}
