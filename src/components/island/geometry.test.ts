import { describe, expect, it } from "bun:test";
import type { ModuleEntry } from "../../core/types";
import {
	ambientLayout,
	anchorIslandTop,
	balanceSideTasks,
	fitGeometry,
	fitSeparatedCapsuleSize,
	fitSeparatedCapsules,
	fitSideIslandIcon,
	geometry,
	monitorAmbientPlacement,
	SEPARATED_NOTCH_WIDTH,
	SEPARATED_OVERFLOW_WIDTH,
	scalePanelGeometry,
	sideIslandLayout,
	splitIslandTasks,
	uniformSidePillWidth,
	variantOf,
} from "./geometry";

it("anchors the top-taskbar shell using the idle height, never the current panel height", () => {
	expect(anchorIslandTop(4, 24, 27)).toBe(10.5);
	expect(anchorIslandTop(4, 8, 27)).toBe(0);
	expect(anchorIslandTop(4, null, 27)).toBe(4);
});

it("keeps every Windows resting state at the empty island’s fixed height", () => {
	const look = { style: "windows", tabsPosition: "bottom", idleClock: false } as const;
	const v = variantOf(look);
	const entry: ModuleEntry = {
		module: { id: "music", title: "music.title", useView: () => entry.view },
		view: {
			active: true,
			icon: null,
			expanded: null,
			priority: 50,
			accent: "#fff",
			compact: { width: 168, height: 12 },
		},
	};
	const fit = (mode: "idle" | "compact" | "expanded", widthPercent: number, heightPercent: number) =>
		fitGeometry(geometry(v, look, mode, entry), {
			widthPercent,
			heightPercent,
			maxWidth: 1366,
			maxHeight: 768,
			attachedNotch: false,
		});
	expect(fit("idle", 40, 100)).toMatchObject({ width: 44, height: 27 });
	expect(fit("compact", 60, 100)).toMatchObject({ width: 101, height: 27 });
	for (const idleClock of [false, true]) {
		for (const macCompact of [false, true]) {
			const appearance = { ...look, idleClock };
			expect(geometry(v, appearance, "idle", undefined, macCompact).height).toBe(27);
			for (const activity of [undefined, entry]) {
				expect(geometry(v, appearance, "compact", activity, macCompact).height).toBe(27);
			}
		}
	}
	const notch = { ...look, style: "dynamic" } as const;
	expect(geometry(variantOf(notch), notch, "compact", entry).height).toBe(12);
	expect(fit("expanded", 80, 100)).toMatchObject({ width: 448, height: 300, radius: 34 });
});

it("uses shorter notification geometry without changing full panel presets", () => {
	const look = { style: "windows", tabsPosition: "top", idleClock: true } as const;
	const variant = variantOf(look);
	expect(geometry(variant, look, "expanded", undefined, false, undefined, "compact", "brief")).toMatchObject({
		width: 400,
		height: 112,
		radius: 24,
	});
	expect(geometry(variant, look, "peek", undefined, false, undefined, "compact", "message")).toMatchObject({
		width: 480,
		height: 152,
		radius: 28,
	});
	expect(geometry(variant, look, "expanded", undefined, false, undefined, "compact").height).toBe(220);
});

it("fits the three presets across appearances and the Windows scale setting", () => {
	for (const style of ["windows", "dynamic"] as const) {
		const look = { style, tabsPosition: "bottom", idleClock: true } as const;
		const variant = variantOf(look);
		for (const [preset, width, height] of [
			["compact", 480, 220],
			["standard", 560, 300],
			["spacious", 640, 380],
		] as const) {
			const shell = geometry(variant, look, "expanded", undefined, false, undefined, preset);
			expect(shell).toMatchObject({ width, height, radius: variant.expanded.radius });
			const windowFit = (density: number) =>
				fitGeometry(scalePanelGeometry(shell, density), {
					widthPercent: 80,
					heightPercent: 100,
					maxWidth: 1366,
					maxHeight: 768,
					attachedNotch: false,
				});
			expect(windowFit(1)).toMatchObject({ width: width * 0.8, height });
			expect(windowFit(0.75)).toMatchObject({ width: width * 0.6, height: height * 0.75 });
			expect(geometry(variant, look, "peek", undefined, true, undefined, preset)).toEqual(shell);
		}
	}
});

