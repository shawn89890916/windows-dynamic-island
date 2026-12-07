import { CheckIcon, ExternalLinkIcon, SlidersIcon, SparklesIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { command } from "../../../core/bridge";
import { useT } from "../../../core/i18n";
import { useIsland } from "../../../core/island";
import { updatePluginSettings } from "../registry";
import type { PluginSettingField } from "../types";

export function NeedsConfigCard({
	pluginId,
	title,
	description,
	icon,
	accentColor = "#6366F1",
	settingsDefs,
	currentSettings,
	externalUrl,
	externalLabel,
	onConfigured,
	onAutoDetect,
	autoDetectLabel,
}: {
	pluginId: string;
	title: string;
	description: string;
	icon: ReactNode;
	accentColor?: string;
	settingsDefs?: PluginSettingField[];
	currentSettings?: Record<string, unknown>;
	externalUrl?: string;
	externalLabel?: string;
	onConfigured?: (settings: Record<string, unknown>) => void;
	onAutoDetect?: () => Promise<Record<string, unknown> | null>;
	autoDetectLabel?: string;
}) {
	const t = useT();
	const island = useIsland();
	useEffect(() => () => island.keepOpen(false, "needs-config"), [island]);
	const [formValues, setFormValues] = useState<Record<string, unknown>>(() => ({
		...Object.fromEntries(
			(settingsDefs ?? [])
				.filter((field) => field.type !== "password")
				.map((field) => [field.key, currentSettings?.[field.key] ?? field.default]),
		),
	}));
	const [saving, setSaving] = useState(false);
	const [detecting, setDetecting] = useState(false);
	const [detectMiss, setDetectMiss] = useState(false);
	const [failed, setFailed] = useState(false);
	const [savedSuccess, setSavedSuccess] = useState(false);

	const handleAutoDetect = async () => {
		if (!onAutoDetect || detecting || saving) return;
		setDetecting(true);
		setDetectMiss(false);
		setFailed(false);
		try {
			const detected = await onAutoDetect();
			if (!detected) {
				setDetectMiss(true);
				return;
			}
			const updated = { ...formValues, ...detected, configured: true };
			setFormValues(updated);
			await updatePluginSettings(pluginId, updated);
			setSavedSuccess(true);
			onConfigured?.(updated);
			setTimeout(() => setSavedSuccess(false), 2000);
		} catch {
			setFailed(true);
		} finally {
			setDetecting(false);
		}
	};

	const handleSave = async (e: React.FormEvent) => {
		e.preventDefault();
		const updated = { ...formValues, configured: true };
		if (saving) return;
		setSaving(true);
		setFailed(false);
		try {
			await updatePluginSettings(pluginId, updated);
		} catch {
			setFailed(true);
			return;
		} finally {
			setSaving(false);
		}
		setSavedSuccess(true);
		onConfigured?.(updated);
		setTimeout(() => setSavedSuccess(false), 2000);
	};

	return (
		<div className="flex flex-col justify-center px-4 py-3 select-none" onClick={(e) => e.stopPropagation()}>
			{failed && (
				<p role="alert" className="text-xs text-rose-300">
					{t("pluginQuality.settingsFailed")}
				</p>
			)}
			<div className="flex items-center justify-between gap-3 border-b border-white/8 pb-2.5">
				<div className="flex min-w-0 items-center gap-3">
					<div
						className="flex size-10 shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.05] shadow-inner"
						style={{ color: accentColor }}
					>
						{icon}
					</div>
					<div className="min-w-0">
						<div className="flex items-center gap-2">
							<span className="truncate text-[13px] font-semibold text-text">{title}</span>
							<span className="shrink-0 rounded-full bg-amber-500/18 px-2 py-0.5 text-[10px] font-medium text-amber-300">
								{t("marketplace.ui.notConfigured")}
							</span>
						</div>
						<p className="truncate text-[11.5px] text-text-faint">{description}</p>
					</div>
				</div>

				<div className="flex shrink-0 items-center gap-1.5">
					<button
						type="button"
						onClick={() => {
							try {
								localStorage.setItem("settings_navigate", `/plugins/${pluginId}`);
							} catch {}
							command("open_settings");
						}}
						className="flex cursor-pointer items-center gap-1 rounded-full bg-white/[0.06] px-3 py-1 text-[11px] font-medium text-text-dim transition-colors hover:bg-white/12 hover:text-text"
					>
						<SlidersIcon size={11} />
						<span>{t("marketplace.ui.configureGuide")}</span>
					</button>
					{externalUrl && (
						<button
							type="button"
							onClick={() => command("open_external", { url: externalUrl })}
							className="flex cursor-pointer items-center gap-1 rounded-full bg-white/[0.06] px-3 py-1 text-[11px] font-medium text-text-dim transition-colors hover:bg-white/12 hover:text-text"
						>
							<span>{externalLabel || t("marketplace.ui.officialDocs")}</span>
							<ExternalLinkIcon size={11} />
						</button>
					)}
				</div>
			</div>

			{settingsDefs && settingsDefs.length > 0 ? (
				<form onSubmit={handleSave} className="mt-2.5 flex flex-col gap-2" data-no-drag>
					<div className="grid grid-cols-2 gap-2 max-h-[85px] overflow-y-auto pr-1">
						{settingsDefs.map((def) => (
							<div key={def.key} className="flex flex-col gap-1">
								<span className="text-[11px] font-medium text-text-dim truncate" title={def.label}>
									{def.label}
								</span>
								{def.type === "select" ? (
									<select
										value={String(formValues[def.key] ?? def.default ?? "")}
										onChange={(e) => setFormValues((prev) => ({ ...prev, [def.key]: e.target.value }))}
										onFocus={() => {
											void command("focus_island");
											island.keepOpen(true, "needs-config");
										}}
										onBlur={() => island.keepOpen(false, "needs-config")}
										onKeyDown={(e) => {
											if (e.key !== "Escape") return;
											e.stopPropagation();
											e.currentTarget.blur();
										}}
										className="h-7 rounded-xl border border-white/10 bg-white/[0.06] px-2.5 text-[11.5px] text-text focus:border-white/30 focus:outline-none"
									>
										{def.options?.map((opt: { label: string; value: string | number | boolean }) => (
											<option key={String(opt.value)} value={String(opt.value)} className="bg-[#18181f]">
												{opt.label}
											</option>
										))}
									</select>
								) : def.type === "boolean" ? (
									<label className="flex h-7 items-center gap-2 cursor-pointer text-[11.5px] text-text">
										<input
											type="checkbox"
											checked={Boolean(formValues[def.key] ?? def.default ?? false)}
											onChange={(e) => setFormValues((prev) => ({ ...prev, [def.key]: e.target.checked }))}
											className="rounded border-white/20 bg-white/10 accent-indigo-500"
										/>
										<span>{t("marketplace.ui.enable")}</span>
									</label>
								) : (
									<input
										type={def.type === "password" ? "password" : "text"}
										value={String(formValues[def.key] ?? def.default ?? "")}
										onChange={(e) => setFormValues((prev) => ({ ...prev, [def.key]: e.target.value }))}
										onMouseDown={() => void command("focus_island")}
										onFocus={() => {
											void command("focus_island");
											island.keepOpen(true, "needs-config");
										}}
										onBlur={() => island.keepOpen(false, "needs-config")}
										onKeyDown={(e) => {
											if (e.key !== "Escape") return;
											e.stopPropagation();
											e.currentTarget.blur();
										}}
										placeholder={
											def.type === "password" && currentSettings?.[def.key]
												? "••••••••"
												: t("marketplace.ui.inputPlaceholder", { label: def.label })
										}
										className="h-7 rounded-xl border border-white/10 bg-white/[0.06] px-2.5 text-[11.5px] text-text placeholder:text-text-faint focus:border-white/30 focus:outline-none"
									/>
								)}
							</div>
						))}
					</div>

					<div className="mt-1 flex items-center justify-end gap-2">
						{detectMiss && (
							<span className="mr-auto text-[11px] text-amber-300">{t("setupUx.detectNothingShort")}</span>
						)}
						{onAutoDetect && (
							<button
								type="button"
								disabled={detecting || saving}
								onClick={() => void handleAutoDetect()}
								className="flex h-7 cursor-pointer items-center gap-1.5 rounded-full border border-white/15 bg-white/8 px-3 text-[11.5px] font-medium text-text transition-colors hover:bg-white/14 disabled:opacity-50"
							>
								<SparklesIcon size={12} className={detecting ? "animate-spin" : undefined} />
								<span>{autoDetectLabel || t("setupUx.autoDetectShort")}</span>
							</button>
						)}
						<button
							type="submit"
							disabled={saving || detecting}
							className="flex h-7 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-[11.5px] font-semibold text-white shadow-sm transition-transform active:scale-95 disabled:opacity-50"
							style={{ background: savedSuccess ? "#10B981" : accentColor }}
						>
							{savedSuccess ? (
								<>
									<CheckIcon size={12} />
									<span>{t("marketplace.ui.savedConnected")}</span>
								</>
							) : (
								<>
									<SlidersIcon size={12} />
									<span>{t("marketplace.ui.saveConnect")}</span>
								</>
							)}
						</button>
					</div>
				</form>
			) : (
				<div className="mt-3 flex items-center justify-center">
					<span className="text-xs text-text-faint">{t("marketplace.ui.configHint")}</span>
				</div>
			)}
		</div>
	);
}
