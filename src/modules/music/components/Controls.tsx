import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";
import { useT } from "../../../core/i18n";
import { type MusicState, musicAction } from "../hooks/useMusic";

export function Controls({ music }: { music: MusicState }) {
	const t = useT();
	const reduce = useReducedMotion();
	return (
		<div
			className="grid w-43 max-w-[calc(100%_-_90px)] grid-cols-3 items-center justify-items-center"
			data-music-controls
		>
			<CtrlButton
				label={t("marketplace.widgets.pluginExtras.musicStory.previous")}
				disabled={!music.canPrevious}
				onClick={() => void musicAction("previous")}
			>
				<TrackSkip previous />
			</CtrlButton>
			<CtrlButton label={t(music.playing ? "music.pause" : "music.play")} onClick={() => void musicAction("toggle")}>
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
							<svg width="31" height="31" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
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
			<CtrlButton
				label={t("marketplace.widgets.pluginExtras.musicStory.next")}
				disabled={!music.canNext}
				onClick={() => void musicAction("next")}
			>
				<TrackSkip />
			</CtrlButton>
		</div>
	);
}

function TrackSkip({ previous = false }: { previous?: boolean }) {
	return (
		<svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
			<path
				transform={previous ? "translate(24 0) scale(-1 1)" : undefined}
				d="M1.8 5.7v12.6a1 1 0 0 0 1.52.86l9.98-6.3a1.1 1.1 0 0 0 0-1.72l-9.98-6.3a1 1 0 0 0-1.52.86Zm10 0v12.6a1 1 0 0 0 1.52.86l9.98-6.3a1.1 1.1 0 0 0 0-1.72l-9.98-6.3a1 1 0 0 0-1.52.86Z"
			/>
		</svg>
	);
}

function CtrlButton({
	label,
	children,
	onClick,
	disabled,
}: {
	label: string;
	children: ReactNode;
	onClick: () => void;
	disabled?: boolean;
}) {
	return (
		<button
			type="button"
			aria-label={label}
			title={label}
			className="grid size-11 place-items-center rounded-full text-white outline-none hover:bg-white/8 focus-visible:ring-2 focus-visible:ring-white active:scale-95 disabled:pointer-events-none disabled:opacity-30 motion-safe:transition-[background,transform]"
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
