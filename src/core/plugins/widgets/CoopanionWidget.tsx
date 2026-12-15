import { listen } from "@tauri-apps/api/event";
import { useEffect, useState } from "react";
import { command } from "../../bridge";

declare const COOPANION_POSES: Record<string, string>;
const poses = typeof COOPANION_POSES === "undefined" ? {} : COOPANION_POSES;
interface Snapshot {
	docked?: boolean;
	magnet?: boolean;
	state?: string;
	offline?: boolean;
	figure?: string;
	portrait?: string;
	ai?: boolean;
}
const call = (action: string, data: unknown = {}) => command("coopanion_control", { action, data });
const channel = "coopanion:action";
function trigger(value: string) {
	window.dispatchEvent(new CustomEvent(channel, { detail: value }));
}
function buttons() {
	return (
		<>
			<button type="button" onClick={() => trigger("release")}>
				释放到桌面
			</button>
			<button type="button" onClick={() => trigger("hydration.due")}>
				喝水
			</button>
			<button type="button" onClick={() => trigger("pet.sleep")}>
				打盹
			</button>
			<button type="button" onClick={() => trigger("style")}>
				外观
			</button>
		</>
	);
}
export function CoopanionWidget({ settings = {} }: { settings?: Record<string, unknown> }) {
	return settings.allowSidecar === true ? (
		<div>
			{buttons()}
			<button type="button" onClick={() => trigger("dock")}>
				收回灵动岛
			</button>
		</div>
	) : (
		<p>请先安装经验证的便携包，并在插件设置中允许启动桌宠</p>
	);
}
export function CoopanionBackground({ settings = {} }: { settings?: Record<string, unknown> }) {
	const [pet, setPet] = useState<Snapshot>({});
	const [position, setPosition] = useState({ left: 0, top: 0 });
	const [style, setStyle] = useState(0);
	const [expanded, setExpanded] = useState(false);
	const [error, setError] = useState("");
	const enabled = settings.allowSidecar === true;
	useEffect(() => {
		if (!enabled) return;
		let alive = true,
			ready = false,
			last = "",
			timer = 0;
		const fail = (e: unknown) => {
			if (alive) setError(String(e));
		};
		const rect = () => {
			const b = document.querySelector("[data-island-surface]")?.getBoundingClientRect();
			if (!b?.width || !b.height) return;
			return {
				x: Math.round(window.screenX + b.x),
				y: Math.round(window.screenY + b.y),
				width: Math.round(b.width),
				height: Math.round(b.height),
			};
		};
		const sync = () => {
			const islandRect = rect();
			if (!islandRect) return;
			const key = JSON.stringify([islandRect, window.screenX, window.screenY, ready]);
			if (last === key) return;
			last = key;
			setPosition({ left: islandRect.x - window.screenX + islandRect.width + 8, top: islandRect.y - window.screenY });
			if (ready) void call("bounds", { islandRect }).catch(fail);
		};
		const action = (event: Event) => {
			const name = (event as CustomEvent).detail;
			if (name === "style") {
				setStyle((v) => (v + 1) % 3);
				return;
			}
			if (!ready) return;
			const islandRect = rect();
			if (name === "release" && islandRect)
				void call("release", { islandRect, impulse: { vx: 220, vy: -160 } }).catch(fail);
			else if (name === "dock") void call("dock").catch(fail);
			else if (typeof name === "string")
				void call("event", {
					source: "dynamic-island",
					event: name,
					motion: matchMedia("(prefers-reduced-motion: reduce)").matches ? "low" : (settings.motion ?? "high"),
				}).catch(fail);
		};
		const close = () => {
			window.clearTimeout(timer);
			timer = window.setTimeout(() => setExpanded(false), 320);
		};
		const over = (e: PointerEvent) => {
			if ((e.target as Element)?.closest?.("[data-coopanion],[data-island-surface]")) window.clearTimeout(timer);
			else close();
		};
		const listeners = [
			listen<Snapshot>("coopanion://state", ({ payload }) => {
				if (!alive) return;
				ready = !payload.offline;
				if (!ready || payload.docked === false) setExpanded(false);
				setPet((p) => (ready ? { ...p, ...payload } : {}));
				sync();
			}),
			listen<string>("coopanion://error", ({ payload }) => fail(payload)),
		];
		void Promise.all(listeners)
			.then(() => {
				if (alive) return call("start");
			})
			.catch(fail);
		const poll = window.setInterval(sync, 90);
		window.addEventListener(channel, action);
		document.addEventListener("pointerover", over);
		document.addEventListener("pointerleave", close);
		return () => {
			alive = false;
			window.clearInterval(poll);
			window.clearTimeout(timer);
			window.removeEventListener(channel, action);
			document.removeEventListener("pointerover", over);
			document.removeEventListener("pointerleave", close);
			for (const listener of listeners) void listener.then((unlisten) => unlisten()).catch(() => {});
			void call("stop").catch(() => {});
		};
	}, [enabled, settings.motion]);
	if (!enabled || (!pet.docked && !pet.magnet && !error)) return null;
	return (
		<div
			data-coopanion=""
			data-hit=""
			data-hit-tight=""
			style={{ position: "fixed", ...position, zIndex: 100, pointerEvents: "auto", color: "white" }}
		>
			{error ? (
				<span role="alert">{error}</span>
			) : pet.docked ? (
				<button
					type="button"
					aria-label="桌宠"
					onPointerEnter={() => setExpanded(true)}
					onClick={() => setExpanded(true)}
					style={{
						height: 38,
						width: 38,
						borderRadius: 19,
						background: ["#000", "rgba(90,125,170,.32)", "transparent"][style],
						backdropFilter: style === 1 ? "blur(14px)" : undefined,
						transition: "background 200ms",
					}}
				>
					{pet.figure !== "ruian-wolf" && pet.portrait ? (
						<img alt="" draggable={false} width={38} height={38} src={pet.portrait} />
					) : pet.figure === "ruian-wolf" && poses.idle ? (
						<img
							alt=""
							draggable={false}
							width={38}
							height={38}
							src={
								poses[pet.ai ? "waiting_approval" : pet.state === "sleepy" ? "low_battery" : (pet.state ?? "idle")] ??
								poses.idle
							}
						/>
					) : (
						"◇"
					)}
				</button>
			) : (
				<div style={{ width: 38, height: 38, borderRadius: 19, border: "1px dashed #6abafa" }} />
			)}
			{pet.docked && (
				<div
					style={{
						position: "absolute",
						right: 0,
						top: 42,
						display: "flex",
						gap: 12,
						whiteSpace: "nowrap",
						background: "black",
						padding: 12,
						borderRadius: 22,
						transition: "opacity 200ms, transform 200ms",
						transform: expanded ? "scale(1)" : "scale(.94)",
						opacity: expanded ? 1 : 0,
						pointerEvents: expanded ? "auto" : "none",
					}}
					inert={!expanded}
					data-hit={expanded ? "" : undefined}
					data-hit-tight=""
				>
					{buttons()}
				</div>
			)}
		</div>
	);
}
