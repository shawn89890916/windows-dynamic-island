import { motion } from "motion/react";
import { Badge } from "../../../components/Glyph";
import { providerAction } from "../../../core/bridge";
import { cn } from "../../../core/cn";
import { useIsland } from "../../../core/island";
import { ACTIVITIES_PROVIDER, type Activity } from "../types";

/** Opens what an activity points to: its link or app, or the module it came from. */
export function useOpenActivity() {
	const island = useIsland();
	return (a: Activity) => {
		if (a.source === "ask") island.expand("ask");
		else if (a.action) providerAction(ACTIVITIES_PROVIDER, "open", a.id);
	};
}

/** Whether a card should render a circular battery ring instead of a linear progress bar. */
export function shouldRenderBatteryRing(activity: Pick<Activity, "progress" | "source" | "icon">): boolean {
	if (activity.progress == null) return false;
	return activity.source === "bluetooth" || activity.icon === "headphones" || activity.icon === "battery";
}

/** Resolve the trailing subtle tag shown on the right side of an expanded activity card. */
export function resolveActivityTag(
	activity: Pick<Activity, "tag" | "source">,
	apiPort?: number | null,
	compact = false,
): string | null {
	const explicit = activity.tag?.trim();
	if (explicit) return explicit;
	if (!compact && activity.source === "api" && apiPort) return `:${apiPort}`;
	return null;
}

/** Circular battery gauge matching the promo's Bluetooth connection card. */
function BatteryRing({ progress, color }: { progress: number; color: string }) {
	const clamped = Math.min(1, Math.max(0, progress));
	const pct = Math.round(clamped * 100);
	const r = 16;
	const circumference = 2 * Math.PI * r;
	const offset = circumference * (1 - clamped);
	return (
		<svg className="size-10 flex-none" viewBox="0 0 40 40" aria-label={`${pct}%`}>
			<circle cx="20" cy="20" r={r} stroke="rgba(255,255,255,0.12)" strokeWidth="4" fill="none" />
			<motion.circle
				cx="20"
				cy="20"
				r={r}
				stroke={color}
				strokeWidth="4"
				fill="none"
				strokeLinecap="round"
				transform="rotate(-90 20 20)"
				strokeDasharray={circumference}
				initial={false}
				animate={{ strokeDashoffset: offset }}
				transition={{ type: "spring", stiffness: 260, damping: 28 }}
			/>
			<text x="20" y="24" textAnchor="middle" fontSize="12.5" fontWeight="700" fill="#f5f5f7" className="tabular-nums">
				{pct}
			</text>
		</svg>
	);
}

/** One activity, large: badge, caption, title, subtitle and progress/metric/ring. */
export function ActivityCard({
	activity: a,
	compact = false,
	apiPort,
}: {
	activity: Activity;
	compact?: boolean;
	apiPort?: number | null;
}) {
	const open = useOpenActivity();
	const color = a.color ?? "#ffffff";
	const clickable = !!a.action || a.source === "ask";
	const useRing = shouldRenderBatteryRing(a);
	const tag = resolveActivityTag(a, apiPort, compact);
	const metric = a.metric?.trim() || null;

	return (
		<div
			className={cn(
				"relative flex items-center gap-3.5 rounded-[14px] px-1 py-1.5",
				compact && "gap-3 px-2",
				clickable && "cursor-pointer hover:bg-white/5",
			)}
			onClick={(e) => {
				if (!clickable) return;
				e.stopPropagation();
				open(a);
			}}
		>
			<Badge icon={a.icon} image={a.image} color={color} size={compact ? 34 : 46} />
			<div className="flex min-w-0 flex-1 flex-col gap-0.5">
				{a.caption && <span className="text-[11.5px] font-semibold text-text-faint">{a.caption}</span>}
				<div className="flex min-w-0 items-center gap-2">
					<span className={cn("truncate text-[15px] font-[650]", compact && "text-[13.5px]")}>{a.title || " "}</span>
					{a.badge && (
						<span
							className="flex-none rounded-md px-1.5 py-px text-[11px] font-bold leading-tight"
							style={{
								color,
								background: `color-mix(in srgb, ${color} 18%, transparent)`,
							}}
						>
							{a.badge}
						</span>
					)}
				</div>
				{a.subtitle && (
					<span className={cn("line-clamp-2 text-[13px]/[1.35] text-text-dim", compact && "line-clamp-1 text-[12px]")}>
						{a.subtitle}
					</span>
				)}
				{a.progress != null && !useRing && (
					<div className="mt-2 flex items-center gap-2.5">
						<div className="relative h-1.25 flex-1 overflow-hidden rounded-full bg-white/14">
							<motion.div
								className="absolute inset-0 origin-left rounded-[inherit]"
								style={{ background: color }}
								initial={false}
								animate={{ scaleX: Math.min(1, Math.max(0, a.progress)) }}
								transition={{ type: "spring", stiffness: 260, damping: 30 }}
							/>
						</div>
						<span className="text-[12px] font-semibold text-text-dim tabular-nums">
							{Math.round(a.progress * 100)}%
						</span>
					</div>
				)}
			</div>
			{(useRing || metric || tag) && (
				<div className="flex flex-none items-center gap-2.5">
					{(metric || tag) && (
						<div className="flex flex-col items-end text-right">
							{metric && (
								<span
									className={cn(
										"font-light tracking-tight text-text tabular-nums",
										compact ? "text-[18px]" : "text-[26px]/7",
									)}
								>
									{metric}
								</span>
							)}
							{tag && (
								<span className="font-[Cascadia_Code,Consolas,monospace] text-[11px] text-text-faint">{tag}</span>
							)}
						</div>
					)}
					{useRing && a.progress != null && <BatteryRing progress={a.progress} color={color} />}
				</div>
			)}
			{!compact && a.expiresAt == null && (
				<button
					type="button"
					className="size-5.5 flex-none rounded-full text-[15px] leading-none text-text-faint hover:bg-white/8 hover:text-text"
					title="×"
					onClick={(e) => {
						e.stopPropagation();
						providerAction(ACTIVITIES_PROVIDER, "remove", a.id);
					}}
				>
					×
				</button>
			)}
		</div>
	);
}
