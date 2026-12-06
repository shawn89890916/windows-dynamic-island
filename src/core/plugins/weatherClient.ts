export type WeatherCity = {
	id: number;
	name: string;
	latitude: number;
	longitude: number;
	admin1?: string;
	admin2?: string;
	country?: string;
};

export type WeatherForecast = {
	current: {
		temperature_2m: number;
		apparent_temperature: number;
		relative_humidity_2m: number;
		wind_speed_10m: number;
		weather_code: number;
	};
	daily: {
		time: string[];
		weather_code: number[];
		temperature_2m_max: number[];
		temperature_2m_min: number[];
	};
};

export type WeatherResult = {
	cities: WeatherCity[];
	location?: WeatherCity;
	forecast?: WeatherForecast;
};

export type WeatherConditionKind = "clear" | "cloudy" | "fog" | "snow" | "storm" | "showers" | "rain" | "unknown";

export type SevereWeatherKind = "storm" | "heavyRain" | "heavySnow" | "highWind";

export interface SevereWeatherAlert {
	kind: SevereWeatherKind;
	level: "red" | "orange" | "yellow";
	color: string;
}

export function classifyWeatherCode(code: number): WeatherConditionKind {
	if (code === 0) return "clear";
	if (code >= 1 && code <= 3) return "cloudy";
	if (code === 45 || code === 48) return "fog";
	if ([71, 73, 75, 77, 85, 86].includes(code)) return "snow";
	if ([95, 96, 99].includes(code)) return "storm";
	if ([51, 53, 55, 56, 57, 80, 81, 82].includes(code)) return "showers";
	if ([61, 63, 65, 66, 67].includes(code)) return "rain";
	return "unknown";
}

export function detectSevereWeather(forecast?: WeatherForecast | null): SevereWeatherAlert | null {
	if (!forecast?.current) return null;
	const { weather_code: code, wind_speed_10m: wind } = forecast.current;
	if ([95, 96, 99].includes(code)) {
		return { kind: "storm", level: "red", color: "#FF453A" };
	}
	if ([65, 66, 67, 82].includes(code)) {
		return { kind: "heavyRain", level: "orange", color: "#FF9F0A" };
	}
	if ([75, 77, 86].includes(code)) {
		return { kind: "heavySnow", level: "orange", color: "#FF9F0A" };
	}
	if (Number.isFinite(wind) && wind >= 50) {
		return { kind: "highWind", level: "yellow", color: "#FBBF24" };
	}
	return null;
}

export function formatWeatherCityLabel(city: WeatherCity): string {
	return [...new Set([city.name, city.admin2, city.admin1, city.country].filter(Boolean))].join(", ");
}

const CACHE_TTL_MS = 10 * 60_000;
const weatherCache = new Map<string, { at: number; value: WeatherResult }>();
const inflight = new Map<string, Promise<WeatherResult>>();

export async function fetchWeatherForecast(
	city: string,
	selectedLocationId: number,
	fahrenheit: boolean,
	locale: string,
	signal?: AbortSignal,
	force = false,
): Promise<WeatherResult> {
	const trimmedCity = city.trim();
	const cacheKey = `${trimmedCity.toLowerCase()}:${Number.isFinite(selectedLocationId) ? selectedLocationId : 0}:${fahrenheit ? "F" : "C"}:${locale.split("-")[0]}`;
	const cached = !force ? weatherCache.get(cacheKey) : undefined;
	if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
		return cached.value;
	}
	const pending = !force ? inflight.get(cacheKey) : undefined;
	if (pending) return pending;

	const task = (async () => {
		const geocode = new URLSearchParams({ name: trimmedCity, count: "10", language: locale.split("-")[0] });
		const geo = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${geocode}`, { signal });
		if (!geo.ok) throw Error("unavailable");
		const { results: cities = [] } = (await geo.json()) as { results?: WeatherCity[] };
		if (!cities.length) throw Error("cityNotFound");
		const location =
			cities.find((result) => result.id === selectedLocationId) ?? (cities.length === 1 ? cities[0] : undefined);
		if (!location) return { cities, location, forecast: undefined };
		const params = new URLSearchParams({
			latitude: String(location.latitude),
			longitude: String(location.longitude),
			timezone: "auto",
			temperature_unit: fahrenheit ? "fahrenheit" : "celsius",
			current: "temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m",
			daily: "weather_code,temperature_2m_max,temperature_2m_min",
			forecast_days: "3",
		});
		const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`, { signal });
		if (!response.ok) throw Error("unavailable");
		const forecast = (await response.json()) as WeatherForecast;
		if (!Number.isFinite(forecast.current?.temperature_2m) || !Array.isArray(forecast.daily?.time)) {
			throw Error("unavailable");
		}
		const result: WeatherResult = { cities, location, forecast };
		weatherCache.set(cacheKey, { at: Date.now(), value: result });
		return result;
	})();

	inflight.set(cacheKey, task);
	try {
		return await task;
	} finally {
		inflight.delete(cacheKey);
	}
}

export async function detectLocalCity(signal?: AbortSignal): Promise<string | null> {
	const endpoints: { url: string; pick: (data: Record<string, unknown>) => unknown }[] = [
		{ url: "https://get.geojs.io/v1/ip/geo.json", pick: (d) => d.city },
		{ url: "https://ipwho.is/", pick: (d) => (d.success === false ? null : d.city) },
	];
	for (const endpoint of endpoints) {
		try {
			const res = await fetch(endpoint.url, { signal: signal ?? AbortSignal.timeout(4000) });
			if (!res.ok) continue;
			const data = (await res.json()) as Record<string, unknown>;
			const city = endpoint.pick(data);
			if (typeof city === "string" && city.trim()) {
				return city.trim();
			}
		} catch {
			if (signal?.aborted) return null;
		}
	}
	return null;
}
