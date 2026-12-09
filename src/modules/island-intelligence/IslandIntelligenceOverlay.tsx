import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState } from "react";

import { GlassOrb } from "./GlassOrb";

type Phase = "activating" | "listening" | "thinking" | "speaking" | "dismissing";
type Config = { style: string; intensity: number; speed: number; orbSize: number; reduceMotion: boolean; phase: Phase };

const query = new URLSearchParams(location.search);
const config: Config = {
	style: query.get("style") === "edgeGlow" ? "edgeGlow" : "orb",
	intensity: Math.max(10, Math.min(100, Number(query.get("intensity") || 65))),
	speed: Math.max(10, Math.min(100, Number(query.get("speed") || 50))),
	orbSize: Math.max(140, Math.min(520, Number(query.get("orbSize") || 280))),
	reduceMotion: query.get("reduceMotion") === "1",
	phase: (["activating", "listening", "thinking", "speaking"].includes(query.get("phase") || "")
		? query.get("phase")
		: "activating") as Phase,
};

function useTransparentSurface() {
	useEffect(() => {
		const elements = [document.documentElement, document.body, document.getElementById("root")];
		const originals = elements.map((element) => element?.getAttribute("style"));
		for (const element of elements) {
			if (!element) continue;
			element.style.backgroundColor = "transparent";
			element.style.margin = "0";
			element.style.overflow = "hidden";
		}
		return () => {
			elements.forEach((element, index) => {
				const original = originals[index];
				if (original == null) element?.removeAttribute("style");
				else element?.setAttribute("style", original);
			});
		};
	}, []);
}

function OrbOverlay() {
	const [phase, setPhase] = useState<Phase>(config.phase);
	const [audio, setAudio] = useState({ level: 0, time: 0 });
	useEffect(() => {
		let live = true;
		const cleanup: (() => void)[] = [];
		const retain = (off: () => void) => {
			if (live) cleanup.push(off);
			else off();
		};
		void listen<number>("island-intelligence://audio-level", ({ payload }) => {
			if (live && Number.isFinite(payload))
				setAudio({ level: Math.max(0, Math.min(1, payload)), time: performance.now() });
		})
			.then(retain)
			.catch(() => {});
		void listen<Phase>("island-intelligence://state", ({ payload }) => {
			if (live) setPhase(payload);
		})
			.then(retain)
			.catch(() => {});
		return () => {
			live = false;
			for (const off of cleanup) off();
		};
	}, []);
	return (
		<GlassOrb
			phase={phase}
			level={audio.level}
			levelAt={audio.time}
			intensity={config.intensity}
			speed={config.speed}
			reduceMotion={config.reduceMotion}
			className="fixed"
			style={{
				top: "32vh",
				left: "50%",
				transform: "translate(-50%, -50%)",
				width: `min(${config.orbSize}px, 54vw, 70vh)`,
				aspectRatio: "1.29",
			}}
		/>
	);
}

export function IslandIntelligenceOverlay() {
	useTransparentSurface();
	return config.style === "orb" ? <OrbOverlay /> : <EdgeGlowOverlay />;
}

