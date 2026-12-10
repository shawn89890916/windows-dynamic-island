import type { ReactNode } from "react";

/** Shared app icon slot for navigation, the launcher, and detached activities. */
export function IslandIcon({ children }: { children: ReactNode }) {
	return (
		<span className="island-app-icon" aria-hidden="true">
			{children}
		</span>
	);
}
