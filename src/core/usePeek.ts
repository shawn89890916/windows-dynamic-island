import { useCallback, useEffect, useRef, useState } from "react";
import type { ModuleEntry } from "./types";

const PEEK_DURATION = 3800;

export function shouldAutoPeek(id: string, focused: string | null, seen: boolean, duration?: number) {
	// Explicit time-bound reminders may carry different content from the open tab.
	return (seen || !!duration) && (id !== focused || (!!duration && id !== "music"));
}

/**
 * Briefly shows a module when it reports new activity (its `activityKey`
 * changes), or on demand with `peek`.
 */
export function usePeek(entries: ModuleEntry[], suppressAutomaticFor: string | null) {
	const [notice, setNotice] = useState<{ id: string; takesOver: boolean; automatic: boolean } | null>(null);
	const timer = useRef<number | undefined>(undefined);
	const noticeRef = useRef(false);

	const peek = useCallback((moduleId: string, duration?: number, automatic = false) => {
		if (!duration && noticeRef.current) return;
		noticeRef.current = Boolean(duration);
		setNotice({ id: moduleId, takesOver: Boolean(duration), automatic });
		window.clearTimeout(timer.current);
		timer.current = window.setTimeout(
			() => {
				noticeRef.current = false;
				setNotice(null);
			},
			duration ? Math.max(100, Math.min(30_000, duration)) : PEEK_DURATION,
		);
	}, []);

	const endPeek = useCallback(() => {
		window.clearTimeout(timer.current);
		noticeRef.current = false;
		setNotice(null);
	}, []);

	const lastKeys = useRef(new Map<string, string | undefined>());
	useEffect(
		() => () => {
			window.clearTimeout(timer.current);
			noticeRef.current = false;
			lastKeys.current.clear();
		},
		[],
	);
	useEffect(() => {
		// Retire the previous alert before starting its replacement, regardless of
		// module order. Otherwise a stale endPeek can cancel the new timer.
		if (notice) {
			const current = entries.find((e) => e.module.id === notice.id);
			if (!current || (notice.automatic && !current.view.activityKey)) endPeek();
		}
		const previous = lastKeys.current;
		lastKeys.current = new Map();
		for (const { module, view } of entries) {
			const seen = previous.has(module.id);
			const prev = previous.get(module.id);
			lastKeys.current.set(module.id, view.activityKey);
			if (
				view.activityKey &&
				view.activityKey !== prev &&
				shouldAutoPeek(module.id, suppressAutomaticFor, seen, view.peekDuration)
			)
				peek(module.id, view.peekDuration, true);
		}
	}, [entries, notice, suppressAutomaticFor, peek, endPeek]);

	return {
		peekId: notice?.id ?? null,
		timedPeek: notice?.takesOver ?? false,
		automaticPeek: notice?.automatic ?? false,
		peek,
		endPeek,
	};
}
