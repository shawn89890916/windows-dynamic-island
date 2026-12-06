import { describe, expect, test } from "bun:test";
import { feedbackCopyKey, PERMISSION_BUTTON_CONFIRM_MS, PERMISSION_FEEDBACK_TTL_MS } from "./permissionFeedback";

describe("permission feedback helpers", () => {
	test("maps decisions to localized confirmation keys", () => {
		expect(feedbackCopyKey("allow")).toBe("agents.permission.allowed");
		expect(feedbackCopyKey("always")).toBe("agents.permission.alwaysAllowed");
		expect(feedbackCopyKey("deny")).toBe("agents.permission.denied");
	});

	test("uses a short button flash before the compact confirmation pill", () => {
		expect(PERMISSION_BUTTON_CONFIRM_MS).toBeGreaterThan(0);
		expect(PERMISSION_FEEDBACK_TTL_MS).toBeGreaterThan(PERMISSION_BUTTON_CONFIRM_MS);
	});
});
