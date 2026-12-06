import { expect, test } from "bun:test";
import { classifyImNotification, mapNotificationsToImMessages } from "./imClient";

test("classifyImNotification detects WeChat and QQ without false positives", () => {
	expect(classifyImNotification({ app: "微信", aumid: "" })).toBe("wechat");
	expect(classifyImNotification({ app: "WeChat", aumid: "" })).toBe("wechat");
	expect(classifyImNotification({ app: "", aumid: "Tencent.Weixin" })).toBe("wechat");

	expect(classifyImNotification({ app: "QQ", aumid: "" })).toBe("qq");
	expect(classifyImNotification({ app: "TIM", aumid: "" })).toBe("qq");
	expect(classifyImNotification({ app: "QQ 9.9", aumid: "" })).toBe("qq");
	expect(classifyImNotification({ app: "", aumid: "com.tencent.qqnt" })).toBe("qq");

	expect(classifyImNotification({ app: "Timer", aumid: "" })).toBeNull();
	expect(classifyImNotification({ app: "Steam", aumid: "Valve.Steam" })).toBeNull();
});

test("mapNotificationsToImMessages filters IM items and splits generic sender prefix", () => {
	const mapped = mapNotificationsToImMessages([
		{
			id: 1,
			app: "微信",
			aumid: "Tencent.WeChat",
			logo: null,
			title: "微信",
			body: "林晓: 晚上7点开会",
			receivedAt: 1000,
			read: false,
		},
		{
			id: 2,
			app: "Outlook",
			aumid: "Microsoft.Outlook",
			logo: null,
			title: "Weekly digest",
			body: "Ignored non-IM",
			receivedAt: 2000,
			read: false,
		},
		{
			id: 3,
			app: "QQ",
			aumid: "Tencent.QQ",
			logo: "data:image/png;base64,abc",
			title: "产品讨论群",
			body: "新包已构建",
			receivedAt: 3000,
			read: true,
		},
	]);

	expect(mapped).toHaveLength(2);
	expect(mapped[0]).toMatchObject({
		notificationId: 1,
		app: "wechat",
		sender: "林晓",
		content: "晚上7点开会",
		unread: true,
		avatarColor: "#07C160",
	});
	expect(mapped[1]).toMatchObject({
		notificationId: 3,
		app: "qq",
		sender: "产品讨论群",
		content: "新包已构建",
		unread: false,
		avatarColor: "#12B7F5",
		logo: "data:image/png;base64,abc",
	});
});
