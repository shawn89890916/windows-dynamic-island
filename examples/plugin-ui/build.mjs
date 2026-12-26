import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

// Change both the ID and owner before publishing your own version.
const manifest = {
	id: "com.example.island-counter",
	name: "Counter / 计数器",
	version: "1.0.0",
	sdkVersion: 1,
	description: "Count with one action. 单击计数。",
	author: { name: "Example", url: "https://github.com/example" },
	category: "tools",
	icon: "Hash",
	// Legacy host fallback. v0.9.84 measures the content.
	expandedSize: { width: 320, height: 108 },
};

// The host supplies React, theme CSS variables (--text, --text-dim, --hairline,
// --accent), system fonts with tabular-nums, and sdk.UI primitives.
// This panel intentionally has no Background, native calls, persistence, or network.
function register(id, version) {
	const sdk = globalThis.__ISLAND_PLUGIN_SDK__;
	const { createElement: h, useState } = sdk.React;

	function Panel() {
		const [count, setCount] = useState(0);
		const zh = sdk.I18n.useLocale().startsWith("zh");
		const resetLabel = zh ? "清零" : "Reset";
		const addLabel = zh ? "加一" : "Add one";
		return h(
			"section",
			{ className: "example-island-counter", "data-no-drag": true, "aria-label": zh ? "计数器" : "Counter" },
			h(
				"header",
				{ className: "example-island-counter-head" },
				h("span", { className: "example-island-counter-label" }, zh ? "当前次数" : "Count"),
				h(
					sdk.UI.Buttons.TextButton,
					{
						className: "example-island-counter-reset",
						disabled: count === 0,
						onClick: () => setCount(0),
					},
					resetLabel,
				),
			),
			h(
				"div",
				{ className: "example-island-counter-body" },
				h("output", null, count),
				// Primary and panel buttons stay borderless; Button's default "soft" variant adds a hairline for Settings.
				h(
					sdk.UI.Buttons.Button,
					{
						variant: "primary",
						className: "example-island-counter-add",
						onClick: () => setCount((value) => value + 1),
					},
					addLabel,
				),
			),
		);
	}

	sdk.registerPlugin(id, version, { Panel });
}

const code = `(${register.toString()})(${JSON.stringify(manifest.id)},${JSON.stringify(manifest.version)});`;
// Community packages must scope custom classes and avoid bare global selectors.
const css = `
.example-island-counter {
	display: flex;
	flex-direction: column;
	gap: 6px;
	min-width: 0;
	color: var(--text);
}
.example-island-counter-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	min-width: 0;
}
.example-island-counter-label {
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	font-size: 12px;
	color: var(--text-dim);
}
.example-island-counter-reset:disabled {
	opacity: 0.35;
	cursor: default;
	pointer-events: none;
}
.example-island-counter-body {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px 12px;
	min-width: 0;
}
.example-island-counter-body > output {
	flex: 1 1 auto;
	min-width: 0;
	overflow-wrap: anywhere;
	font: 700 30px/1.1 system-ui, sans-serif;
	font-variant-numeric: tabular-nums;
}
.example-island-counter button:focus-visible {
	outline: 2px solid var(--text);
	outline-offset: -2px;
}
`;
const output = process.argv[2] ?? "plugins/dist";
const content = JSON.stringify({ formatVersion: 1, manifest, code, css });
await mkdir(output, { recursive: true });
const file = join(output, `${manifest.id}.island-plugin.json`);
await writeFile(file, content);
console.log(`${file}\nSHA-256 ${createHash("sha256").update(content).digest("hex")}`);
