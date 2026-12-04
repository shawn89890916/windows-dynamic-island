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
	expandedSize: { width: 320, height: 128 },
};

// The host supplies and owns React. This panel intentionally has no
// Background, native calls, persistence, network, or automatic popup.
function register(id, version) {
	const sdk = globalThis.__ISLAND_PLUGIN_SDK__;
	const { createElement: h, useState } = sdk.React;

	function Panel() {
		const [count, setCount] = useState(0);
		const zh = sdk.I18n.useLocale().startsWith("zh");
		return h(
			"section",
			{ className: "example-island-counter", "data-no-drag": true, "aria-label": zh ? "计数器" : "Counter" },
			h("span", { className: "example-island-counter-label" }, zh ? "本次计数" : "Session count"),
			h("output", null, count),
			h(sdk.UI.Buttons.Button, { onClick: () => setCount((value) => value + 1) }, zh ? "加一" : "Add one"),
		);
	}

	sdk.registerPlugin(id, version, { Panel });
}

const code = `(${register.toString()})(${JSON.stringify(manifest.id)},${JSON.stringify(manifest.version)});`;
const css = `
.example-island-counter {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 4px 12px;
	min-width: 0;
	color: var(--text);
}
.example-island-counter > .example-island-counter-label {
	flex-basis: 100%;
	font-size: 12px;
	color: var(--text-dim);
}
.example-island-counter > output {
	flex: 1 1 auto;
	min-width: 0;
	overflow-wrap: anywhere;
	font: 700 32px/1.1 system-ui, sans-serif;
	font-variant-numeric: tabular-nums;
}
.example-island-counter > button:focus-visible {
	outline: 2px solid var(--text);
	outline-offset: 2px;
}
`;
const output = process.argv[2] ?? "plugins/dist";
const content = JSON.stringify({ formatVersion: 1, manifest, code, css });
await mkdir(output, { recursive: true });
const file = join(output, `${manifest.id}.island-plugin.json`);
await writeFile(file, content);
console.log(`${file}\nSHA-256 ${createHash("sha256").update(content).digest("hex")}`);
