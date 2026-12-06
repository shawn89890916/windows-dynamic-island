import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

// Generated from scratch following plugins/DESIGN.md AI one-shot prompt.
const manifest = {
	id: "com.example.island-lap-timer",
	name: "Lap Timer / 分段计时",
	version: "1.0.0",
	sdkVersion: 1,
	description: "Measure elapsed time and capture quick laps. 分段计时与快捷记圈。",
	author: { name: "Example", url: "https://github.com/example" },
	category: "tools",
	icon: "Timer",
	expandedSize: { width: 320, height: 196 },
};

function register(id, version) {
	const sdk = globalThis.__ISLAND_PLUGIN_SDK__;
	const { createElement: h, useEffect, useRef, useState } = sdk.React;
	const { AnimatePresence, motion } = sdk.Motion;

	function formatElapsed(ms) {
		const totalTenths = Math.floor(Math.max(0, ms) / 100);
		const tenths = totalTenths % 10;
		const totalSeconds = Math.floor(totalTenths / 10);
		const seconds = totalSeconds % 60;
		const minutes = Math.floor(totalSeconds / 60);
		return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${tenths}`;
	}

	function Panel() {
		const zh = sdk.I18n.useLocale().startsWith("zh");
		const { keepOpen } = sdk.Island.useIsland();
		const [running, setRunning] = useState(false);
		const [accumulatedMs, setAccumulatedMs] = useState(0);
		const [startedAt, setStartedAt] = useState(null);
		const [now, setNow] = useState(() => Date.now());
		const [note, setNote] = useState("");
		const [laps, setLaps] = useState([]);
		const nextId = useRef(1);
		const nextNumber = useRef(1);

		useEffect(() => {
			if (!running) return;
			const timer = setInterval(() => setNow(Date.now()), 100);
			return () => clearInterval(timer);
		}, [running]);

		useEffect(() => () => keepOpen(false, id), [keepOpen]);

		const elapsedMs = accumulatedMs + (running && startedAt !== null ? Math.max(0, now - startedAt) : 0);

		const toggleRun = () => {
			const tick = Date.now();
			if (running) {
				setAccumulatedMs((prev) => prev + (startedAt !== null ? Math.max(0, tick - startedAt) : 0));
				setStartedAt(null);
				setRunning(false);
			} else {
				setNow(tick);
				setStartedAt(tick);
				setRunning(true);
			}
		};

		const recordLap = () => {
			const currentMs = accumulatedMs + (running && startedAt !== null ? Math.max(0, Date.now() - startedAt) : 0);
			if (currentMs <= 0 && !note.trim()) return;
			const label = note.trim();
			const lap = { key: nextId.current++, number: nextNumber.current++, ms: currentMs, label };
			setLaps((prev) => [lap, ...prev]);
			setNote("");
		};

		const resetAll = () => {
			setRunning(false);
			setAccumulatedMs(0);
			setStartedAt(null);
			nextNumber.current = 1;
			setLaps([]);
			setNote("");
		};

		const removeLap = (key) => {
			setLaps((prev) => prev.filter((item) => item.key !== key));
		};

		const inputEvents = {
			onFocus: () => keepOpen(true, id),
			onBlur: () => keepOpen(false, id),
			onPointerDown: (event) => {
				const target = event.currentTarget;
				void sdk.Bridge.command("focus_island")
					.then(() => target.isConnected && target.focus())
					.catch(() => {});
			},
			onKeyDown: (event) => event.stopPropagation(),
		};

		const labels = zh
			? {
					title: "分段计时",
					reset: "清零",
					start: elapsedMs > 0 ? "继续" : "开始",
					pause: "暂停",
					lap: "记圈",
					notePlaceholder: "输入记圈备注（可选）…",
					empty: "暂无记圈",
					remove: (n) => `删除第 ${n} 圈`,
				}
			: {
					title: "Lap Timer",
					reset: "Reset",
					start: elapsedMs > 0 ? "Resume" : "Start",
					pause: "Pause",
					lap: "Lap",
					notePlaceholder: "Optional lap note…",
					empty: "No laps yet",
					remove: (n) => `Remove lap ${n}`,
				};

		const canReset = elapsedMs > 0 || laps.length > 0 || note.trim().length > 0;
		const canLap = elapsedMs > 0 || note.trim().length > 0;

		return h(
			"section",
			{ className: "example-lap-timer", "data-no-drag": true, "aria-label": labels.title },
			h(
				"header",
				{ className: "example-lap-timer-head" },
				h("strong", { className: "example-lap-timer-title" }, labels.title),
				h(
					sdk.UI.Buttons.TextButton,
					{
						className: "example-lap-timer-reset",
						disabled: !canReset,
						onClick: resetAll,
					},
					labels.reset,
				),
			),
			h(
				"div",
				{ className: "example-lap-timer-hero" },
				h("output", { className: "example-lap-timer-readout" }, formatElapsed(elapsedMs)),
				h(
					"div",
					{ className: "example-lap-timer-actions" },
					h(
						sdk.UI.Buttons.Button,
						{
							variant: "primary",
							className: "example-lap-timer-primary",
							onClick: toggleRun,
						},
						running ? labels.pause : labels.start,
					),
					h(
						"button",
						{
							type: "button",
							className: "example-lap-timer-secondary",
							disabled: !canLap,
							onClick: recordLap,
						},
						labels.lap,
					),
				),
			),
			h(
				"form",
				{
					className: "example-lap-timer-form",
					onSubmit: (event) => {
						event.preventDefault();
						recordLap();
					},
				},
				h("input", {
					...inputEvents,
					type: "text",
					className: "example-lap-timer-input",
					value: note,
					onChange: (event) => setNote(event.target.value),
					placeholder: labels.notePlaceholder,
					"aria-label": labels.notePlaceholder,
				}),
			),
			h(
				"div",
				{ className: "example-lap-timer-list" },
				laps.length === 0
					? h("p", { className: "example-lap-timer-empty" }, labels.empty)
					: h(
							"ul",
							{ className: "example-lap-timer-items" },
							h(
								AnimatePresence,
								{ initial: false },
								laps.map((item) =>
									h(
										motion.li,
										{
											key: item.key,
											className: "example-lap-timer-row",
											initial: { opacity: 0, y: -4 },
											animate: { opacity: 1, y: 0 },
											exit: { opacity: 0 },
											transition: { duration: 0.14 },
										},
										h("span", { className: "example-lap-timer-index" }, `#${item.number}`),
										h("span", { className: "example-lap-timer-note" }, item.label || "—"),
										h("span", { className: "example-lap-timer-split" }, formatElapsed(item.ms)),
										h(
											sdk.UI.Buttons.IconButton,
											{
												size: "sm",
												tone: "danger",
												className: "example-lap-timer-remove",
												"aria-label": labels.remove(item.number),
												onClick: () => removeLap(item.key),
											},
											"×",
										),
									),
								),
							),
						),
			),
		);
	}

	sdk.registerPlugin(id, version, { Panel });
}

