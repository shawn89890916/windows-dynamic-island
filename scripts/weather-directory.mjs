// Build the on-demand directory from the two GeoNames downloads documented in weather-data.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const lines = (path) =>
	readFileSync(path, "utf8")
		.trimEnd()
		.split(/\r?\n/)
		.map((line) => line.split("\t"));
const names = new Map(lines(process.argv[3]).map(([key, name]) => [key, name]));
const countries = new Map(),
	cells = {};
for (const [id, name, ascii, aliases, lat, lon, , , country, , region] of lines(process.argv[2])) {
	if (!/^[A-Z]{2}$/.test(country)) continue;
	const list = countries.get(country) ?? [];
	const zh = aliases.split(",").find((a) => /^[\p{Script=Han}]{2,12}$/u.test(a));
	list.push([+id, name, +lat, +lon, names.get(`${country}.${region}`) ?? "", ascii, zh ?? ""]);
	countries.set(country, list);
	const key = `${Math.floor(+lat / 5)},${Math.floor(+lon / 5)}`;
	cells[key] ??= [];
	const codes = cells[key];
	if (!codes.includes(country)) codes.push(country);
}
mkdirSync("weather-data", { recursive: true });
for (const [code, list] of countries) writeFileSync(`weather-data/${code}.json`, JSON.stringify(list));
writeFileSync("weather-data/index.json", JSON.stringify({ countries: [...countries.keys()].sort(), cells }));
console.log(countries.size);
