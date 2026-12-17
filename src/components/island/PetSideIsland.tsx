import { ArrowDownRight, Settings2 } from "lucide-react";
import { motion, type Transition, useIsPresent, useReducedMotion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Appearance } from "../../core/appearance";
import { useT } from "../../core/i18n";
import {
	openPetSettings,
	PET_ANCHOR_CHANNEL,
	PET_ID,
	PetAvatar,
	petState,
	requestPet,
} from "../../core/plugins/coopanionHost";
import { type petPlacement, petPortraitSize } from "./petPlacement";
import { Rim } from "./Rim";
import { surfacePaint } from "./Surface";

export function PetSideIsland({
	layout,
	look,
	rim,
	transition,
	headroom,
}: {
	layout: NonNullable<ReturnType<typeof petPlacement>>;
	look: Appearance;
	rim: boolean;
	transition: Transition;
	headroom: number;
}) {
	const pet = petState.use();
	const visible = useIsPresent();
	const reduce = useReducedMotion();
	const t = useT();
	const { side, height, width, offset, top } = layout;
	const box = useRef<HTMLDivElement>(null);
	const opener = useRef<HTMLButtonElement>(null);
	const [actionSpace, setActionSpace] = useState<number | null>(null);
	const resting = pet?.place === "island";
	const expanded = resting && actionSpace !== null;
	const away = pet?.place === "desktop";
	const offline = pet?.place === "offline";
	const paint = surfacePaint(look.blurEffect, false, false);
	// Remove a stale native drop target at the next paint, rather than waiting
	// for the fallback geometry poll. The window still tracks animated bounds.
	useLayoutEffect(() => {
		if (!pet?.nativeDock || !pet.experienceV1) return;
		const dirty = () => window.dispatchEvent(new Event(PET_ANCHOR_CHANNEL));
		dirty();
		return () => {
			dirty();
		};
	}, [pet?.nativeDock, pet?.experienceV1]);
	const affordance = Math.max(22, height - 4);
	const showSettings = (actionSpace ?? 0) >= width + 2 * affordance;
	const openWidth = Math.max(width, Math.min(actionSpace ?? width, width + affordance * (showSettings ? 2 : 1)));
	const keyWidth = Math.min(affordance, Math.max(16, openWidth - 18));
	const faceWidth = expanded ? Math.max(16, openWidth - (showSettings ? 2 : 1) * keyWidth) : width;
	useEffect(() => {
		if (!expanded || !visible) return;
		const outside = (e: PointerEvent) => {
			if (!box.current?.contains(e.target as Node)) setActionSpace(null);
		};
		const resize = () => setActionSpace(null);
		window.addEventListener("resize", resize);
		window.addEventListener("pointerdown", outside, true);
		return () => {
			window.removeEventListener("pointerdown", outside, true);
			window.removeEventListener("resize", resize);
		};
	}, [expanded, visible]);
	useEffect(() => {
		if (!resting) setActionSpace(null);
	}, [resting]);
	if (!pet || pet.hidden) return null;
	if (pet.nativeDock) {
		return (
			<motion.div
				data-pet-native-target
				data-pet-side-island
				data-island-secondary-bubble
				data-no-drag
				data-hit={(visible && away) || undefined}
				data-hit-visual={visible || undefined}
				data-hit-tight
				data-hit-module={PET_ID}
				aria-hidden={!away || undefined}
				inert={!visible}
				className="absolute grid place-items-center rounded-full"
				style={{
					...(side === "right" ? { left: `calc(100% + ${offset}px)` } : { right: `calc(100% + ${offset}px)` }),
					top,
					width,
					height,
					...paint,
					pointerEvents: away ? "auto" : "none",
					transformOrigin: "center bottom",
					boxShadow: pet.magnet
						? "inset 0 0 0 1.5px rgb(255 255 255 / 65%), 0 0 12px rgb(255 255 255 / 24%)"
						: `${paint.boxShadow}, inset 0 0 0 1px rgb(255 255 255 / 13%)`,
				}}
				animate={{ scale: pet.magnet ? 1.06 : 1 }}
				transition={reduce ? { duration: 0 } : transition}
			>
				{away && (
					<button
						type="button"
						data-no-drag
						className="grid size-full place-items-center rounded-full text-white/80 hover:bg-white/10"
						aria-label={t("pluginSettings.petDock")}
						title={t("pluginSettings.petDock")}
						onClick={(e) => {
							e.stopPropagation();
							requestPet("dock");
						}}
					>
						<ArrowDownRight size={Math.round(height * 0.45)} className="rotate-180" aria-hidden />
					</button>
				)}
			</motion.div>
		);
	}
	const label = t(
		away ? "pluginSettings.petDock" : offline ? "pluginSettings.petReconnect" : "pluginSettings.petTitle",
	);
	const direction = side === "right" ? -1 : 1;
	const extraButton =
		"pointer-events-auto grid flex-none place-items-center rounded-full text-white transition-colors hover:bg-white/18 focus-visible:bg-white/16";
	return (
		<motion.div
			ref={box}
			data-pet-side-island
			data-side={side}
			data-island-secondary-bubble
			data-no-drag
			data-hit={visible || undefined}
			data-hit-tight
			data-hit-module={PET_ID}
			inert={!visible}
			className="pointer-events-auto absolute isolate flex items-center rounded-full"
			style={{
				...(side === "right"
					? { left: `calc(100% + ${offset}px)` }
					: { right: `calc(100% + ${offset}px)`, flexDirection: "row-reverse" }),
				top,
				height,
				transformOrigin: "50% 100%",
				...paint,
				boxShadow: `${paint.boxShadow}, inset 0 0 0 1px rgb(255 255 255 / 13%)`,
			}}
			initial={reduce ? false : { opacity: 0, scale: 0.75, x: direction * 9 }}
			animate={{ opacity: 1, scale: 1, x: 0, width: expanded ? openWidth : width }}
			exit={
				reduce
					? { opacity: 0, transition: { duration: 0 } }
					: { opacity: 0, scale: 0.83, x: direction * 6, transition: { duration: 0.11 } }
			}
			transition={reduce ? { duration: 0 } : transition}
			onBlur={(e) => {
				if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setActionSpace(null);
			}}
			onKeyDown={(e) => {
				if (e.key === "Escape" && expanded) {
					e.preventDefault();
					e.stopPropagation();
					setActionSpace(null);
					opener.current?.focus();
				}
			}}
		>
			<button
				ref={opener}
				type="button"
				data-pet-face
				data-no-drag
				aria-label={label}
				aria-expanded={resting ? expanded : undefined}
				aria-busy={pet.busy || pet.place === "starting"}
				title={label}
				className="relative h-full flex-none cursor-pointer rounded-full transition-colors hover:bg-white/8 focus-visible:bg-white/12"
				style={{ width: faceWidth }}
				onClick={(e) => {
					e.stopPropagation();
					if (away) requestPet("dock");
					else if (offline) requestPet("retry");
					else if (resting) {
						if (expanded) {
							setActionSpace(null);
							return;
						}
						const r = box.current?.getBoundingClientRect();
						const room = r ? (side === "right" ? innerWidth - r.left - 10 : r.right - 10) : width;
						setActionSpace(Math.max(width, room));
					}
				}}
			>
				<span
					data-pet-pose
					className={
						resting
							? "pointer-events-none absolute inset-x-0 bottom-0 z-10 grid justify-center"
							: "pointer-events-none absolute inset-0 grid place-items-center opacity-80"
					}
				>
					<PetAvatar pet={pet} size={resting ? petPortraitSize(height, faceWidth, headroom) : height - 6} />
				</span>
			</button>
			{expanded && (
				<motion.button
					type="button"
					data-no-drag
					initial={reduce ? false : { opacity: 0 }}
					animate={{ opacity: 1, transition: { duration: 0.14, delay: reduce ? 0 : 0.07 } }}
					aria-label={t("pluginSettings.petRelease")}
					title={t("pluginSettings.petRelease")}
					className={extraButton}
					style={{ width: keyWidth, height: affordance }}
					disabled={pet.busy}
					onClick={(e) => {
						e.stopPropagation();
						requestPet("release");
					}}
				>
					<ArrowDownRight size={15} aria-hidden />
				</motion.button>
			)}
			{expanded && showSettings && (
				<motion.button
					type="button"
					data-no-drag
					initial={reduce ? false : { opacity: 0 }}
					animate={{ opacity: 1, transition: { duration: 0.14, delay: reduce ? 0 : 0.07 } }}
					aria-label={t("pluginSettings.petManage")}
					title={t("pluginSettings.petManage")}
					className={extraButton}
					style={{ width: keyWidth, height: affordance }}
					onClick={(e) => {
						e.stopPropagation();
						setActionSpace(null);
						openPetSettings();
					}}
				>
					<Settings2 size={14} aria-hidden />
				</motion.button>
			)}
			{resting && !expanded && (
				<span
					aria-hidden
					data-pet-dock-dot
					className="pointer-events-none absolute right-[2px] bottom-[1px] z-20 size-[6px] rounded-full bg-[#42d9ac] ring-1 ring-black"
				/>
			)}
			{rim && <Rim look={look} thicknessScale={0.75} />}
		</motion.div>
	);
}
