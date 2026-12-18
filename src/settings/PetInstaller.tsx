import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useState } from "react";
import { useLocale, useSyncLocale } from "../core/i18n";
import { preparePetEdition, renderPluginIcon } from "../core/plugins/registry";

// One job per installer window, even when React replays effects.
let job: { attempt: number; run: Promise<void> } | undefined;
export function PetInstaller() {
	useSyncLocale();
	const zh = useLocale().startsWith("zh");
	const [progress, setProgress] = useState(0);
	const [error, setError] = useState("");
	const [attempt, setAttempt] = useState(0);
	useEffect(() => {
		let live = true;

		const off = listen<number>(
			"coopanion://install-progress",
			({ payload }) => {
				if (live) setProgress(payload);
			},
		);
		if (job?.attempt !== attempt) job = { attempt, run: preparePetEdition() };
		void job.run.then(
			() => {
				if (live) void getCurrentWindow().close();
			},
			(e) => {
				if (live) setError(String(e) || "failed");
			},
		);
		return () => {
			live = false;
			void off.then((f) => f()).catch(() => {});
		};
	}, [attempt]);
	const message = error.includes("pet-files-in-use")
		? zh
			? "桌宠文件正在使用，未更改现有文件。请稍后重试。"
			: "The desktop pet files are in use. Your existing files were kept. Try again shortly."
		: error.includes("restricted")
			? zh
				? "受限模式已开启，请在插件设置中解除限制"
				: "Community plugins are disabled in restricted mode"
			: error.includes("standalone-running")
				? zh
					? "请先退出独立运行的 Coopanion"
					: "Quit standalone Coopanion first"
				: error.includes("disk-space")
					? zh
						? "磁盘空间不足，请清理后重试"
						: "Free up some disk space and retry"
					: error.includes("existing-invalid")
						? zh
							? "已保留原有文件，请在插件设置中检查桌宠"
							: "Existing files were kept. Check your desktop pet settings"
						: zh
							? "暂时无法安装，请检查网络后重试"
							: "Could not finish setup. Check your connection and retry";
	return (
		<main
			data-pet-setup
			data-tauri-drag-region
			className="flex h-screen flex-col items-center justify-center gap-4 bg-[#101118] text-white"
		>
			{renderPluginIcon("StarryWolf", 50)}
			<h1 className="font-semibold">{zh ? "星星小狼" : "Starry Wolf"}</h1>
			{error ? (
				<>
					<p role="alert" className="text-sm text-white/75">
						{message}
					</p>
					<div className="flex gap-4 text-sm">
						<button
							type="button"
							onClick={() => void getCurrentWindow().close()}
						>
							{zh ? "关闭" : "Close"}
						</button>
						<button
							type="button"
							onClick={() => {
								job = undefined;
								setError("");
								setProgress(0);
								setAttempt((x) => x + 1);
							}}
						>
							{zh ? "重试" : "Retry"}
						</button>
					</div>
				</>
			) : (
				<>
					<progress className="w-64" max="100" value={progress || undefined} />
					<span role="status" className="text-sm text-white/70">
						{zh ? "正在安装并启动桌宠" : "Installing and starting your pet"}{" "}
						{progress ? `${progress}%` : ""}
					</span>
				</>
			)}
		</main>
	);
}