const code = `(${register.toString()})(${JSON.stringify(manifest.id)},${JSON.stringify(manifest.version)});`;
const css = `
.example-lap-timer {
	display: flex;
	flex-direction: column;
	gap: 8px;
	height: 100%;
	min-height: 0;
	min-width: 0;
	color: var(--text);
}
.example-lap-timer-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	min-width: 0;
}
.example-lap-timer-title {
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	font-size: 13px;
	font-weight: 600;
}
.example-lap-timer-reset {
	margin-right: -6px;
}
.example-lap-timer-reset:disabled {
	opacity: 0.35;
	cursor: default;
	pointer-events: none;
}
.example-lap-timer-hero {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 8px 12px;
	min-width: 0;
}
.example-lap-timer-readout {
	min-width: 0;
	font: 700 28px/1.1 system-ui, sans-serif;
	font-variant-numeric: tabular-nums;
	letter-spacing: -0.02em;
}
.example-lap-timer-actions {
	display: flex;
	align-items: center;
	gap: 8px;
	flex-shrink: 0;
}
.example-lap-timer-secondary {
	height: 32px;
	padding: 0 14px;
	border-radius: 9999px;
	background: rgba(255, 255, 255, 0.1);
	color: var(--text);
	font-size: 13px;
	font-weight: 600;
	border: 0;
	box-shadow: none;
	transition: background-color 150ms ease, opacity 150ms ease;
}
.example-lap-timer-secondary:hover:not(:disabled) {
	background: rgba(255, 255, 255, 0.16);
}
.example-lap-timer-secondary:disabled {
	opacity: 0.35;
	cursor: default;
}
.example-lap-timer-form {
	display: flex;
	min-width: 0;
}
.example-lap-timer-input {
	flex: 1 1 auto;
	min-width: 0;
	height: 28px;
	padding: 0 10px;
	border-radius: 8px;
	border: 1px solid rgba(255, 255, 255, 0.1);
	background: rgba(255, 255, 255, 0.06);
	color: var(--text);
	font-size: 12px;
}
.example-lap-timer-input::placeholder {
	color: var(--text-faint);
}
.example-lap-timer-list {
	flex: 1 1 0;
	min-height: 0;
	overflow-y: auto;
	padding: 3px;
	margin: -3px;
}
.example-lap-timer-empty {
	margin: 0;
	padding: 6px 0;
	font-size: 12px;
	color: var(--text-faint);
}
.example-lap-timer-items {
	list-style: none;
	margin: 0;
	padding: 0;
}
.example-lap-timer-row {
	display: flex;
	align-items: center;
	gap: 8px;
	min-width: 0;
	padding: 4px 0;
	border-bottom: 1px solid var(--hairline);
	font-size: 12px;
}
.example-lap-timer-row:last-child {
	border-bottom: 0;
}
.example-lap-timer-index {
	flex: none;
	color: var(--text-dim);
	font-variant-numeric: tabular-nums;
}
.example-lap-timer-note {
	flex: 1 1 auto;
	min-width: 0;
	overflow-wrap: anywhere;
	color: var(--text);
}
.example-lap-timer-split {
	flex: none;
	color: var(--text-dim);
	font-variant-numeric: tabular-nums;
}
.example-lap-timer-remove {
	font-size: 15px;
	line-height: 1;
}
.example-lap-timer button:focus-visible,
.example-lap-timer input:focus-visible {
	outline: 2px solid var(--text);
	outline-offset: 1px;
}
@media (prefers-reduced-motion: reduce) {
	.example-lap-timer-secondary {
		transition: none;
	}
}
`;
const output = process.argv[2] ?? "plugins/dist";
const content = JSON.stringify({ formatVersion: 1, manifest, code, css });
await mkdir(output, { recursive: true });
const file = join(output, `${manifest.id}.island-plugin.json`);
await writeFile(file, content);
console.log(`${file}\nSHA-256 ${createHash("sha256").update(content).digest("hex")}`);
