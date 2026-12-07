import { AnimatePresence, motion, type Transition } from "motion/react";
import type { ReactNode } from "react";
import type { Appearance } from "../../core/appearance";
import { cn } from "../../core/cn";
import { cornerRadius, type FittedGeo } from "./geometry";

const tints = {
	none: "#000",
	// Keep the native backdrop blur visible instead of covering it with a dark veil.
	subtle: "rgb(0 0 0 / 10%)",
	moderate: "rgb(0 0 0 / 16%)",
	ambient: "rgb(0 0 0 / 24%)",
} satisfies Record<Appearance["blurEffect"], string>;

export function surfaceTint(effect: Appearance["blurEffect"]) {
	return tints[effect];
}

/** The island's black body; its content blurs out and in whenever `contentKey` changes. */
export function Surface({
	g,
	big,
	retracting = false,
	attachedNotch,
	look,
	transition,
	contentKey,
	contentTop = 0,
	fluidContent = false,
	macCompact = false,
	macCompactInline = false,
	rim,
	children,
}: {
	g: FittedGeo;
	big: boolean;
	retracting?: boolean;
	attachedNotch: boolean;
	look: Appearance;
	transition: Transition;
	contentKey: string;
	contentTop?: number;
	fluidContent?: boolean;
	macCompact?: boolean;
	macCompactInline?: boolean;
	rim: ReactNode;
	children: ReactNode;
}) {
	const windows = look.style === "windows";
	const expandedShadow = big && !macCompact && !retracting;
	const activeKey = retracting ? "retracting" : contentKey;
	return (
		<motion.div
			data-island-surface
			className={cn(
				"absolute inset-0 overflow-hidden",
				attachedNotch
					? expandedShadow
						? "shadow-[0_28px_80px_-12px_rgba(0,0,0,0.95),0_10px_32px_-4px_rgba(0,0,0,0.6)]"
						: "shadow-[0_16px_40px_-10px_rgba(0,0,0,0.85)]"
					: expandedShadow
						? "shadow-[0_28px_80px_-12px_rgba(0,0,0,0.95),0_10px_32px_-4px_rgba(0,0,0,0.6),inset_0_1px_1px_0_rgba(255,255,255,0.14),0_0_0_1px_rgba(255,255,255,0.1)]"
						: "shadow-[0_16px_40px_-10px_rgba(0,0,0,0.85),0_0_0_1px_rgba(255,255,255,0.08)]",
			)}
			style={{ backgroundColor: surfaceTint(look.blurEffect) }}
			initial={false}
			animate={cornerRadius(g, windows)}
			transition={transition}
		>
			<AnimatePresence mode="popLayout" initial={false}>
				<motion.div
					key={activeKey}
					data-mac-compact-content={macCompactInline || undefined}
					data-fluid-island-content={fluidContent || undefined}
					className={cn("absolute top-0 origin-top", macCompactInline ? "left-1/2 ml-1" : "left-1/2 -translate-x-1/2")}
					style={{
						top: contentTop,
						width: macCompactInline ? Math.max(0, g.width / 2 - 4) : fluidContent ? "100%" : g.width,
						height: fluidContent ? `max(0px, calc(100% - ${contentTop}px))` : g.height - contentTop,
					}}
					initial={
						retracting ? { opacity: 0 } : big ? { opacity: 0, scale: 0.94, y: -5 } : { opacity: 0, scale: 0.94, y: 0 }
					}
					animate={
						retracting
							? { opacity: 0, transition: { duration: 0.05 } }
							: {
									opacity: 1,
									scale: 1,
									y: 0,
									transition: big
										? { duration: 0.22, delay: 0.05, ease: [0.2, 0.9, 0.3, 1] }
										: { duration: 0.16, delay: 0.08, ease: [0.2, 0.9, 0.3, 1] },
								}
					}
					exit={{
						opacity: 0,
						scale: 0.92,
						transition: { duration: 0.075, ease: "easeIn" },
					}}
				>
					{retracting ? null : children}
				</motion.div>
			</AnimatePresence>
			{rim}
		</motion.div>
	);
}
