import { useEffect, useState } from "react";
import { Row } from "../../../components/ui/card";
import { Toggle } from "../../../settings/components/Toggle";
import { type MessageKey, useT } from "../../i18n";
import type { IslandOverlayLayout } from "../types";
import { daysUntilNewYear, type FestiveTheme, isFestiveTheme, resolveFestiveTheme } from "./festive/calendar";

const THEME_KEYS: Record<FestiveTheme, MessageKey> = {
	christmas: "marketplace.widgets.festiveIsland.themeChristmas",
	spring: "marketplace.widgets.festiveIsland.themeSpring",
	"new-year": "marketplace.widgets.festiveIsland.themeNewYear",
	"mid-autumn": "marketplace.widgets.festiveIsland.themeMidAutumn",
	halloween: "marketplace.widgets.festiveIsland.themeHalloween",
};

const THEMES = Object.keys(THEME_KEYS) as FestiveTheme[];

/** Re-render once at local midnight; no periodic polling or hidden animation loop. */
function useLocalDate() {
	const [now, setNow] = useState(() => new Date());
	useEffect(() => {
		const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
		const timer = window.setTimeout(() => setNow(new Date()), Math.max(1_000, nextMidnight.getTime() - Date.now()));
		return () => window.clearTimeout(timer);
	}, [now]);
	return now;
}

function IslandDecoration({
	theme,
	layout,
	animated,
}: {
	theme: FestiveTheme;
	layout: IslandOverlayLayout;
	animated: boolean;
}) {
	const main = layout.main;
	const size = Math.max(8, Math.min(22, Math.round(Math.min(main.height, 48) * 0.46)));
	const notch = layout.style === "dynamic";
	// The floating island uses its upper-right shoulder. A top-attached notch uses
	// the lower-right shoulder so the mark is never clipped by the display edge.
	const x = notch ? main.x + main.width - size * 0.76 : main.x + main.width - size * 0.58;
	const y = notch ? main.y + main.height - size * 0.82 : main.y - size * 0.16;
	const transform = notch ? "rotate(12 12 12)" : undefined;
	return (
		<svg
			aria-hidden="true"
			focusable="false"
			className={`pointer-events-none absolute inset-0 overflow-visible ${animated ? `festive-subtle festive-${theme}` : ""}`}
			viewBox={`0 0 ${Math.max(1, layout.groupWidth)} ${Math.max(1, layout.groupHeight)}`}
			preserveAspectRatio="none"
		>
			<g transform={`translate(${x} ${y}) scale(${size / 24})`}>
				<g transform={transform}>
					<g className="festive-mark">
						{theme === "christmas" && <ChristmasHat />}
						{theme === "spring" && <Lantern />}
						{theme === "new-year" && <Firework />}
						{theme === "mid-autumn" && <MoonCloud />}
						{theme === "halloween" && <Pumpkin />}
					</g>
				</g>
			</g>
		</svg>
	);
}

function ChristmasHat() {
	return (
		<g strokeLinecap="round" strokeLinejoin="round">
			<path
				d="M3.5 16.5C5.2 9 11.1 4.4 19.2 5.2c-1.4 3.2-2.2 6.6-2.3 10.3Z"
				fill="#c8494e"
				stroke="#8d3037"
				strokeWidth="1.1"
			/>
			<path
				d="M3 16.1c4.6-1.3 9.4-.9 14.1 0l-.3 3.1c-4.7-1-9.3-.9-13.6.5Z"
				fill="#f8f5ed"
				stroke="#d8d4cb"
				strokeWidth="1"
			/>
			<circle cx="19.1" cy="5.1" r="2.2" fill="#fff" stroke="#e1ddd6" strokeWidth=".8" />
		</g>
	);
}

function Lantern() {
	return (
		<g stroke="#f0bc69" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round">
			<path d="M12 2.5v3m0 13v3" />
			<path d="M7 7.1c2.9-1.7 7.1-1.7 10 0l1.2 5c.5 2.3-2.1 5-6.2 5s-6.7-2.7-6.2-5Z" fill="#cf3437" />
			<path d="M8 7.4h8m-10 5.4h12m-9 4.1v-9m6 9v-9" fill="none" opacity=".9" />
		</g>
	);
}

