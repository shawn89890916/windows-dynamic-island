import {
	AlertTriangleIcon,
	CloudFogIcon,
	CloudLightningIcon,
	CloudRainIcon,
	CloudSnowIcon,
	CloudSunIcon,
	RefreshCwIcon,
	SunIcon,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { command } from "../../bridge";
import { translator, useLocale, useT } from "../../i18n";
import { useIsland } from "../../island";
import { pushPluginAlert, setPluginActivity } from "../activity";
import { updatePluginSettings } from "../registry";
import {
	classifyWeatherCode,
	detectSevereWeather,
	fetchWeatherForecast,
	formatWeatherCityLabel,
	type SevereWeatherKind,
	type WeatherCity,
	type WeatherConditionKind,
} from "../weatherClient";
import { locationPatch, windowsCity } from "../weatherDirectory";
import { NeedsConfigCard } from "./NeedsConfigCard";
import { usePanelSummary } from "./usePanelSummary";
import { usePluginRefresh } from "./usePluginRefresh";

const interval = 15 * 60_000;
const pluginId = "com.island.weather";

function weatherIcon(kind: WeatherConditionKind) {
	switch (kind) {
		case "clear":
			return SunIcon;
		case "cloudy":
			return CloudSunIcon;
		case "fog":
			return CloudFogIcon;
		case "snow":
			return CloudSnowIcon;
		case "storm":
			return CloudLightningIcon;
		case "showers":
		case "rain":
			return CloudRainIcon;
		default:
			return CloudSunIcon;
	}
}

const SEVERE_TITLE_KEYS: Record<SevereWeatherKind, Parameters<ReturnType<typeof useT>>[0]> = {
	storm: "marketplace.widgets.pluginExtras.weather.alertStorm",
	heavyRain: "marketplace.widgets.pluginExtras.weather.alertHeavyRain",
	heavySnow: "marketplace.widgets.pluginExtras.weather.alertHeavySnow",
	highWind: "marketplace.widgets.pluginExtras.weather.alertHighWind",
};

const SEVERE_LEVEL_KEYS = {
	red: "marketplace.widgets.pluginExtras.weather.levelRed",
	orange: "marketplace.widgets.pluginExtras.weather.levelOrange",
	yellow: "marketplace.widgets.pluginExtras.weather.levelYellow",
} as const;

export function WeatherBackground({ settings }: { settings: Record<string, unknown> }) {
	const locale = useLocale();
	const t = useMemo(() => translator(locale), [locale]);
	const follow = settings.locationMode === "windows";
	const locatedAt = Number(settings.locatedAt) || 0;
	const city = String(settings.city ?? "").trim();
	const selected = Number(settings.locationId);
	const place = settings.weatherPlace as WeatherCity | undefined;
	const fahrenheit = settings.unit === "fahrenheit";
	const showInCompact = settings.showInCompact === true;
	const severeAlertEnabled = settings.severeAlert !== false && settings.alertRain !== false;

	useEffect(() => {
		if (!city && !follow) {
			setPluginActivity(pluginId, null);
			return;
		}
		let disposed = false;
		const controller = new AbortController();

		let checked = locatedAt;
		const poll = async () => {
			if (follow && Date.now() - checked >= 3600000) {
				checked = Date.now();
				try {
					const nearby = await windowsCity(locale);
					if (disposed) return;
					await updatePluginSettings(pluginId, { ...locationPatch(nearby), locatedAt: checked });
					return;
				} catch {
					/* Keep the last confirmed city when the location service fails. */
				}
			}
			if (!city || disposed) return;
			try {
				const result = await fetchWeatherForecast(city, selected, fahrenheit, locale, controller.signal, false, place);
				if (disposed || !result.forecast) {
					if (!disposed) setPluginActivity(pluginId, null);
					return;
				}
				const forecast = result.forecast;
				const temp = `${Math.round(forecast.current.temperature_2m)}°`;
				const cityName = result.location?.name || city;
				const severe = detectSevereWeather(forecast);

				if (showInCompact && severe) {
					setPluginActivity(pluginId, {
						active: true,
						priority: 72,
						left: `${cityName} · ${t(SEVERE_TITLE_KEYS[severe.kind])}`,
						right: temp,
						shortValue: temp,
						pulse: true,
						accent: severe.color,
						icon: "CloudSun",
					});
				} else {
					setPluginActivity(pluginId, null);
				}

				if (severeAlertEnabled && severe) {
					const unitSymbol = fahrenheit ? "°F" : "°C";
					void pushPluginAlert(
						{
							id: "plugin.weather.severe",
							caption: t("marketplace.widgets.pluginExtras.weather.needsTitle"),
							title: t(SEVERE_TITLE_KEYS[severe.kind]),
							badge: t(SEVERE_LEVEL_KEYS[severe.level]),
							metric: `${Math.round(forecast.current.temperature_2m)}°`,
							tag: `${cityName} · ${t("marketplace.widgets.pluginExtras.weather.needsTitle")}`,
							subtitle: `${t("marketplace.widgets.weather.feelsLike")} ${Math.round(forecast.current.apparent_temperature)}${unitSymbol} · ${t("marketplace.widgets.weather.humidity")} ${forecast.current.relative_humidity_2m}% · ${Math.round(forecast.current.wind_speed_10m)} km/h`,
							icon: "warning",
							color: severe.color,
							expand: true,
							priority: 75,
							durationSecs: 8,
						},
						{ dedupeKey: `weather:${cityName.toLowerCase()}:${severe.kind}`, cooldownMs: 60 * 60_000 },
					);
				}
			} catch {
				// Keep the last compact reading untouched on transient background fetch failures.
			}
		};

		void poll();
		const timer = window.setInterval(() => void poll(), interval);
		return () => {
			disposed = true;
			controller.abort();
			window.clearInterval(timer);
		};
	}, [city, selected, place, fahrenheit, locale, showInCompact, severeAlertEnabled, t, follow, locatedAt]);

	useEffect(() => () => setPluginActivity(pluginId, null), []);
	return null;
}

export function WeatherWidget({ settings }: { settings: Record<string, unknown> }) {
	const t = useT();
	const { keepOpen } = useIsland();
	const [saveFailed, setSaveFailed] = useState(false);
	const locale = useLocale();
	const city = String(settings.city ?? "").trim();
	const selected = Number(settings.locationId);
	const place = settings.weatherPlace as WeatherCity | undefined;
	const fahrenheit = settings.unit === "fahrenheit";
	const getForecast = useCallback(
		async (signal: AbortSignal) => fetchWeatherForecast(city, selected, fahrenheit, locale, signal, false, place),
		[city, selected, place, fahrenheit, locale],
	);
	const { data, updated, loading, error, refresh } = usePluginRefresh(
		`weather:${city}:${selected}:${fahrenheit}:${locale}`,
		interval,
		getForecast,
		Boolean(city),
		true,
	);
	usePanelSummary("com.island.weather", !data);
	useEffect(() => () => keepOpen(false, "weather-city"), [keepOpen]);

	if (!city)
		return (
			<NeedsConfigCard
				pluginId={pluginId}
				title={t("marketplace.widgets.pluginExtras.weather.needsTitle")}
				description={t("marketplace.widgets.pluginExtras.weather.needsDescription")}
				icon={<CloudSunIcon size={18} />}
				currentSettings={settings}
			/>
		);

	const forecast = data?.forecast;
	const condition = classifyWeatherCode(forecast?.current.weather_code ?? -1);
	const Icon = weatherIcon(condition);
	const severe = detectSevereWeather(forecast);
	const stale = Boolean(forecast && (error || (updated && Date.now() - updated > 2 * interval)));
	const temperature = fahrenheit ? "°F" : "°C";

	return (
		<section className="flex min-h-0 flex-col gap-1.5 px-1 text-xs" data-no-drag>
			<header className="flex flex-wrap items-center gap-2">
				{data && data.cities.length > 1 ? (
					<select
						className="min-w-0 max-w-full rounded-lg bg-[#25252b] p-1"
						aria-label={t("pluginQuality.weatherCity")}
						value={data.location?.id ?? ""}
						onFocus={() => {
							keepOpen(true, "weather-city");
							void command("focus_island");
						}}
						onBlur={() => keepOpen(false, "weather-city")}
						onKeyDown={(event) => {
							if (event.key !== "Escape") return;
							event.stopPropagation();
							event.currentTarget.blur();
						}}
						onChange={(event) => {
							setSaveFailed(false);
							const found = data.cities.find((c) => c.id === Number(event.target.value));
							if (!found) return;
							void updatePluginSettings(pluginId, { ...locationPatch(found), locationMode: "manual" }).catch(() =>
								setSaveFailed(true),
							);
						}}
					>
						<option value="" disabled>
							{t("pluginQuality.weatherCity")}
						</option>
						{data.cities.map((entry) => (
							<option value={entry.id} key={entry.id}>
								{formatWeatherCityLabel(entry)}
							</option>
						))}
					</select>
				) : (
					<strong className="min-w-0 wrap-anywhere text-[13px] font-semibold">
						{data?.location ? formatWeatherCityLabel(data.location) : city}
					</strong>
				)}
				{severe && (
					<span
						className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold"
						style={{ backgroundColor: `${severe.color}24`, color: severe.color }}
					>
						<AlertTriangleIcon size={11} />
						{t(SEVERE_TITLE_KEYS[severe.kind])} · {t(SEVERE_LEVEL_KEYS[severe.level])}
					</span>
				)}
				<button
					type="button"
					className="ml-auto rounded-lg bg-white/8 p-1.5 hover:bg-white/14 transition-colors cursor-pointer"
					onClick={refresh}
					disabled={loading}
					aria-label={t("marketplace.ui.refresh")}
				>
					<RefreshCwIcon size={13} className={loading ? "animate-spin" : ""} />
				</button>
			</header>
			{saveFailed && (
				<p role="alert" className="text-rose-300">
					{t("pluginQuality.settingsFailed")}
				</p>
			)}
			{error && (
				<p role="status" className="text-amber-200">
					{t(
						error === "cityNotFound"
							? "marketplace.widgets.pluginExtras.weather.cityNotFound"
							: "marketplace.widgets.pluginExtras.weather.unavailable",
						{ city },
					)}
				</p>
			)}
			{loading && !forecast && (
				<p className="text-text-dim">{t("marketplace.widgets.pluginExtras.weather.loading", { city })}</p>
			)}
			{forecast && (
				<>
					<div
						className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-white/10 px-2.5 py-1.5"
						style={{
							background: severe
								? `linear-gradient(135deg, ${severe.color}22, rgba(255,255,255,0.03))`
								: "linear-gradient(135deg, rgba(56,189,248,0.14), rgba(255,255,255,0.03))",
						}}
					>
						<div className="flex items-center gap-3">
							<Icon size={28} style={{ color: severe?.color ?? "#7DD3FC" }} />
							<strong className="text-2xl font-bold tracking-tight tabular-nums">
								{Math.round(forecast.current.temperature_2m)}
								{temperature}
							</strong>
							<span className="rounded-md bg-white/8 px-2 py-0.5 text-[11px] font-medium">
								{t(
									condition === "fog" || condition === "unknown"
										? `pluginQuality.${condition}`
										: `marketplace.widgets.pluginExtras.weather.${condition}`,
								)}
							</span>
						</div>
						<div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-text-dim">
							<span>
								{t("marketplace.widgets.weather.feelsLike")} {Math.round(forecast.current.apparent_temperature)}
								{temperature}
							</span>
							<span>
								{t("marketplace.widgets.weather.humidity")} {forecast.current.relative_humidity_2m}%
							</span>
							<span>
								{t("marketplace.widgets.weather.wind")} {Math.round(forecast.current.wind_speed_10m)} km/h
							</span>
						</div>
					</div>
					<div className="grid grid-cols-3 gap-2">
						{forecast.daily.time.map((day, index) => {
							const DayIcon = weatherIcon(classifyWeatherCode(forecast.daily.weather_code[index]));
							return (
								<span
									key={day}
									className="flex items-center justify-between gap-1.5 rounded-lg border border-white/6 bg-white/5 px-2.5 py-1.5"
								>
									<span className="text-text-dim">
										{t(
											index === 0
												? "marketplace.widgets.weather.today"
												: index === 1
													? "marketplace.widgets.weather.tomorrow"
													: "marketplace.widgets.weather.dayAfter",
										)}
									</span>
									<span className="flex items-center gap-1.5 font-mono tabular-nums">
										<DayIcon size={13} className="text-sky-300" />
										{Math.round(forecast.daily.temperature_2m_max[index])}°/
										{Math.round(forecast.daily.temperature_2m_min[index])}°
									</span>
								</span>
							);
						})}
					</div>
					{updated && (
						<p className="flex flex-wrap justify-between gap-x-3 text-[10.5px] text-text-dim">
							<span>
								{t(stale ? "pluginQuality.weatherStale" : "pluginQuality.weatherUpdated", {
									time: new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }).format(updated),
								})}
							</span>
							<span>Open-Meteo</span>
						</p>
					)}
				</>
			)}
		</section>
	);
}
