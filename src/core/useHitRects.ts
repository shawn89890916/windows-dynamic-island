import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect } from "react";
import { command, isTauri } from "./bridge";

// Give Windows a generous native hit target around the toolbar. The overlay
// must leave click-through mode before the pointer reaches the DOM controls.
const PAD = 16;
const ANIM_IPC_INTERVAL_MS = 33;

function hitRect(element: HTMLElement, pad: number) {
	const r = element.getBoundingClientRect();
	const x = Math.floor(r.left - pad);
	const y = Math.floor(Math.max(0, r.top - pad));
	return {
		x,
		y,
		width: Math.ceil(r.right + pad) - x,
		height: Math.ceil(r.bottom + pad) - y,
		moduleId: element.dataset.hitModule || null,
	};
}

/**
 * Keeps the backend informed about which parts of the transparent window are
 * interactive. Every element marked with `data-hit` counts; updates are throttled
 * during spring motion and flushed exactly once geometry settles.
 */
export function useHitRects(blurEffect: string, roundedTop: boolean, disabled = false) {
	useEffect(() => {
		if (!isTauri) return;
		if (disabled) {
			command("set_hit_rects", { rects: [], toolbar: null });
			command("set_blur_rect", { rect: null, effect: blurEffect });
			return;
		}
		let raf = 0;
		let lastHitKey = "";
		let lastBlurKey = "";
		let lastHitSentAt = 0;
		let pendingFlush: {
			hitKey: string;
			rects: ReturnType<typeof hitRect>[];
			toolbar: ReturnType<typeof hitRect> | null;
			blurKey: string;
			blurRect: {
				x: number;
				y: number;
				width: number;
				height: number;
				roundedTop: boolean;
				radiusX: number;
				radiusY: number;
				earWidth: number;
				earHeight: number;
			} | null;
		} | null = null;
		let disposed = false;
		let stopWatchingMove: (() => void) | undefined;
		let stopWatchingRefresh: (() => void) | undefined;

		void getCurrentWindow()
			.onMoved(() => {
				lastHitKey = "";
				lastBlurKey = "";
			})
			.then((unlisten) => {
				if (disposed) unlisten();
				else stopWatchingMove = unlisten;
			})
			.catch(console.error);
		void listen("island://refresh-overlay", () => {
			lastHitKey = "";
			lastBlurKey = "";
		})
			.then((unlisten) => {
				if (disposed) unlisten();
				else stopWatchingRefresh = unlisten;
			})
			.catch(console.error);

		const commit = (sample: NonNullable<typeof pendingFlush>, now: number) => {
			if (sample.hitKey !== lastHitKey) {
				lastHitKey = sample.hitKey;
				command("set_hit_rects", { rects: sample.rects, toolbar: sample.toolbar });
			}
			if (sample.blurKey !== lastBlurKey) {
				lastBlurKey = sample.blurKey;
				command("set_blur_rect", { rect: sample.blurRect, effect: blurEffect });
			}
			lastHitSentAt = now;
			pendingFlush = null;
		};

		const tick = (now: number) => {
			raf = requestAnimationFrame(tick);
			const rects = Array.from(document.querySelectorAll<HTMLElement>("[data-hit]"), (el) =>
				hitRect(el, el.hasAttribute("data-hit-tight") ? 0 : PAD),
			);
			const popupToolbar = document.querySelector<HTMLElement>('[data-popup-toolbar="bottom"]');
			const toolbar = popupToolbar?.offsetHeight ? hitRect(popupToolbar, 0) : null;

			let blurRect: NonNullable<typeof pendingFlush>["blurRect"] = null;
			if (blurEffect !== "none") {
				const shell = document.querySelector<HTMLElement>('[data-blur="true"][data-hit]');
				const surface = shell?.querySelector<HTMLElement>("[data-island-surface]");
				const bounds = surface?.getBoundingClientRect();
				if (surface && bounds) {
					const ear = shell?.querySelector<HTMLElement>("[data-notch-ear]")?.getBoundingClientRect();
					const [radiusX, radiusY = radiusX] = getComputedStyle(surface)
						.borderBottomLeftRadius.split(" ")
						.map(Number.parseFloat);
					blurRect = {
						x: bounds.left,
						y: bounds.top,
						width: bounds.width,
						height: bounds.height,
						roundedTop,
						radiusX,
						radiusY,
						earWidth: ear?.width ?? 0,
						earHeight: ear?.height ?? 0,
					};
				}
			}

			const hitKey = JSON.stringify([rects, toolbar]);
			const blurKey = JSON.stringify([blurRect, blurEffect]);
			const changed = hitKey !== lastHitKey || blurKey !== lastBlurKey;

			if (!changed) {
				// Geometry settled: flush any throttled final sample once.
				if (pendingFlush) commit(pendingFlush, now);
				return;
			}

			const sample = { hitKey, rects, toolbar, blurKey, blurRect };
			if (now - lastHitSentAt >= ANIM_IPC_INTERVAL_MS) {
				commit(sample, now);
			} else {
				pendingFlush = sample;
			}
		};
		raf = requestAnimationFrame(tick);
		return () => {
			disposed = true;
			stopWatchingMove?.();
			stopWatchingRefresh?.();
			cancelAnimationFrame(raf);
		};
	}, [blurEffect, roundedTop, disabled]);
}
