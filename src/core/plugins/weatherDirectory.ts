import { command } from "../bridge";
import type { WeatherCity } from "./weatherClient";

type Index = { countries: string[]; cells: Record<string, string[]> };
type Row = [number, string, number, number, string, string, string];
const base = "https://raw.githubusercontent.com/shawn89890916/windows-dynamic-island/v0.9.50/weather-data/";
const cache = new Map<string, Promise<unknown>>();
function load<T>(key: string): Promise<T> {
	if (!/^(?:index|[A-Z]{2})$/.test(key)) return Promise.reject(Error("directory"));
	const pending = cache.get(key);
	if (pending) return pending as Promise<T>;
	const task = fetch(`${base + key}.json`, { signal: AbortSignal.timeout(10000) })
		.then(async (r) => {
			if (!r.ok) throw Error("directory");
			return r.json();
		})
		.catch((error) => {
			cache.delete(key);
			throw error;
		});
	if (cache.size >= 12) cache.delete([...cache.keys()].find((k) => k !== "index") ?? key);
	cache.set(key, task);
	return task;
}
export const directory = () => load<Index>("index");
export function countryName(code: string, locale: string) {
	return new Intl.DisplayNames([locale], { type: "region" }).of(code) ?? code;
}
export async function citiesFor(code: string, locale: string) {
	const country = countryName(code, locale);
	return (await load<Row[]>(code)).map(([id, name, latitude, longitude, admin1, ascii, zh]) => ({
		id,
		name: locale.startsWith("zh") && zh ? zh : name,
		latitude,
		longitude,
		admin1,
		country,
		country_code: code,
		ascii,
		zh,
	}));
}
export function locationPatch(place: WeatherCity) {
	return { city: place.name, locationId: place.id, weatherPlace: place };
}
const searches = new Map<string, WeatherCity[]>();
export async function searchCities(query: string, locale: string, signal: AbortSignal) {
	const params = new URLSearchParams({ name: query, count: "20", language: locale.split("-")[0] });
	const cached = searches.get(params.toString());
	if (cached) return cached;
	const response = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${params}`, {
		signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
	});
	if (!response.ok) throw Error("search");
	const data = await response.json();
	const results = ((data.results ?? []) as WeatherCity[]).filter(
		(c) =>
			c.country_code &&
			/^[A-Z]{2}$/.test(c.country_code) &&
			Number.isInteger(c.id) &&
			Number.isFinite(c.latitude) &&
			Number.isFinite(c.longitude),
	);
	if (searches.size >= 24) searches.delete(searches.keys().next().value ?? "");
	searches.set(params.toString(), results);
	return results;
}
export async function windowsCity(locale: string) {
	const point = await command<number[]>("weather_position");
	if (!point) throw Error("location");
	const [lat, lon] = point;
	const { cells } = await directory();
	const codes = new Set<string>();
	for (const y of [lat, lat - 0.5, lat + 0.5])
		for (const x of [lon, lon - 1, lon + 1]) {
			for (const code of cells[`${Math.floor(y / 5)},${Math.floor(x / 5)}`] ?? []) codes.add(code);
		}
	const groups = await Promise.all([...codes].map((code) => citiesFor(code, locale)));
	let nearest: WeatherCity | undefined;
	let distance = 0.45;
	for (const city of groups.flat()) {
		const d = Math.hypot(city.latitude - lat, (city.longitude - lon) * Math.cos((lat * Math.PI) / 180));
		if (d < distance) {
			distance = d;
			nearest = city;
		}
	}
	if (!nearest) throw Error("location");
	return nearest;
}
