import { useEffect, useId, useRef, useState } from "react";
import { isTauri, openExternal } from "../../../core/bridge";
import { cn } from "../../../core/cn";
import { useLocale } from "../../../core/i18n";
import type { MusicState } from "../hooks/useMusic";
import { VolumeSliders } from "./VolumeSliders";

/** This is Windows output, not a promise of AirPlay or per-app routing. */
export function PlaybackOutput({ music, compact = false }: { music: MusicState; compact?: boolean }) {
	const locale = useLocale();
	const zh = locale.toLowerCase().startsWith("zh");
	const label = zh ? "播放输出" : "Playback output";
	const [open, setOpen] = useState(false);
	const root = useRef<HTMLDivElement>(null);
	const trigger = useRef<HTMLButtonElement>(null);
	const panelId = useId();
	const hasVolumes = Boolean(music.appVolume || music.volume);

	useEffect(() => {
		if (!open) return;
		const outside = (event: PointerEvent) => {
			if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
		};
		document.addEventListener("pointerdown", outside);
		return () => document.removeEventListener("pointerdown", outside);
	}, [open]);

	if (!hasVolumes && !isTauri) return null;
	return (
		<div
			ref={root}
			className="absolute right-0 z-10 flex items-center"
			data-music-output
			data-no-drag
			onKeyDown={(event) => {
				if (!open || event.key !== "Escape") return;
				event.preventDefault();
				event.stopPropagation();
				setOpen(false);
				trigger.current?.focus();
			}}
		>
			<button
				ref={trigger}
				type="button"
				aria-label={label}
				title={label}
				aria-expanded={open}
				aria-controls={open ? panelId : undefined}
				className={cn(
					"grid place-items-center rounded-full text-white outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white",
					compact
						? "size-7 opacity-0 group-hover/transport:opacity-75 focus-visible:opacity-100 aria-expanded:opacity-100"
						: "size-10.5 transition-colors",
				)}
				onClick={(event) => {
					event.stopPropagation();
					setOpen((value) => !value);
				}}
			>
				<svg width={compact ? 15 : 26} height={compact ? 15 : 26} viewBox="0 0 24 24" fill="none" aria-hidden="true">
					<path
						d="M4.2 17.4a10 10 0 1 1 15.6 0M6.7 15.5a7 7 0 1 1 10.6 0M9 13.6a4 4 0 1 1 6 0"
						stroke="currentColor"
						strokeWidth="1.5"
						strokeLinecap="round"
					/>
					<path d="M12 15.2 6.5 22.5h11Z" fill="currentColor" />
				</svg>
			</button>
			{open && (
				<fieldset
					id={panelId}
					aria-label={label}
					data-scroll={compact || undefined}
					onWheel={compact ? (event) => event.stopPropagation() : undefined}
					className={cn(
						"absolute right-0 bottom-full z-20 mb-1.5 grid w-46 gap-1.5 rounded-[var(--island-inset-radius,12px)] bg-[#17171b] p-2 text-white shadow-[0_4px_18px_#0009] ring-1 ring-white/15",
						compact && "max-h-[var(--music-menu-height,66px)] overflow-y-auto overscroll-contain",
					)}
				>
					<VolumeSliders music={music} />
					{isTauri && (
						<button
							type="button"
							className="rounded-md px-2 py-1.5 text-left text-xs text-white outline-none hover:bg-white/12 focus-visible:ring-2 focus-visible:ring-white"
							onClick={(event) => {
								event.stopPropagation();
								setOpen(false);
								trigger.current?.focus();
								void openExternal("ms-settings:sound");
							}}
						>
							{zh ? "Windows 声音设置" : "Windows sound settings"}
						</button>
					)}
				</fieldset>
			)}
		</div>
	);
}
