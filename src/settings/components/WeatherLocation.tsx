import { useEffect, useEffectEvent, useMemo, useState } from "react";
import { Card } from "../../components/ui/card";
import { Input, Segmented, Select } from "../../components/ui/form";
import { translator, useLocale } from "../../core/i18n";
import { formatWeatherCityLabel, type WeatherCity } from "../../core/plugins/weatherClient";
import { citiesFor, directory, locationPatch, searchCities, windowsCity } from "../../core/plugins/weatherDirectory";

export function WeatherLocation({
	values,
	save,
}: {
	values: Record<string, unknown>;
	save: (patch: Record<string, unknown>) => Promise<void>;
}) {
	const locale = useLocale();
	const t = useMemo(() => translator(locale), [locale]);
	const place = values.weatherPlace as WeatherCity | undefined;
	const auto = values.locationMode === "windows";
	const persist = useEffectEvent(save);
	const [query, setQuery] = useState("");
	const [code, setCode] = useState(place?.country_code ?? "");
	const [region, setRegion] = useState(place?.admin1 ?? "");
	const [countries, setCountries] = useState<string[]>([]);
	const [rows, setRows] = useState<Awaited<ReturnType<typeof citiesFor>>>([]);
	const [matches, setMatches] = useState<WeatherCity[]>([]);
	const [issue, setIssue] = useState("");
	const [busy, setBusy] = useState(false);
	const [retry, setRetry] = useState(0);
	const [searching, setSearching] = useState(false);
	const [searchError, setSearchError] = useState(false);
	const [loading, setLoading] = useState(false);
	useEffect(() => {
		setCode(place?.country_code ?? "");
		setRegion(place?.admin1 ?? "");
	}, [place?.country_code, place?.admin1]);
	useEffect(() => {
		let current = true;
		setIssue("");
		void retry;
		if (auto) {
			setBusy(true);
			void windowsCity(locale)
				.then((city) => {
					if (current) return persist({ ...locationPatch(city), locatedAt: Date.now() });
				})
				.catch((error) => {
					if (current)
						setIssue(t(String(error).includes("denied") ? "weatherLocation.denied" : "weatherLocation.failed"));
				})
				.finally(() => {
					if (current) setBusy(false);
				});
		} else {
			setBusy(false);
			void directory()
				.then((index) => {
					if (current) setCountries(index.countries);
				})
				.catch(() => {
					if (current) setIssue(t("weatherLocation.directory"));
				});
		}
		return () => {
			current = false;
		};
	}, [auto, locale, retry, t]);
	useEffect(() => {
		let current = true;
		setRows([]);
		setLoading(false);
		void retry;
		if (!code || auto) return;
		setLoading(true);
		void citiesFor(code, locale)
			.then((list) => {
				if (current) setRows(list);
			})
			.catch(() => {
				if (current) setIssue(t("weatherLocation.directory"));
			})
			.finally(() => {
				if (current) setLoading(false);
			});
		return () => {
			current = false;
		};
	}, [code, locale, auto, retry, t]);
	useEffect(() => {
		setMatches([]);
		setSearchError(false);
		const q = query.trim();
		setSearching(!auto && q.length >= 2);
		if (auto || q.length < 2) return;
		const controller = new AbortController();
		const timer = setTimeout(() => {
			const normalized = q.toLowerCase().replaceAll(" ", "");
			const local = rows
				.filter((c) =>
					[c.name, c.ascii, c.zh].some(
						(name) => typeof name === "string" && name.toLowerCase().replaceAll(" ", "").includes(normalized),
					),
				)
				.slice(0, 20);
			void searchCities(q, locale, controller.signal)
				.then((results) => {
					if (!controller.signal.aborted)
						setMatches([...results, ...local.filter((c) => !results.some((remote) => remote.id === c.id))]);
				})
				.catch(() => {
					if (!controller.signal.aborted) {
						setMatches(local);
						setSearchError(!local.length);
					}
				})
				.finally(() => {
					if (!controller.signal.aborted) setSearching(false);
				});
		}, 320);
		return () => {
			clearTimeout(timer);
			controller.abort();
		};
	}, [query, locale, auto, rows]);
	const names = useMemo(() => {
		const labels = new Intl.DisplayNames([locale], { type: "region" });
		return [...new Set([...countries, ...(code ? [code] : [])])]
			.map((c) => [c, labels.of(c) ?? c])
			.sort((a, b) => a[1].localeCompare(b[1], locale));
	}, [countries, code, locale]);
	const list = useMemo(() => {
		const source = rows.find((c) => c.id === place?.id);
		const items: WeatherCity[] = rows
			.filter((c) => c.id !== place?.id)
			.map((c) => (source?.admin1 && c.admin1 === source.admin1 && place?.admin1 ? { ...c, admin1: place.admin1 } : c));
		if (place && place.country_code === code) items.push(place);
		return items.sort((a, b) => a.name.localeCompare(b.name, locale));
	}, [rows, place, code, locale]);
	const regions = [...new Set(list.map((c) => c.admin1 ?? ""))].sort();
	const hasRegions = regions.some(Boolean) && regions.length > 1;
	const choices = list.filter((c) => !hasRegions || (c.admin1 ?? "") === region);
	function select(city: WeatherCity) {
		setQuery("");
		setCode(city.country_code ?? "");
		setRegion(city.admin1 ?? "");
		void save({ ...locationPatch(city), locationMode: "manual" });
	}
	return (
		<Card className="flex flex-col gap-3 p-4">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<h2 className="text-sm font-semibold">{t("weatherLocation.title")}</h2>
				<Segmented
					value={auto ? "windows" : "manual"}
					options={[
						{ value: "windows", label: t("weatherLocation.windows") },
						{ value: "manual", label: t("weatherLocation.manual") },
					]}
					onChange={(mode) => {
						if (mode !== values.locationMode)
							void save({ locationMode: mode, locatedAt: mode === "windows" ? Date.now() : 0 });
					}}
				/>
			</div>
			{!auto && (
				<>
					<Input
						type="search"
						value={query}
						placeholder={t("weatherLocation.search")}
						aria-label={t("weatherLocation.search")}
						onChange={(e) => setQuery(e.target.value)}
					/>
					{query.trim().length >= 2 && (
						<div className="max-h-40 overflow-y-auto text-xs" aria-live="polite">
							{searching
								? t("setupUx.detecting")
								: searchError
									? t("weatherLocation.searchError")
									: matches.length
										? matches.map((c) => (
												<button
													type="button"
													key={c.id}
													className="block w-full rounded-lg px-3 py-2 text-left hover:bg-accent/10"
													onClick={() => select(c)}
												>
													{formatWeatherCityLabel(c)}
												</button>
											))
										: t("marketplace.widgets.pluginExtras.weather.cityNotFound", { city: query })}
						</div>
					)}
					<div className="grid grid-cols-[repeat(auto-fit,minmax(min(125px,100%),1fr))] gap-2">
						<Select
							className="w-full"
							aria-label={t("weatherLocation.country")}
							value={code}
							onChange={(e) => {
								setCode(e.target.value);
								setRegion("");
								setQuery("");
								setIssue("");
							}}
						>
							<option disabled value="">
								{t("weatherLocation.country")}
							</option>
							{names.map(([key, name]) => (
								<option key={key} value={key}>
									{name}
								</option>
							))}
						</Select>
						{hasRegions && (
							<Select
								className="w-full"
								aria-label={t("weatherLocation.region")}
								value={region}
								onChange={(e) => {
									setRegion(e.target.value);
									setQuery("");
								}}
							>
								{!regions.includes("") && (
									<option disabled value="">
										{t("weatherLocation.region")}
									</option>
								)}
								{regions.map((r) => (
									<option key={r} value={r}>
										{r || t("weatherLocation.other")}
									</option>
								))}
							</Select>
						)}
						<Select
							className="w-full"
							aria-label={t("weatherLocation.city")}
							value={choices.some((c) => c.id === place?.id) ? place?.id : ""}
							disabled={loading || !choices.length}
							onChange={(e) => {
								const c = choices.find((c) => c.id === Number(e.target.value));
								if (c) select(c);
							}}
						>
							<option disabled value="">
								{loading ? t("setupUx.detecting") : t("weatherLocation.city")}
							</option>
							{choices.map((c, i) => (
								<option key={c.id} value={c.id}>
									{c.name}
									{choices[i - 1]?.name === c.name || choices[i + 1]?.name === c.name ? ` · ${c.admin2 ?? c.id}` : ""}
								</option>
							))}
						</Select>
					</div>
				</>
			)}
			<div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-dim" role="status">
				<span>
					{busy ? t("setupUx.detecting") : auto && !issue ? t("weatherLocation.nearby") : t("weatherLocation.current")}{" "}
					{place ? formatWeatherCityLabel(place) : String(values.city ?? "")}
				</span>
				{(auto || issue) && (
					<button type="button" disabled={busy} className="text-accent" onClick={() => setRetry((n) => n + 1)}>
						{t("marketplace.widgets.pluginExtras.weather.retry")}
					</button>
				)}
			</div>
			{issue && (
				<p role="alert" className="text-xs text-text-dim">
					{issue}
				</p>
			)}
		</Card>
	);
}
