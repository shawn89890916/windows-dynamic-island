import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { type ReactNode, useState } from "react";
import { cn } from "../../../core/cn";
import { useT } from "../../../core/i18n";
import { type MusicState, musicAction } from "../hooks/useMusic";

export function Controls({ music, compact = false }: { music: MusicState; compact?: boolean }) {
	const t = useT();
	const reduce = useReducedMotion();
	return (
		<div
			className={cn(
				"grid grid-cols-3 items-center justify-items-center",
				compact ? "w-32 max-w-[calc(100%_-_64px)]" : "w-3/5 max-w-[calc(100%_-_80px)]",
			)}
			data-music-controls
		>
			<SkipButton direction="previous" compact={compact} disabled={!music.canPrevious} />
			<CtrlButton
				compact={compact}
				label={t(music.playing ? "music.pause" : "music.play")}
				onClick={() => void musicAction("toggle")}
			>
				<div className="grid place-items-center [&>*]:col-start-1 [&>*]:row-start-1">
					<AnimatePresence initial={false}>
						<motion.span
							key={music.playing ? "pause" : "play"}
							initial={reduce ? false : { scale: 0.82, opacity: 0 }}
							animate={{ scale: 1, opacity: 1 }}
							exit={reduce ? undefined : { scale: 0.82, opacity: 0 }}
							transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 31 }}
							aria-hidden="true"
						>
							<svg
								width={compact ? 21 : 35}
								height={compact ? 21 : 35}
								viewBox="0 0 24 24"
								fill="currentColor"
								aria-hidden="true"
							>
								{music.playing ? (
									<>
										<rect x="4" y="1" width="6.5" height="22" rx="1.4" />
										<rect x="13.5" y="1" width="6.5" height="22" rx="1.4" />
									</>
								) : (
									<path d="M6 4.2v15.6a1.2 1.2 0 0 0 1.8 1l12.6-7.8a1.2 1.2 0 0 0 0-2L7.8 3.2A1.2 1.2 0 0 0 6 4.2Z" />
								)}
							</svg>
						</motion.span>
					</AnimatePresence>
				</div>
			</CtrlButton>
			<SkipButton direction="next" compact={compact} disabled={!music.canNext} />
		</div>
	);
}

const SKIP_TRIANGLE = "M1.8 5.7v12.6a1 1 0 0 0 1.52.86l9.98-6.3a1.1 1.1 0 0 0 0-1.72l-9.98-6.3a1 1 0 0 0-1.52.86Z";

function SkipButton({
	direction,
	compact,
	disabled,
}: {
	direction: "previous" | "next";
	compact: boolean;
	disabled: boolean;
}) {
	const t = useT();
	const [press, setPress] = useState(0);
	const size = compact ? 17 : 28;
	return (
		<CtrlButton
			compact={compact}
			label={t(`marketplace.widgets.pluginExtras.musicStory.${direction}`)}
			disabled={disabled}
			onClick={() => {
				setPress((count) => count + 1);
				void musicAction(direction);
			}}
		>
			<svg key={press} width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
				<g transform={direction === "previous" ? "translate(24 0) scale(-1 1)" : undefined}>
					<g className={press ? "music-skip-feedback" : undefined}>
						<g className="music-skip-in" opacity="0">
							<path d={SKIP_TRIANGLE} transform="translate(-10 0)" />
						</g>
						<path className="music-skip-shift" d={SKIP_TRIANGLE} />
						<g className="music-skip-out">
							<path d={SKIP_TRIANGLE} transform="translate(10 0)" />
						</g>
					</g>
				</g>
			</svg>
		</CtrlButton>
	);
}

function CtrlButton({
	label,
	children,
	onClick,
	disabled,
	compact,
}: {
	label: string;
	children: ReactNode;
	onClick: () => void;
	disabled?: boolean;
	compact: boolean;
}) {
	return (
		<button
			type="button"
			aria-label={label}
			title={label}
			className={cn(
				"grid place-items-center rounded-full text-white outline-none hover:bg-white/8 focus-visible:ring-2 focus-visible:ring-white active:scale-95 disabled:pointer-events-none disabled:opacity-30 motion-safe:transition-[background,transform]",
				compact ? "size-9" : "size-12",
			)}
			data-no-drag
			disabled={disabled}
			onClick={(e) => {
				e.stopPropagation();
				onClick();
			}}
		>
			{children}
		</button>
	);
}
