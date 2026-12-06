import { expect, test } from "bun:test";
import { detectSevereWeather, type WeatherForecast } from "./weatherClient";

function sampleForecast(weather_code: number, wind_speed_10m = 12): WeatherForecast {
	return {
		current: {
			temperature_2m: 19,
			apparent_temperature: 17,
			relative_humidity_2m: 86,
			wind_speed_10m,
			weather_code,
		},
		daily: {
			time: ["2026-12-06"],
			weather_code: [weather_code],
			temperature_2m_max: [21],
			temperature_2m_min: [15],
		},
	};
}

test("detectSevereWeather identifies storm, heavy rain, heavy snow, and high wind", () => {
	expect(detectSevereWeather(sampleForecast(0, 10))).toBeNull();
	expect(detectSevereWeather(sampleForecast(61, 15))).toBeNull();
	expect(detectSevereWeather(sampleForecast(95, 25))).toMatchObject({ kind: "storm", level: "red" });
	expect(detectSevereWeather(sampleForecast(82, 30))).toMatchObject({ kind: "heavyRain", level: "orange" });
	expect(detectSevereWeather(sampleForecast(75, 18))).toMatchObject({ kind: "heavySnow", level: "orange" });
	expect(detectSevereWeather(sampleForecast(2, 55))).toMatchObject({ kind: "highWind", level: "yellow" });
});
