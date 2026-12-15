import { expect, test } from "bun:test";
import {
	isReadOnlyNavoPathEndpoint,
	LEGACY_NAVOPATH_ENDPOINT,
	NAVOPATH_ENDPOINT,
	resolveNavoPathConnection,
} from "./navopathConnection";

test("a new user has no built-in credentials", () => {
	expect(resolveNavoPathConnection()).toEqual({ endpoint: NAVOPATH_ENDPOINT, token: "", source: "legacy" });
});
test("calendar and plugin resolve the same saved personal connection", () => {
	expect(
		resolveNavoPathConnection(
			{ token: " personal ", mcpEndpoint: " https://personal.example/mcp " },
			{
				"calendar.navopath.token": "old",
				"calendar.navopath.endpoint": "https://old.example/mcp",
			},
		),
	).toEqual({ endpoint: "https://personal.example/mcp", token: "personal", source: "plugin" });
});
test("explicit disconnect cannot resurrect old calendar credentials", () => {
	expect(resolveNavoPathConnection({ token: "" }, { "calendar.navopath.token": "old" }).token).toBe("");
});
test("legacy calendar credentials continue to work before migration", () => {
	expect(
		resolveNavoPathConnection(
			{},
			{ "calendar.navopath.token": "old", "calendar.navopath.endpoint": "https://old.example/mcp" },
		),
	).toEqual({ endpoint: "https://old.example/mcp", token: "old", source: "legacy" });
});

test("unspecified endpoint with an existing token stays on the original server", () => {
	expect(resolveNavoPathConnection({ token: "existing" }).endpoint).toBe(LEGACY_NAVOPATH_ENDPOINT);
	expect(resolveNavoPathConnection({}, { "calendar.navopath.token": "existing" }).endpoint).toBe(
		LEGACY_NAVOPATH_ENDPOINT,
	);
	expect(resolveNavoPathConnection({ token: "new", mcpEndpoint: NAVOPATH_ENDPOINT }).endpoint).toBe(NAVOPATH_ENDPOINT);
});

test("only the two new gateway origins are read-only", () => {
	expect(isReadOnlyNavoPathEndpoint(NAVOPATH_ENDPOINT)).toBe(true);
	expect(isReadOnlyNavoPathEndpoint("https://navopath-connect.shawn89890916.workers.dev/mcp/")).toBe(true);
	expect(isReadOnlyNavoPathEndpoint(LEGACY_NAVOPATH_ENDPOINT)).toBe(false);
	expect(isReadOnlyNavoPathEndpoint("https://connect.navopath.com.example/mcp")).toBe(false);
});