describe("separated capsule layout", () => {
	it("keeps two tasks and a status ring within the available row", () => {
		expect(fitSeparatedCapsules(2, 320, SEPARATED_NOTCH_WIDTH, 32)).toEqual({ visible: 2, overflow: 0 });
	});

	it("folds excess tasks into a compact overflow capsule", () => {
		expect(fitSeparatedCapsules(3, 214, SEPARATED_NOTCH_WIDTH)).toEqual({ visible: 1, overflow: 2 });
		expect(SEPARATED_OVERFLOW_WIDTH).toBeLessThan(SEPARATED_NOTCH_WIDTH);
	});

	it("uses only the overflow affordance when there is not enough room for a task capsule", () => {
		expect(fitSeparatedCapsules(3, 90, SEPARATED_NOTCH_WIDTH)).toEqual({ visible: 0, overflow: 3 });
	});

	it("scales separated capsules with the active island width and height preferences", () => {
		expect(fitSeparatedCapsuleSize(true, 150, 80)).toEqual({
			widthScale: 1.5,
			heightScale: 0.8,
			width: SEPARATED_NOTCH_WIDTH * 1.5,
			height: 38 * 0.8,
			overflowWidth: SEPARATED_OVERFLOW_WIDTH * 1.5,
			gap: 8 * 1.5,
		});
	});

	it("uses the scaled dimensions when folding side tasks to fit the screen", () => {
		expect(fitSeparatedCapsules(2, 280, 136 * 1.5, 0, 8 * 1.5, 38 * 1.5)).toEqual({
			visible: 1,
			overflow: 1,
		});
	});
});

describe("shared side-island layout", () => {
	const main = { width: 265, height: 38, radius: 19, radiusY: 19, ear: 10, earHeight: 10 };
	for (const notch of [false, true]) {
		it(`fits 1–8 tasks for notch=${notch}`, () => {
			for (let count = 1; count <= 8; count++) {
				const tasks = Array.from({ length: count }, (_, i) => ({
					item: i,
					label: `Task ${i}`,
					shape: "pill" as const,
				}));
				const { main: inside, side } = splitIslandTasks(tasks, 8, () => true);
				expect(inside.length).toBe(1);
				const result = sideIslandLayout({
					tasks: side,
					labeled: false,
					notch,
					widthPercent: 100,
					heightPercent: 100,
					main,
					space: 1600,
					status: false,
				});
				expect(result.rects.length).toBe(count - inside.length);
				for (const [i, rect] of result.rects.entries()) {
					expect(rect.item).toBe(inside.length + i);
					expect(rect.shape).toBe(notch ? "notch" : "pill");
					expect(rect.height).toBe(38);
					if (notch) expect(rect.y).toBe(0);
					if (i)
						expect(rect.x - rect.ear).toBeGreaterThan(
							result.rects[i - 1].x + result.rects[i - 1].width + result.rects[i - 1].ear,
						);
				}
			}
		});
	}

	it("keeps icon-only capsule height aligned and omits overflow bubbles", () => {
		const tasks = Array.from({ length: 5 }, (_, item) => ({ item, label: "An example activity" }));
		const opts = { tasks, labeled: false, notch: false, heightPercent: 100, main, space: 999, status: false };
		const full = sideIslandLayout({ ...opts, widthPercent: 100 });
		const small = sideIslandLayout({ ...opts, widthPercent: 50 });
		expect(small.rects[0].height).toBe(full.rects[0].height);
		expect(small.rects[0].x).toBeLessThan(full.rects[0].x);
		const tight = sideIslandLayout({ ...opts, widthPercent: 100, space: 130 });
		expect(tight.overflow).toBeGreaterThan(0);
		expect(tight.rects.every((rect) => rect.role === "task")).toBe(true);
		expect(tight.rightExtra).toBeLessThanOrEqual(130);
	});

	it("aligns icon-only side-island height with the fitted main island at non-uniform sizes", () => {
		const base = { width: 265, height: 38, radius: 19, ear: 0 };
		for (const [widthPercent, heightPercent] of [
			[150, 75],
			[75, 150],
			[125, 125],
		] as const) {
			const fittedMain = fitGeometry(base, {
				widthPercent,
				heightPercent,
				maxWidth: 1000,
				maxHeight: 1000,
				attachedNotch: false,
			});
			const result = sideIslandLayout({
				tasks: [{ item: "task", label: "Task" }],
				labeled: false,
				notch: false,
				widthPercent,
				heightPercent,
				main: fittedMain,
				space: 1000,
				status: false,
			});
			const sideIsland = result.rects[0];
			expect(sideIsland?.height).toBe(fittedMain.height);
			expect(sideIsland?.y).toBe(0);
		}
	});

	it("keeps detached tasks and the status capsule flush with the main capsule", () => {
		const framed = { ...main, height: 68, radius: 28, radiusY: 25 };
		const { rects } = sideIslandLayout({
			tasks: [{ item: "music", label: "Music" }],
			notch: false,
			widthPercent: 100,
			heightPercent: 100,
			main: framed,
			space: 500,
			status: true,
		});
		expect(rects).toHaveLength(2);
		for (const rect of rects) {
			expect(rect.y).toBe(0);
			expect(rect.height).toBe(68);
		}
		expect(rects[0]).toMatchObject({ radius: framed.radius, radiusY: framed.radiusY });
	});

	it("fits custom sports scoreboard capsules in the configured multitask shapes", () => {
		const tasks = [{ item: "sports", label: "Live Sports", width: 84, shape: "pill" as const }];
		const dynamic = sideIslandLayout({
			tasks,
			labeled: false,
			notch: false,
			widthPercent: 100,
			heightPercent: 100,
			main,
			space: 500,
			status: false,
		});
		const notchResult = sideIslandLayout({
			tasks,
			labeled: true,
			notch: true,
			widthPercent: 100,
			heightPercent: 100,
			main,
			space: 500,
			status: false,
		});
		expect(dynamic.rects[0]?.shape).toBe("pill");
		expect(dynamic.rects[0]?.width).toBe(84);
		expect(notchResult.rects[0]?.shape).toBe("notch");
		expect(notchResult.rects[0]?.width).toBe(84);
	});
});

