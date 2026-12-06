import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useCallback, useEffect, useRef } from "react";
import { command, isTauri } from "./bridge";

const PAD = 16;
const TRACKED_TARGETS = [
	"[data-island-shell]",
	"[data-hit]",
	"[data-island-secondary-bubble]",
	"[data-island-ambient-bubbles]",
	"[data-island-toolbar]",
].join(", ");

/**
 * Keeps Windows informed about interactive regions. Geometry is measured when
 * layout, motion, or native-window events change it; idle windows do not poll.
 */
export function useHitRects(blurEffect: string, roundedTop: boolean) {
	const requestMeasurement = useRef<() => void>(() => {});
	const schedule = useCallback(() => requestMeasurement.current(), []);

	useEffect(() => {
		if (!isTauri) return;
		let raf = 0;
		let last = "";
		let disposed = false;
		let stopWatchingMove: (() => void) | undefined;
		let stopWatchingRefresh: (() => void) | undefined;
		let tracked = new Set<Element>();

		const measure = () => {
			const rects = Array.from(document.querySelectorAll<HTMLElement>("[data-hit]")).map((el) => {
				const r = el.getBoundingClientRect();
				const pad = el.hasAttribute("data-hit-tight") ? 0 : PAD;
				const x = Math.floor(r.left - pad);
				const y = Math.floor(Math.max(0, r.top - pad));
				return {
					x,
					y,
					width: Math.ceil(r.right + pad) - x,
					height: Math.ceil(r.bottom + pad) - y,
					moduleId: el.dataset.hitModule || null,
				};
			});
			const shell = document.querySelector<HTMLElement>('[data-blur="true"][data-hit]');
			const surface = shell?.querySelector<HTMLElement>("[data-island-surface]");
			const bounds = surface?.getBoundingClientRect();
			const ear = shell?.querySelector<HTMLElement>("[data-notch-ear]")?.getBoundingClientRect();
			const [radiusX, radiusY = radiusX] = surface
				? getComputedStyle(surface).borderBottomLeftRadius.split(" ").map(Number.parseFloat)
				: [0];
			const blurRect =
				surface && bounds
					? {
							x: bounds.left,
							y: bounds.top,
							width: bounds.width,
							height: bounds.height,
							roundedTop,
							radiusX,
							radiusY,
							earWidth: ear?.width ?? 0,
							earHeight: ear?.height ?? 0,
						}
					: null;
			const key = JSON.stringify([rects, blurRect, blurEffect]);
			if (key !== last) {
				last = key;
				void command("set_hit_rects", { rects });
				void command("set_blur_rect", { rect: blurRect, effect: blurEffect });
			}
		};

		const scheduleMeasurement = () => {
			if (disposed || raf) return;
			raf = requestAnimationFrame(() => {
				raf = 0;
				if (!disposed) measure();
			});
		};

		requestMeasurement.current = scheduleMeasurement;
		const resizeObserver = new ResizeObserver(scheduleMeasurement);
		const mutationObserver = new MutationObserver((records) => {
			if (records.some((record) => record.type === "childList")) refreshTargets();
			scheduleMeasurement();
		});
		const refreshTargets = () => {
			mutationObserver.disconnect();
			mutationObserver.observe(document.body, { childList: true, subtree: true });
			const next = new Set(document.querySelectorAll(TRACKED_TARGETS));
			for (const element of tracked) {
				if (!next.has(element)) resizeObserver.unobserve(element);
			}
			for (const element of next) {
				if (!tracked.has(element)) resizeObserver.observe(element);
				mutationObserver.observe(element, { attributes: true, attributeFilter: ["class", "style"] });
			}
			tracked = next;
		};

		void getCurrentWindow()
			.onMoved(() => {
				last = "";
				scheduleMeasurement();
			})
			.then((unlisten) => {
				if (disposed) unlisten();
				else stopWatchingMove = unlisten;
			})
			.catch(console.error);
		void listen("island://refresh-overlay", () => {
			last = "";
			scheduleMeasurement();
		})
			.then((unlisten) => {
				if (disposed) unlisten();
				else stopWatchingRefresh = unlisten;
			})
			.catch(console.error);

		window.addEventListener("resize", scheduleMeasurement);
		refreshTargets();
		scheduleMeasurement();
		return () => {
			disposed = true;
			requestMeasurement.current = () => {};
			stopWatchingMove?.();
			stopWatchingRefresh?.();
			window.removeEventListener("resize", scheduleMeasurement);
			resizeObserver.disconnect();
			mutationObserver.disconnect();
			cancelAnimationFrame(raf);
		};
	}, [blurEffect, roundedTop]);

	return schedule;
}
