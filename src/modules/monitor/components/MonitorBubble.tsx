import { levelColor, type MonitorState } from "../types";

const R = 15;
const C = 2 * Math.PI * R;

/** Side bubble: a CPU ring with its percentage, and a memory dot. */
export function MonitorBubble({ state }: { state: MonitorState }) {
	const cpu = Math.max(0, Math.min(100, state.cpu ?? 0));
	const value = Math.round(cpu);
	const memory = state.memoryUsed != null && state.memoryTotal ? (state.memoryUsed / state.memoryTotal) * 100 : null;
	return (
		<svg className="pointer-events-none absolute inset-0 size-full" viewBox="0 0 38 38" aria-hidden>
			<g fill="none" strokeWidth="3">
				<circle cx="19" cy="19" r={R} className="stroke-white/12" />
				<circle
					cx="19"
					cy="19"
					r={R}
					transform="rotate(-90 19 19)"
					className="transition-[stroke-dasharray] duration-600 ease-[ease]"
					strokeLinecap={cpu ? "round" : "butt"}
					stroke={levelColor(cpu)}
					strokeDasharray={`${(cpu / 100) * C} ${C}`}
				/>
			</g>
			<text
				x="19"
				y="19"
				textAnchor="middle"
				textRendering="geometricPrecision"
				dominantBaseline="central"
				fill="currentColor"
				fontSize={value === 100 ? 10 : 11}
				className="font-bold tabular-nums"
			>
				{value}
			</text>
			{memory != null && (
				<circle cx="28.5" cy="28.5" r="4" fill={levelColor(memory)} stroke="var(--island)" strokeWidth="1.5" />
			)}
		</svg>
	);
}
