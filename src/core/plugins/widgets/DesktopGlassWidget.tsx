import { SparklesIcon } from "lucide-react";
import { motion } from "motion/react";
import { useEffect } from "react";
import { SectionLabel } from "../../../components/ui/text";
import { useT } from "../../i18n";
import { appearanceSettings, readSetting, setSetting, useSettings } from "../../settings";

const modes = ["none", "subtle", "moderate", "ambient"] as const;

export function DesktopGlassWidget() {
	const t = useT();
	const settings = useSettings();
	const selected = readSetting(settings, appearanceSettings.blurEffect);

	return (
		<div className="@container flex items-center justify-between gap-3 px-4 py-2 text-text select-none @max-[470px]:flex-wrap">
			<div className="flex min-w-0 flex-1 items-center gap-3">
				<div className="flex size-10 shrink-0 items-center justify-center rounded-2xl border border-violet-400/25 bg-violet-500/12 text-violet-300">
					<SparklesIcon className="size-4.5" />
				</div>
				<div className="min-w-0">
					<SectionLabel>{t("marketplace.widgets.desktopGlass.title")}</SectionLabel>
					<p className="mt-0.5 truncate text-[12px] text-text-dim">{t("marketplace.widgets.desktopGlass.desc")}</p>
				</div>
			</div>
			<div className="flex shrink-0 items-center gap-1 rounded-full bg-white/[0.05] p-1 ring-1 ring-white/8">
				{modes.map((mode) => {
					const active = selected === mode;
					return (
						<button
							key={mode}
							type="button"
							aria-pressed={active}
							onClick={() => setSetting(appearanceSettings.blurEffect, mode)}
							className={`relative cursor-pointer rounded-full px-3 py-1 text-[11.5px] font-medium transition-colors ${
								active ? "text-white" : "text-text-dim hover:text-text"
							}`}
						>
							{active && (
								<motion.span
									layoutId="desktop-glass-mode"
									transition={{ type: "spring", stiffness: 460, damping: 34 }}
									className="absolute inset-0 rounded-full bg-violet-500/25 ring-1 ring-violet-400/45"
								/>
							)}
							<span className="relative z-10">{t(`appearance.blur.${mode}`)}</span>
						</button>
					);
				})}
			</div>
		</div>
	);
}

export function DesktopGlassBackground() {
	useEffect(() => () => setSetting(appearanceSettings.blurEffect, "none"), []);
	return null;
}