function Firework() {
	return (
		<g fill="none" stroke="#e8bf66" strokeWidth="1.6" strokeLinecap="round">
			<path d="M12 12V3m0 18v-9M12 12H3m18 0h-9M12 12l-6.4-6.4m12.8 12.8L12 12m0 0 6.4-6.4M5.6 18.4 12 12" />
			<circle cx="12" cy="12" r="2.2" fill="#f0d484" stroke="#d9a74c" strokeWidth="1" />
			<circle cx="19.5" cy="4.5" r="1.1" fill="#fff1b5" stroke="none" />
		</g>
	);
}

function MoonCloud() {
	return (
		<g strokeLinecap="round" strokeLinejoin="round">
			<path
				d="M17.6 4.2a8.4 8.4 0 1 0 2.2 14.9 7.1 7.1 0 0 1-2.2-14.9Z"
				fill="#f4d98d"
				stroke="#d9bb70"
				strokeWidth=".9"
			/>
			<path
				d="M4.1 18.4c1.5-2.2 4.2-2.2 5.7-.4 1.3-1.1 3.9-.6 4.7 1.5H4.1Z"
				fill="#d7e4ef"
				stroke="#b8cbd9"
				strokeWidth=".8"
			/>
		</g>
	);
}

function Pumpkin() {
	return (
		<g strokeLinecap="round" strokeLinejoin="round">
			<path d="M12 5.5c1.1-2 2.4-2.6 4-2.2-.7 1.4-1.7 2.1-3.3 2.3" fill="none" stroke="#648a48" strokeWidth="1.5" />
			<path
				d="M12 6c-5.2-3.1-9.3 1.1-8.7 7.4.5 4.4 3.6 7 8.7 6.6 5.1.4 8.2-2.2 8.7-6.6C21.3 7.1 17.2 2.9 12 6Z"
				fill="#ef8835"
				stroke="#c76527"
				strokeWidth="1.1"
			/>
			<path
				d="M12 6v13m-4.7-12c-1.7 2.4-1.7 7.8 0 10.4m9.4-10.4c1.7 2.4 1.7 7.8 0 10.4"
				fill="none"
				stroke="#d9752d"
				strokeWidth=".8"
			/>
			<path d="m8.3 11 1.8 1.5-1.8 1.3m7.4-2.8-1.8 1.5 1.8 1.3" fill="none" stroke="#60372e" strokeWidth="1.15" />
			<path d="M9.5 16.1q2.5-2.4 5 0" fill="none" stroke="#60372e" strokeWidth="1.15" />
		</g>
	);
}

export function FestiveIslandAppearance({
	settings,
	layout,
}: {
	settings: Record<string, unknown>;
	layout: IslandOverlayLayout;
}) {
	const today = useLocalDate();
	const theme = resolveFestiveTheme(settings, today);
	if (!theme || !isFestiveTheme(theme)) return null;
	// Preserve the previously requested behavior: decorations stay off while the
	// top-attached Notch is in its compact/idle form.
	if (layout.style === "dynamic" && layout.mode !== "expanded" && layout.mode !== "peek") return null;
	return <IslandDecoration theme={theme} layout={layout} animated={settings.animation === true} />;
}

function activationMode(settings: Record<string, unknown>) {
	if (settings.activationMode === "manual" || settings.activationMode === "custom-date") {
		return settings.activationMode;
	}
	if (settings.activationMode === "auto" && settings.themeMode !== "manual") return "auto";
	if (settings.themeMode === "manual") {
		return settings.customStartDate || settings.customEndDate ? "custom-date" : "manual";
	}
	return "auto";
}

