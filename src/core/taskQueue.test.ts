import { describe, expect, it } from "bun:test";
import { nextTaskSelection, reconcileActiveTaskIds, resolveTaskSelection, rotateTaskQueue } from "./taskQueue";

describe("stable active task queue", () => {
	it("retains existing order and appends newly active tasks", () => {
		expect(reconcileActiveTaskIds(["a", "b", "c"], ["c", "a", "d", "b"])).toEqual(["a", "b", "c", "d"]);
	});

	it("removes ended tasks without disturbing the remaining order", () => {
		expect(reconcileActiveTaskIds(["a", "b", "c", "d"], ["d", "a", "c"])).toEqual(["a", "c", "d"]);
	});

	it("fills three visible slots from the full queue as selection advances", () => {
		const queue = ["a", "b", "c", "d", "e"];
		const visible = (selected: string) => rotateTaskQueue(queue, selected, (id) => id).slice(0, 3);
		expect(visible("a")).toEqual(["a", "b", "c"]);
		expect(visible(nextTaskSelection(queue, "a", 1) ?? "")).toEqual(["b", "c", "d"]);
		expect(visible(nextTaskSelection(queue, "b", 1) ?? "")).toEqual(["c", "d", "e"]);
		expect(visible(nextTaskSelection(queue, "c", 1) ?? "")).toEqual(["d", "e", "a"]);
		expect(visible(nextTaskSelection(queue, "d", 1) ?? "")).toEqual(["e", "a", "b"]);
		expect(visible(nextTaskSelection(queue, "e", 1) ?? "")).toEqual(["a", "b", "c"]);
		expect(visible(nextTaskSelection(queue, "a", -1) ?? "")).toEqual(["e", "a", "b"]);
	});

	it("cycles hidden-by-cap tasks in both directions even when only one is visible", () => {
		const all = ["a", "b", "c", "d", "e"];
		expect(nextTaskSelection(all, "a", 1)).toBe("b");
		expect(nextTaskSelection(all, "a", -1)).toBe("e");
		expect(nextTaskSelection(["a"], "a", 1)).toBeNull();
	});

	it("promotes the next surviving task if the selected task ends", () => {
		expect(resolveTaskSelection(["a", "b", "c", "d"], ["a", "c", "d"], "b")).toBe("c");
		expect(resolveTaskSelection(["a", "b", "c"], [], "b")).toBeNull();
	});
});
