import { motion } from "motion/react";
import type { ReactNode } from "react";
import { NavLink } from "react-router";
import { cn } from "../../core/cn";

/** Group heading in the sidebar. */
export function NavSection({ label }: { label: string }) {
	return (
		<span className="px-3 pt-3.5 pb-1 text-[10.5px] font-bold tracking-[0.06em] text-text-faint uppercase first:pt-1">
			{label}
		</span>
	);
}

export const navEntryClass =
	"relative flex h-9 shrink-0 cursor-pointer items-center gap-2.75 rounded-[9px] px-3 text-left text-[13.5px] font-[550] text-text-dim no-underline transition-colors duration-150 [-webkit-user-drag:none] hover:bg-white/3.5 hover:text-text focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent";

/** Sidebar entry; the pill slides to whichever one is active (`end: false` also matches sub-pages). */
export function NavItem({
	to,
	icon,
	label,
	off,
	end = true,
	active,
	compact,
}: {
	to: string;
	icon: ReactNode;
	label: string;
	off?: boolean;
	end?: boolean;
	active?: boolean;
	compact?: boolean;
}) {
	return (
		<NavLink
			to={to}
			end={end}
			className={({ isActive: navActive }) => {
				const current = active ?? navActive;
				return cn(
					navEntryClass,
					compact && "h-8 text-[12.5px]",
					current && "text-text",
				);
			}}
		>
			{({ isActive: navActive }) => {
				const current = active ?? navActive;
				return (
					<>
						{current && (
							<motion.span
								layoutId="nav-pill"
								className="absolute inset-0 rounded-[inherit] bg-white/7 shadow-[inset_0_0_0_1px_var(--hairline)] before:absolute before:inset-y-2.5 before:left-0 before:w-0.75 before:rounded-full before:bg-accent"
								transition={{ type: "spring", stiffness: 500, damping: 38 }}
							/>
						)}
						<span aria-hidden="true" className="relative grid w-4 shrink-0 place-items-center">{icon}</span>
						<span className={cn("relative truncate", off && "opacity-50")} title={compact ? label : undefined}>
							{label}
						</span>
					</>
				);
			}}
		</NavLink>
	);
}
