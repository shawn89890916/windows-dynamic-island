import { AnimatePresence, motion, type Transition, useReducedMotion } from "motion/react";
import { type CSSProperties, type ReactNode, useState } from "react";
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

/** Use the same paint for the main capsule and its detached capsules. */
export function surfacePaint(effect: Appearance["blurEffect"], expanded = false, hasNativeBlur = true) {
	return {
		backgroundColor: hasNativeBlur || effect === "none" ? surfaceTint(effect) : "rgb(0 0 0 / 80%)",
		boxShadow: expanded ? "0 10px 28px -10px rgba(0,0,0,.46)" : "0 5px 16px -6px rgba(0,0,0,.48)",
	};
}

/** The island's black body; its content blurs out and in whenever `contentKey` changes. */
export function Surface({
	g,
	big,
	retracting = false,
	look,
	transition,
	contentKey,
	blurOnExit = false,
	contentTop = 0,
	unpainted = false,
	fluidContent = false,
	density = 1,
	macCompact = false,
	macCompactInline = false,
	rim,
	children,
}: {
	g: FittedGeo;
	big: boolean;
	retracting?: boolean;
	look: Appearance;
	transition: Transition;
	contentKey: string;
	blurOnExit?: boolean;
	contentTop?: number;
	unpainted?: boolean;
	fluidContent?: boolean;
	density?: number;
	macCompact?: boolean;
	macCompactInline?: boolean;
	rim: ReactNode;
	children: ReactNode;
}) {
	const windows = look.style === "windows";
	const expandedShadow = big && !macCompact && !retracting;
	const activeKey = retracting ? "retracting" : contentKey;
	const reduceMotion = useReducedMotion();
	const [{ wasUnpainted, handoff }, setPaintState] = useState({ wasUnpainted: unpainted, handoff: false });
	if (wasUnpainted !== unpainted) {
		setPaintState({ wasUnpainted: unpainted, handoff: wasUnpainted && !reduceMotion });
	}
	const intelligenceContent = unpainted && !retracting;
	const fitContentToShell = big || fluidContent;
	return (
		<motion.div
			data-island-surface
			className="absolute inset-0 overflow-hidden"
			style={
				unpainted
					? { backgroundColor: "transparent" }
					: {
							...surfacePaint(look.blurEffect, expandedShadow),
							transition: handoff ? "background-color 170ms 40ms ease-out, box-shadow 170ms 40ms ease-out" : undefined,
						}
			}
			initial={false}
			animate={cornerRadius(g, windows)}
			transition={transition}
		>
			<AnimatePresence
				mode="popLayout"
				initial={false}
				custom={{ leavingIntelligence: !unpainted, blurOnExit: blurOnExit && !reduceMotion }}
				onExitComplete={() => {
					if (handoff) setPaintState({ wasUnpainted: unpainted, handoff: false });
				}}
			>
				<motion.div
					key={activeKey}
					data-mac-compact-content={macCompactInline || undefined}
					data-fluid-island-content={fluidContent || undefined}
					data-intelligence-surface={intelligenceContent || undefined}
					className={cn("absolute top-0 origin-top", macCompactInline ? "left-1/2 ml-1" : "left-1/2 -translate-x-1/2")}
					style={
						{
							"--island-outer-radius": `${g.radiusY / density}px`,
							top: contentTop,
							width: macCompactInline ? Math.max(0, g.width / 2 - 4) : fitContentToShell ? "100%" : g.width,
							height: fitContentToShell ? `max(0px, calc(100% - ${contentTop}px))` : g.height - contentTop,
						} as CSSProperties
					}
					initial={
						reduceMotion
							? false
							: retracting
								? { opacity: 0 }
								: big
									? { opacity: 0, scale: 0.94, y: -5 }
									: { opacity: 0, scale: 0.94, y: 0 }
					}
					animate={
						reduceMotion
							? { opacity: retracting ? 0 : 1, scale: 1, y: 0, transition: { duration: 0 } }
							: retracting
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
					exit="leaving"
					variants={{
						leaving: ({
							leavingIntelligence,
							blurOnExit: blur,
						}: {
							leavingIntelligence: boolean;
							blurOnExit: boolean;
						}) =>
							intelligenceContent && leavingIntelligence
								? {
										opacity: 0,
										scaleX: 0.66,
										scaleY: 0.24,
										y: -4,
										pointerEvents: "none",
										...(blur ? { filter: ["blur(0px)", "blur(3px)"] } : {}),
										transition: reduceMotion
											? { duration: 0 }
											: {
													opacity: { duration: 0.21, ease: [0.42, 0, 0.7, 1] },
													scaleX: { type: "spring", stiffness: 410, damping: 30 },
													scaleY: { type: "spring", stiffness: 440, damping: 34 },
													y: { type: "spring", stiffness: 410, damping: 30 },
												},
									}
								: {
										opacity: 0,
										scale: 0.92,
										...(blur ? { filter: ["blur(0px)", "blur(3px)"], pointerEvents: "none" as const } : {}),
										transition: reduceMotion ? { duration: 0 } : { duration: blur ? 0.14 : 0.075, ease: "easeIn" },
									},
					}}
				>
					{retracting ? null : density === 1 ? (
						children
					) : (
						<div className="h-full" style={{ zoom: density }} data-island-density={density}>
							{children}
						</div>
					)}
				</motion.div>
			</AnimatePresence>
			{rim}
		</motion.div>
	);
}
