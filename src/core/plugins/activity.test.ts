import { expect, test } from "bun:test";
import {
	normalizePluginAlertId,
	pluginActivities,
	pluginAttentionKey,
	pushPluginAlert,
	resetPluginAlertCooldowns,
	setPluginActivity,
} from "./activity";

test("repeated VPN background reports do not invalidate the island snapshot", () => {
	setPluginActivity("vpn-regression", { left: "VPN", right: "Monitoring" });
	const snapshot = pluginActivities.get();
	for (let i = 0; i < 100; i++) {
		setPluginActivity("vpn-regression", { left: "VPN", right: "Monitoring" });
	}
	expect(pluginActivities.get()).toBe(snapshot);
	setPluginActivity("vpn-regression", { left: "VPN", right: "Testing" });
	expect(pluginActivities.get()).not.toBe(snapshot);
	expect(pluginActivities.get()["vpn-regression"].right).toBe("Testing");
	setPluginActivity("vpn-regression", null);
	const removed = pluginActivities.get();
	setPluginActivity("vpn-regression", null);
	expect(pluginActivities.get()).toBe(removed);
});

test("plugin expansion requests participate in activity equality", () => {
	const id = "timer-force-expanded-regression";
	setPluginActivity(id, { active: true, forceExpanded: false });
	const before = pluginActivities.get();
	setPluginActivity(id, { active: true, forceExpanded: false });
	expect(pluginActivities.get()).toBe(before);
	setPluginActivity(id, { active: true, forceExpanded: true });
	expect(pluginActivities.get()).not.toBe(before);
	setPluginActivity(id, null);
});

test("panel geometry updates independently of the countdown text", () => {
	const id = "timer-panel-layout";
	const activity = { active: true, right: "00:00", panelSize: { width: 500, height: 132 } };
	setPluginActivity(id, activity);
	const expanded = pluginActivities.get();
	setPluginActivity(id, { ...activity, panelSize: { ...activity.panelSize } });
	expect(pluginActivities.get()).toBe(expanded);
	setPluginActivity(id, { ...activity, panelSize: { width: 440, height: 162 }, standalonePanel: true });
	expect(pluginActivities.get()[id]).toMatchObject({ panelSize: { width: 440, height: 162 }, standalonePanel: true });
	expect(pluginActivities.get()).not.toBe(expanded);
	setPluginActivity(id, null);
});

test("an idle Pomodoro hydration or reset does not request an automatic peek", () => {
	const pomodoro = "com.island.pomodoro";
	expect(pluginAttentionKey(pomodoro, { active: false, activityKey: "initial" })).toBeUndefined();
	expect(pluginAttentionKey(pomodoro, { active: false, activityKey: "restored-stage" })).toBeUndefined();
	expect(pluginAttentionKey(pomodoro, { active: true, activityKey: "running-or-paused" })).toBe("running-or-paused");
	expect(pluginAttentionKey("com.example.other", { activityKey: "notification" })).toBe("notification");
});

test("normalizePluginAlertId enforces plugin. prefix and length bound", () => {
	expect(normalizePluginAlertId("weather.severe")).toBe("plugin.weather.severe");
	expect(normalizePluginAlertId("plugin.vpn.failover")).toBe("plugin.vpn.failover");
	expect(normalizePluginAlertId("   ")).toBe("plugin.alert");
	expect(normalizePluginAlertId("x".repeat(120)).length).toBe(80);
});

test("pushPluginAlert returns false safely outside Tauri and ignores blank titles", async () => {
	resetPluginAlertCooldowns();
	expect(await pushPluginAlert({ id: "test", title: "   " })).toBe(false);
	expect(await pushPluginAlert({ id: "test", title: "暴雨预警" }, { dedupeKey: "k", cooldownMs: 1000 })).toBe(false);
});

test("split-island activity fields deduplicate and propagate updates", () => {
	const payload = {
		active: false,
		ambient: true,
		priority: 40,
		left: "距下班",
		right: "02:15",
		shortValue: "2h15",
		sub: "72%",
		progress: 72,
		accent: "#FFA726",
		pulse: false,
	};
	setPluginActivity("split-regression", payload);
	const first = pluginActivities.get();
	setPluginActivity("split-regression", { ...payload });
	expect(pluginActivities.get()).toBe(first);

	setPluginActivity("split-regression", { ...payload, shortValue: "2h14", sub: "73%", progress: 73, pulse: true });
	const updated = pluginActivities.get();
	expect(updated).not.toBe(first);
	expect(updated["split-regression"].shortValue).toBe("2h14");
	expect(updated["split-regression"].sub).toBe("73%");
	expect(updated["split-regression"].pulse).toBe(true);

	setPluginActivity("split-regression", null);
});
