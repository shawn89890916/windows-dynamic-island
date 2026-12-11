import { type RefObject, useEffect, useRef } from "react";
import { isTauri } from "../../core/bridge";

const INTENT_DISTANCE = 7;
const DISMISS_DISTANCE = 36;

export function upwardSwipe(dx: number, dy: number): "pending" | "up" | "other" {
	if (Math.hypot(dx, dy) < INTENT_DISTANCE) return "pending";
	return -dy >= Math.abs(dx) * 1.25 ? "up" : "other";
}

function canScrollDown(target: Element, shell: HTMLElement) {
	for (let el: Element | null = target; el && el !== shell; el = el.parentElement) {
		if (
			el.scrollHeight - el.clientHeight - el.scrollTop > 1 &&
			/^(auto|scroll|overlay)$/.test(getComputedStyle(el).overflowY)
		) {
			return true;
		}
	}
	return false;
}

export function useSwipeToDismiss(root: RefObject<HTMLDivElement | null>, enabled: boolean, dismiss: () => void) {
	const onDismiss = useRef(dismiss);
	onDismiss.current = dismiss;

	useEffect(() => {
		const shell = root.current;
		if (!enabled || !shell) return;

		let start: Touch | undefined;
		let owned = false;
		const reset = () => {
			start = undefined;
			owned = false;
		};

		const begin = (event: TouchEvent) => {
			reset();
			const target = event.target;
			if (
				event.touches.length !== 1 ||
				!(target instanceof Element) ||
				target.closest("input, textarea, select, [contenteditable]:not([contenteditable=false])") ||
				canScrollDown(target, shell)
			) {
				return;
			}
			start = event.touches[0];
		};
		const move = (event: TouchEvent) => {
			if (!start) return;
			const touch = event.touches[0];
			if (!event.cancelable || event.touches.length !== 1 || touch.identifier !== start.identifier) return reset();
			if (!owned) {
				const intent = upwardSwipe(touch.clientX - start.clientX, touch.clientY - start.clientY);
				if (intent === "pending") return;
				if (intent === "other") return reset();
				owned = true;
			}
			// Keep a claimed gesture from scrolling the page or activating its starting button.
			event.preventDefault();
		};
		const end = (event: TouchEvent) => {
			const touch = event.changedTouches[0];
			if (
				owned &&
				start &&
				touch?.identifier === start.identifier &&
				start.clientY - touch.clientY >= DISMISS_DISTANCE &&
				upwardSwipe(touch.clientX - start.clientX, touch.clientY - start.clientY) === "up"
			) {
				if (event.cancelable) event.preventDefault();
				onDismiss.current();
			}
			reset();
		};
		const outsideInPreview = (event: MouseEvent) => {
			if (event.target instanceof Element && !event.target.closest("[data-hit]")) onDismiss.current();
		};

		shell.addEventListener("touchstart", begin, { passive: true });
		shell.addEventListener("touchmove", move, { passive: false });
		shell.addEventListener("touchend", end, { passive: false });
		shell.addEventListener("touchcancel", reset);
		if (!isTauri) document.addEventListener("click", outsideInPreview, true);
		return () => {
			shell.removeEventListener("touchstart", begin);
			shell.removeEventListener("touchmove", move);
			shell.removeEventListener("touchend", end);
			shell.removeEventListener("touchcancel", reset);
			if (!isTauri) document.removeEventListener("click", outsideInPreview, true);
		};
	}, [root, enabled]);
}
