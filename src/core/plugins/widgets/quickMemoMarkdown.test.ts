import { expect, test } from "bun:test";
import { formatMemosAsMarkdown, parseMemoMarkdownTokens } from "./quickMemoMarkdown";

test("parseMemoMarkdownTokens parses bold, italic, code, tags, and safe links", () => {
	const tokens = parseMemoMarkdownTokens(
		"Check **deploy** with *zero* downtime, run `bun test` #release [Docs](https://island.navopath.com)",
	);
	expect(tokens).toContainEqual({ kind: "bold", value: "deploy" });
	expect(tokens).toContainEqual({ kind: "italic", value: "zero" });
	expect(tokens).toContainEqual({ kind: "code", value: "bun test" });
	expect(tokens).toContainEqual({ kind: "tag", value: "#release" });
	expect(tokens).toContainEqual({ kind: "link", label: "Docs", url: "https://island.navopath.com" });
});

test("parseMemoMarkdownTokens strips unsafe URL schemes from markdown links", () => {
	const tokens = parseMemoMarkdownTokens("[Run](javascript:alert(1)) and [Local](file:///C:/calc.exe)");
	expect(tokens.some((t) => t.kind === "link")).toBe(false);
	expect(tokens).toContainEqual({ kind: "text", value: "Run" });
	expect(tokens).toContainEqual({ kind: "text", value: "Local" });
});

test("formatMemosAsMarkdown builds standard GitHub checklist items", () => {
	const md = formatMemosAsMarkdown([
		{ id: "1", text: "Fix **WeChat** alerts", done: true },
		{ id: "2", text: "Test VPN #network", done: false },
	]);
	expect(md).toBe("- [x] Fix **WeChat** alerts\n- [ ] Test VPN #network");
});