function EdgeGlowOverlay() {
	const canvasRef = useRef<HTMLCanvasElement>(null);

	useEffect(() => {
		const canvas = canvasRef.current;
		if (!canvas) return;
		const context = canvas.getContext("2d", { alpha: true, desynchronized: true });
		if (!context) return;
		const ctx = context;
		let live = true;
		let frame = 0;
		let lastDraw = 0;
		let startedAt = performance.now();
		let audioLevel = 0;
		let phase: Phase = config.phase;
		let displayWidth = 0;
		let displayHeight = 0;
		let ratio = 1;
		const resize = () => {
			displayWidth = window.innerWidth;
			displayHeight = window.innerHeight;
			ratio = Math.min(
				1.5,
				window.devicePixelRatio || 1,
				Math.sqrt(4_194_304 / Math.max(1, displayWidth * displayHeight)),
			);
			canvas.width = Math.max(1, Math.round(displayWidth * ratio));
			canvas.height = Math.max(1, Math.round(displayHeight * ratio));
			canvas.style.width = `${displayWidth}px`;
			canvas.style.height = `${displayHeight}px`;
		};
		resize();
		window.addEventListener("resize", resize);
		let stopAudio: (() => void) | undefined;
		let paint = () => {};
		void listen<number>("island-intelligence://audio-level", (event) => {
			audioLevel = Math.max(0, Math.min(1, event.payload));
			if (config.reduceMotion) paint();
		}).then((off) => {
			stopAudio = off;
		});
		let stopState: (() => void) | undefined;
		void listen<Phase>("island-intelligence://state", (event) => {
			phase = event.payload;
			if (phase === "activating" || phase === "dismissing") startedAt = performance.now();
			if (config.reduceMotion) paint();
		}).then((off) => {
			stopState = off;
		});

		function rgba(color: string, alpha: number) {
			return color.replace("rgb", "rgba").replace(")", `, ${alpha})`);
		}

		function edgeGlow(now: number) {
			const base = config.intensity / 100;
			const phaseFactor =
				phase === "listening" || phase === "speaking"
					? 0.42 + audioLevel * 0.85
					: phase === "thinking"
						? 0.72 + Math.sin(now / 850) * 0.12
						: 0.6;
			const enter = Math.min(1, (now - startedAt) / 620);
			const colors = ["rgb(100,160,255)", "rgb(151,111,255)", "rgb(255,119,181)", "rgb(112,220,214)"];
			const thickness = Math.min(86, Math.max(24, Math.min(displayWidth, displayHeight) * 0.035));
			const pulse = config.reduceMotion ? 1 : 0.94 + Math.sin(now / (1900 - config.speed * 11)) * 0.06;
			const exit = phase === "dismissing" ? Math.max(0, 1 - (now - startedAt) / 420) : 1;
			const drawEdge = (edge: "top" | "right" | "bottom" | "left", index: number) => {
				ctx.save();
				const vertical = edge === "left" || edge === "right";
				const length = vertical ? displayHeight : displayWidth;
				const horizontalGradient = vertical
					? ctx.createLinearGradient(
							edge === "left" ? 0 : displayWidth,
							0,
							edge === "left" ? thickness : displayWidth - thickness,
							0,
						)
					: ctx.createLinearGradient(
							0,
							edge === "top" ? 0 : displayHeight,
							0,
							edge === "top" ? thickness : displayHeight - thickness,
						);
				const gradient = horizontalGradient;
				gradient.addColorStop(
					0,
					rgba(colors[(index + Math.floor(now / 4200)) % colors.length], 0.03 * base * phaseFactor * enter * exit),
				);
				gradient.addColorStop(
					0.1,
					rgba(colors[(index + Math.floor(now / 4200)) % colors.length], 0.12 * base * phaseFactor * enter * exit),
				);
				gradient.addColorStop(
					0.52,
					rgba(colors[(index + Math.floor(now / 4200)) % colors.length], 0.04 * base * phaseFactor * enter * exit),
				);
				gradient.addColorStop(1, "rgba(0,0,0,0)");
				ctx.fillStyle = gradient;
				ctx.filter = "blur(3px)";
				if (edge === "top") ctx.fillRect(0, 0, displayWidth, thickness);
				if (edge === "bottom") ctx.fillRect(0, displayHeight - thickness, displayWidth, thickness);
				if (edge === "left") ctx.fillRect(0, 0, thickness, displayHeight);
				if (edge === "right") ctx.fillRect(displayWidth - thickness, 0, thickness, displayHeight);
				ctx.filter = "none";
				ctx.strokeStyle = rgba(colors[(index + 1) % colors.length], 0.6 * base * phaseFactor * enter * pulse * exit);
				ctx.lineWidth = 1.5;
				ctx.shadowColor = colors[index];
				ctx.shadowBlur = 18 * base * phaseFactor * exit;
				ctx.beginPath();
				if (edge === "top") {
					ctx.moveTo(0, 1);
					ctx.lineTo(displayWidth, 1);
				}
				if (edge === "bottom") {
					ctx.moveTo(0, displayHeight - 1);
					ctx.lineTo(displayWidth, displayHeight - 1);
				}
				if (edge === "left") {
					ctx.moveTo(1, 0);
					ctx.lineTo(1, displayHeight);
				}
				if (edge === "right") {
					ctx.moveTo(displayWidth - 1, 0);
					ctx.lineTo(displayWidth - 1, displayHeight);
				}
				ctx.stroke();
				ctx.shadowBlur = 0;
				const sparkle = (now / (18 - config.speed * 0.13) + (index * length) / 4) % length;
				const bloomX = vertical ? (edge === "left" ? thickness : displayWidth - thickness) : sparkle;
				const bloomY = vertical ? sparkle : edge === "top" ? thickness : displayHeight - thickness;
				const bloom = ctx.createRadialGradient(bloomX, bloomY, 0, bloomX, bloomY, thickness * 0.7);
				bloom.addColorStop(0, rgba(colors[(index + 2) % colors.length], 0.14 * base * phaseFactor));
				bloom.addColorStop(1, "rgba(0,0,0,0)");
				ctx.fillStyle = bloom;
				if (vertical) ctx.fillRect(edge === "left" ? 0 : displayWidth - thickness, 0, thickness, displayHeight);
				else ctx.fillRect(0, edge === "top" ? 0 : displayHeight - thickness, displayWidth, thickness);
				ctx.restore();
			};
			["top", "right", "bottom", "left"].forEach((edge, index) => {
				drawEdge(edge as "top" | "right" | "bottom" | "left", index);
			});
		}

		const render = (now: number) => {
			if (!live) return;
			if (!config.reduceMotion && now - lastDraw < 32) {
				frame = requestAnimationFrame(render);
				return;
			}
			lastDraw = now;
			ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
			ctx.clearRect(0, 0, displayWidth, displayHeight);
			edgeGlow(now);
			if (!config.reduceMotion) frame = requestAnimationFrame(render);
		};
		paint = () => {
			if (live && config.reduceMotion) frame = requestAnimationFrame(render);
		};
		frame = requestAnimationFrame(render);
		return () => {
			live = false;
			cancelAnimationFrame(frame);
			window.removeEventListener("resize", resize);
			stopAudio?.();
			stopState?.();
			ctx.clearRect(0, 0, canvas.width, canvas.height);
		};
	}, []);

	return (
		<canvas ref={canvasRef} className="pointer-events-none fixed inset-0 block" style={{ background: "transparent" }} />
	);
}
