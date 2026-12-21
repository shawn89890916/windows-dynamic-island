/** Keep task ordering stable while active tasks come and go. */
export function reconcileActiveTaskIds(previous: readonly string[], active: readonly string[]): string[] {
	const activeSet = new Set(active);
	const retained = previous.filter((id) => activeSet.has(id));
	const known = new Set(retained);
	const appended: string[] = [];
	for (const id of active) {
		if (known.has(id)) continue;
		known.add(id);
		appended.push(id);
	}
	return [...retained, ...appended];
}

/** Rotate the complete active queue so the selected task is the main island task. */
export function rotateTaskQueue<T>(queue: readonly T[], selected: string | null, taskId: (task: T) => string): T[] {
	const index = selected ? queue.findIndex((task) => taskId(task) === selected) : -1;
	return index > 0 ? [...queue.slice(index), ...queue.slice(0, index)] : [...queue];
}
/** Keep the next surviving task selected when the current task ends or is hidden. */
export function resolveTaskSelection(
	previousQueue: readonly string[],
	available: readonly string[],
	selected: string | null,
): string | null {
	if (!available.length) return null;
	if (selected && available.includes(selected)) return selected;
	if (!selected) return available[0] ?? null;

	const previousIndex = previousQueue.indexOf(selected);
	if (previousIndex >= 0) {
		for (let offset = 1; offset <= previousQueue.length; offset++) {
			const candidate = previousQueue[(previousIndex + offset) % previousQueue.length];
			if (candidate && available.includes(candidate)) return candidate;
		}
	}
	return available[0] ?? null;
}

/** Return the selected task for a wrapped forward or backward cycle. */
export function nextTaskSelection(queue: readonly string[], selected: string | null, direction: number): string | null {
	if (queue.length < 2 || !direction) return null;
	const currentIndex = selected ? queue.indexOf(selected) : -1;
	const index = Math.max(currentIndex, 0);
	return queue[(index + (direction > 0 ? 1 : -1) + queue.length) % queue.length] ?? null;
}
