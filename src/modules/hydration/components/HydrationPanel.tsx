import { DropletIcon } from "lucide-react";
import { useId } from "react";
import { useT } from "../../../core/i18n";
import { useNow } from "../../ai-agents/common/format";
import { HydrationReadout } from "./HydrationReadout";
import "./hydration-panel.css";

const button =
	"h-8 rounded-2xl px-3.25 text-[12px] font-bold transition-[filter,background] duration-150 hover:brightness-114";
const primary = `${button} bg-[#9bdcf2] text-[#092630]`;
const secondary = `${button} bg-white/9 text-text`;

function remainingLabel(deadline: number, now: number) {
	const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
	const hours = Math.floor(seconds / 3600);
	const minutes = Math.floor((seconds % 3600) / 60);
	const rest = String(seconds % 60).padStart(2, "0");
	return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${String(minutes).padStart(2, "0")}:${rest}`;
}

const dropOutline =
	"M7 13.5c0 2.76 2.24 5 5 5s5-2.24 5-5c0-2.7-2.2-4.7-3.6-6.3A13 13 0 0 1 12 5a13 13 0 0 1-1.4 2.2C9.2 8.8 7 10.8 7 13.5Z";

function HydrationDueIcon() {
	const clipId = useId();

	return (
		<svg className="hydration-icon" viewBox="0 0 24 24" width="25" height="25" aria-hidden="true">
			<defs>
				<clipPath id={clipId}>
					<path d={dropOutline} />
				</clipPath>
			</defs>
			<g clipPath={`url(#${clipId})`}>
				<g className="hydration-wave">
					<path d="M4 11.2c3.2-1.35 5.8-1.35 8 0 2.2 1.35 4.8 1.35 8 0V21H4Z" fill="currentColor" fillOpacity=".8" />
				</g>
				<path
					className="hydration-droplet"
					d="M12 8.7c-.55.9-1.15 1.3-1.15 2.04a1.15 1.15 0 1 0 2.3 0c0-.74-.6-1.14-1.15-2.04Z"
					fill="currentColor"
				/>
			</g>
			<path d={dropOutline} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
		</svg>
	);
}

export function HydrationPanel({
	deadline,
	pausedRemaining,
	due,
	onConfirm,
	onSnooze,
	onStart,
	onResume,
	onPause,
}: {
	deadline: number | null;
	pausedRemaining: number | null;
	due: boolean;
	onConfirm: () => void;
	onSnooze: () => void;
	onStart: () => void;
	onResume: () => void;
	onPause: () => void;
}) {
	const t = useT();
	const now = useNow(1000, !!deadline && !due);
	const running = !!deadline && !due;
	const paused = pausedRemaining !== null;
	const pausedLabel = pausedRemaining === null ? null : remainingLabel(Date.now() + pausedRemaining, Date.now());

	const value = running ? remainingLabel(deadline, now) : pausedLabel;
	const dueClock = deadline === null ? "00:00" : remainingLabel(deadline, now);

	return (
		<div
			className="hydration-panel h-full"
			data-panel-fill
			data-due={due || undefined}
			onClick={(e) => e.stopPropagation()}
		>
			<div className="hydration-layout">
				{!due && <DropletIcon className="hydration-icon" size={25} aria-hidden="true" />}
				<div className="hydration-display">
					{due ? (
						<div className="hydration-due-line">
							<HydrationDueIcon />
							<strong className="hydration-due">{t("hydration.titleDue")}</strong>
							<span className="hydration-due-clock" data-hydration-countdown={dueClock}>
								{dueClock}
							</span>
						</div>
					) : value !== null ? (
						<HydrationReadout value={value} hint={t(paused ? "hydration.paused" : "hydration.next")} />
					) : (
						<strong className="hydration-idle">{t("hydration.title")}</strong>
					)}
				</div>
				<div className="hydration-actions">
					{due ? (
						<>
							<button type="button" className={primary} onClick={() => onConfirm()}>
								{t("hydration.confirm")}
							</button>
							<button
								type="button"
								className="hydration-snooze h-6 min-w-10 rounded-md px-2 text-[11px] font-semibold text-text-dim transition-colors hover:text-text focus-visible:outline-2 focus-visible:outline-offset-1"
								onClick={() => onSnooze()}
							>
								{t("hydration.snooze.action")}
							</button>
						</>
					) : running ? (
						<button type="button" className={secondary} onClick={() => onPause()}>
							{t("hydration.pause")}
						</button>
					) : paused ? (
						<>
							<button type="button" className={secondary} onClick={() => onStart()}>
								{t("hydration.reset")}
							</button>
							<button type="button" className={primary} onClick={() => onResume()}>
								{t("hydration.resume")}
							</button>
						</>
					) : (
						<button type="button" className={primary} onClick={() => onStart()}>
							{t("hydration.start")}
						</button>
					)}
				</div>
			</div>
		</div>
	);
}
