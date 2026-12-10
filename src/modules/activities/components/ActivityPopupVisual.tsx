import type { CSSProperties } from "react";
import { Badge } from "../../../components/Glyph";
import { activityPopupKind, batteryWarningColor } from "../activityHelpers";
import type { Activity } from "../types";
import "./activityPopupMotion.css";

export function ActivityPopupVisual({ activity: a, small = false }: { activity: Activity; small?: boolean }) {
	const kind = activityPopupKind(a);
	const size = small ? 24 : 40;
	const color = a.color ?? "#fff";
	const fallback = <Badge icon={a.icon} image={a.image} color={color} size={size} radius={small ? size / 2 : 12} />;
	if (kind === "notification") {
		return (
			<span
				key={`${a.id}:${a.updatedAt}`}
				className={a.image || (a.icon && a.icon !== "bell") ? "activity-app-land" : "activity-bell-land"}
			>
				{fallback}
			</span>
		);
	}
	if (kind?.startsWith("headphones")) {
		return (
			<span
				key={a.id}
				className={kind === "headphones-off" ? "activity-headset-off" : "activity-app-land"}
				style={{
					display: "grid",
					placeItems: "center",
					flex: "none",
					width: size,
					height: size,
					borderRadius: small ? size / 2 : 12,
					color: kind === "headphones-off" ? "#a1a1aa" : color,
					background: "color-mix(in srgb, currentColor 18%, transparent)",
				}}
			>
				<svg
					aria-hidden
					viewBox="0 0 24 24"
					width={small ? 14 : 22}
					fill="none"
					stroke="currentColor"
					strokeWidth="1.75"
				>
					<path d="M4.5 13v-2a7.5 7.5 0 1 1 15 0v2" strokeLinecap="round" />
					<rect x="4" y="12" width="4.5" height="7.5" rx="2" />
					<rect x="15.5" y="12" width="4.5" height="7.5" rx="2" />
				</svg>
			</span>
		);
	}
	if (kind !== "battery-low" && kind !== "charging" && kind !== "unplugged") return fallback;
	const level = a.progress == null ? null : Math.max(0, Math.min(1, a.progress));
	const tint = kind === "charging" ? "#30D158" : kind === "battery-low" ? batteryWarningColor(level, color) : "#fff";
	return (
		<svg
			key={`${kind}:${a.updatedAt}`}
			aria-hidden
			viewBox="0 0 28 22"
			className={kind === "battery-low" ? "activity-battery-low" : undefined}
			style={{ width: size, height: size, flex: "none", color: tint }}
		>
			<rect x="2.5" y="5.5" width="21" height="12" rx="3" fill="none" stroke="currentColor" strokeWidth="1.5" />
			<path d="M25.5 9v5" stroke="currentColor" strokeWidth="1.5" opacity=".6" strokeLinecap="round" />
			{level != null && (
				<rect
					x="5"
					y="8"
					width="16"
					height="7"
					rx="1.4"
					fill="currentColor"
					className={kind === "unplugged" ? "activity-cell-settled" : "activity-cell"}
					style={{ "--cell-start": kind === "battery-low" ? 1 : 0, "--cell-level": level } as CSSProperties}
				/>
			)}
			{kind !== "battery-low" && (
				<path
					className={kind === "charging" ? "activity-zap-in" : "activity-zap-out"}
					d="M14.5 3 9 12h4l-1 7 6-9h-4z"
					fill="white"
					stroke="#192a20"
					strokeWidth="1"
					strokeLinejoin="round"
				/>
			)}
		</svg>
	);
}