describe("scaled side-island icon fitting", () => {
	for (const percent of [50, 75, 100, 125, 150]) {
		it(`scales the complete intrinsic icon to ${percent}% without changing its aspect ratio`, () => {
			const viewportSize = (22 * percent) / 100;
			const fitted = fitSideIslandIcon(viewportSize);
			expect(fitted.baseSize * fitted.scale).toBeCloseTo(viewportSize);
			expect(fitted.scale).toBeCloseTo(percent / 100);
		});
	}

	it("fits to the shorter capsule axis and keeps an inner safety margin", () => {
		const fitted = fitSideIslandIcon(18, 12, 22, 0.5);
		expect(fitted.viewportSize).toBe(11);
		expect(fitted.baseSize * fitted.scale).toBeCloseTo(11);
	});
});

describe("single-mode uniform side pill sizing and symmetric balance", () => {
	it("splits 1 task in the main island and remaining eligible tasks to side pills", () => {
		const split = splitIslandTasks(["music", "pomodoro", "timer"], 3, () => true);
		expect(split.main).toEqual(["music"]);
		expect(split.side).toEqual(["pomodoro", "timer"]);
	});

	it("limits visible tasks to the configured one-to-three slots", () => {
		const queue = ["a", "b", "c", "d", "e"];
		for (const limit of [1, 2, 3]) {
			const split = splitIslandTasks(queue, limit, () => true);
			expect(split.main.length + split.side.length).toBe(limit);
			expect(split.side.length).toBeLessThanOrEqual(2);
		}
	});

	it("locks side pill width proportionally to main island height", () => {
		expect(uniformSidePillWidth(34)).toBe(95);
		expect(uniformSidePillWidth(38)).toBe(106);
	});

	it("balances side tasks evenly across left and right edges", () => {
		expect(balanceSideTasks(["a", "b"], 0, 0)).toEqual({ left: ["b"], right: ["a"] });
		expect(balanceSideTasks(["a", "b", "c"], 0, 0)).toEqual({ left: ["b"], right: ["a", "c"] });
		expect(balanceSideTasks(["a", "b", "c", "d"], 0, 0)).toEqual({ left: ["b", "d"], right: ["a", "c"] });
		expect(balanceSideTasks(["a"], 1, 0)).toEqual({ left: [], right: ["a"] });
	});
});

it("keeps ambient bubbles outside the notch or the left task row at every scale", () => {
	for (const height of [1, 8, 23, 27, 38, 59, 152, 600]) {
		for (const clearance of [0, (height * 10) / 38, 3 * height]) {
			for (const notch of [false, true]) {
				for (const count of [0, 1, 2]) {
					const { width, offset, gap, diameter, ear } = ambientLayout(count, height, clearance, notch);
					expect(diameter).toBe(height);
					if (!count) {
						expect(width).toBe(clearance);
						continue;
					}
					expect(offset - ear).toBeGreaterThan(clearance);
					expect(gap).toBeGreaterThan(2 * ear);
					expect(ear).toBe(notch ? height / 4 : 0);
					expect(width - ear - offset - count * diameter - (count - 1) * gap).toBeCloseTo(0);
				}
			}
		}
	}
});

describe("monitor ambient bubble placement", () => {
	it("hides the monitor bubble in the idle attached notch", () => {
		expect(monitorAmbientPlacement("idle", true, ["monitor"])).toBe("hidden");
	});

	it("embeds the only monitor bubble into a resting floating island", () => {
		expect(monitorAmbientPlacement("idle", false, ["monitor"])).toBe("embedded");
	});

	it("keeps task-time and expanded monitor bubbles on the side", () => {
		expect(monitorAmbientPlacement("compact", true, ["monitor"])).toBe("side");
		expect(monitorAmbientPlacement("compact", false, ["monitor"])).toBe("side");
		expect(monitorAmbientPlacement("expanded", false, ["monitor"])).toBe("side");
	});

	it("does not merge the monitor when another ambient bubble is present", () => {
		expect(monitorAmbientPlacement("idle", false, ["monitor", "github"])).toBe("side");
	});
});

it("restores a saved panel width after leaving a narrow display", () => {
	for (const style of ["windows", "dynamic"] as const) {
		const look = { style, tabsPosition: "top", idleClock: true } as const;
		for (const preset of ["compact", "standard", "spacious"] as const) {
			const geo = geometry(variantOf(look), look, "expanded", undefined, false, undefined, preset);
			const fit = (maxWidth: number) =>
				fitGeometry(geo, {
					widthPercent: 100,
					heightPercent: 100,
					maxWidth,
					maxHeight: 800,
					attachedNotch: style === "dynamic",
				});
			expect(fit(410).width).toBe(410);
			expect(fit(1600).width).toBe(geo.width);
		}
	}
});
