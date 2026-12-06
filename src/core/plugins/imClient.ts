/**
 * WeChat & QQ desktop notifications and launcher client for Windows Dynamic Island.
 */
import type { NotificationItem } from "../../modules/notifications/types";
import { openExternal } from "../bridge";

export type ImAppKind = "wechat" | "qq";

export interface ImMessage {
	id: string;
	notificationId: number;
	app: ImAppKind;
	sender: string;
	group?: string;
	content: string;
	timestamp: number;
	unread: boolean;
	avatarColor: string;
	logo?: string | null;
	aumid?: string;
}

export function classifyImNotification(item: Pick<NotificationItem, "app" | "aumid">): ImAppKind | null {
	const app = item.app.trim();
	const appL = app.toLowerCase();
	const aumidL = item.aumid.trim().toLowerCase();
	if (
		appL.includes("wechat") ||
		appL.includes("weixin") ||
		app.includes("微信") ||
		aumidL.includes("wechat") ||
		aumidL.includes("weixin")
	) {
		return "wechat";
	}
	if (
		appL === "qq" ||
		appL === "tim" ||
		appL === "tim.exe" ||
		appL.includes("tencent qq") ||
		appL.includes("qqnt") ||
		app.includes("腾讯qq") ||
		app.includes("腾讯 qq") ||
		aumidL.includes("tencent.qq") ||
		aumidL.includes("tencent.tim") ||
		aumidL.includes("qqnt") ||
		appL.split(/[^a-z0-9]+/i).includes("qq")
	) {
		return "qq";
	}
	return null;
}

export function mapNotificationsToImMessages(items: NotificationItem[]): ImMessage[] {
	const result: ImMessage[] = [];
	for (const item of items) {
		const app = classifyImNotification(item);
		if (!app) continue;
		const body = item.body?.trim() ?? "";
		const title = item.title.trim() || (app === "wechat" ? "微信" : "QQ");
		// Toast bodies from IM clients may contain "Sender · Preview" or direct preview text.
		let sender = title;
		let content = body;
		if (!content) {
			content = app === "wechat" ? "收到一条微信消息" : "收到一条 QQ 消息";
		}
		// If title is generic app name and body contains "Sender: text" or "Sender · text", split nicely.
		if (/^(微信|wechat|weixin|qq|qqnt|tim|腾讯qq)$/i.test(sender) && body) {
			const match = body.match(/^([^:·：]{1,24})\s*[:：·]\s*(.+)$/);
			if (match) {
				sender = match[1].trim();
				content = match[2].trim();
			}
		}
		result.push({
			id: `${app}-${item.id}`,
			notificationId: item.id,
			app,
			sender,
			content,
			timestamp: item.receivedAt,
			unread: !item.read,
			avatarColor: app === "wechat" ? "#07C160" : "#12B7F5",
			logo: item.logo,
			aumid: item.aumid,
		});
	}
	return result;
}

export function openWeChat() {
	openExternal("weixin://");
}

export function openQQ() {
	openExternal("tencent://");
}

export function dispatchQuickReply(app: ImAppKind, text: string) {
	if (!text.trim()) return;
	if (navigator.clipboard) {
		void navigator.clipboard.writeText(text.trim()).catch(() => {});
	}
	if (app === "wechat") {
		openWeChat();
	} else {
		openQQ();
	}
}