export function FestiveIslandConfigure({
	settings,
	onChange,
}: {
	settings: Record<string, unknown>;
	onChange: (key: string, value: unknown) => void;
}) {
	const t = useT();
	const today = useLocalDate();
	const mode = activationMode(settings);
	const theme = isFestiveTheme(settings.manualTheme) ? settings.manualTheme : "christmas";
	const label = (key: MessageKey) => t(key);
	const selectClass =
		"h-9 min-w-0 rounded-xl bg-white/6 px-3 text-[13px] text-text shadow-[inset_0_0_0_1px_var(--hairline)] outline-none focus-visible:ring-1 focus-visible:ring-accent";
	const setMode = (next: string) => {
		onChange("activationMode", next);
		// Keep the legacy key readable by older builds and existing stored settings.
		onChange("themeMode", next === "manual" ? "manual" : "auto");
	};
	return (
		<div className="flex flex-col gap-1 text-text">
			<Row label={label("marketplace.widgets.festiveIsland.theme")}>
				<select className={selectClass} value={theme} onChange={(event) => onChange("manualTheme", event.target.value)}>
					{THEMES.map((value) => (
						<option key={value} value={value}>
							{label(THEME_KEYS[value])}
						</option>
					))}
				</select>
			</Row>
			<Row label={label("marketplace.widgets.festiveIsland.activationMode")}>
				<select className={selectClass} value={mode} onChange={(event) => setMode(event.target.value)}>
					<option value="auto">{label("marketplace.widgets.festiveIsland.auto")}</option>
					<option value="manual">{label("marketplace.widgets.festiveIsland.manual")}</option>
					<option value="custom-date">{label("marketplace.widgets.festiveIsland.customDate")}</option>
				</select>
			</Row>
			{mode === "custom-date" && (
				<div className="grid grid-cols-2 gap-3 py-2">
					<label className="flex min-w-0 flex-col gap-1.5 text-xs text-text-dim">
						<span>{label("marketplace.widgets.festiveIsland.start")}</span>
						<input
							className={selectClass}
							type="date"
							value={String(settings.customStartDate ?? "")}
							onChange={(event) => onChange("customStartDate", event.target.value)}
						/>
					</label>
					<label className="flex min-w-0 flex-col gap-1.5 text-xs text-text-dim">
						<span>{label("marketplace.widgets.festiveIsland.end")}</span>
						<input
							className={selectClass}
							type="date"
							value={String(settings.customEndDate ?? "")}
							onChange={(event) => onChange("customEndDate", event.target.value)}
						/>
					</label>
				</div>
			)}
			<Row
				label={label("marketplace.widgets.festiveIsland.animation")}
				desc={label("marketplace.widgets.festiveIsland.animationDesc")}
			>
				<Toggle checked={settings.animation === true} onChange={(value) => onChange("animation", value)} />
			</Row>
			{mode === "auto" && !resolveFestiveTheme(settings, today) && (
				<p className="px-1 pb-2 text-[11px] text-text-faint">
					{label("marketplace.widgets.festiveIsland.noTheme")}
					{today.getMonth() === 11 && (
						<span> · {t("marketplace.widgets.festiveIsland.countdown", { days: daysUntilNewYear(today) })}</span>
					)}
				</p>
			)}
		</div>
	);
}

export function FestiveIslandWidget({ settings }: { settings: Record<string, unknown> }) {
	const t = useT();
	const now = useLocalDate();
	const theme = resolveFestiveTheme(settings, now);
	const layout: IslandOverlayLayout = {
		mode: "expanded",
		style: "windows",
		attachedNotch: false,
		macCompact: false,
		separated: false,
		groupWidth: 280,
		groupHeight: 62,
		main: { x: 20, y: 8, width: 180, height: 46, shape: "pill", role: "main" },
		side: [],
	};
	return (
		<div className="flex flex-col items-center justify-center gap-2 py-2 text-center">
			<div className="relative h-[62px] w-[280px] max-w-full">
				<div className="absolute left-5 top-2 h-[46px] w-[180px] rounded-full bg-black" />
				{theme && <IslandDecoration theme={theme} layout={layout} animated={settings.animation === true} />}
			</div>
			<p className="text-sm font-semibold">{t("marketplace.plugins.festiveIsland.name")}</p>
			<p className="text-xs text-text-dim">
				{theme ? t(THEME_KEYS[theme]) : t("marketplace.widgets.festiveIsland.noTheme")}
			</p>
		</div>
	);
}
