import { useLayoutEffect } from "react";
import { useIsland } from "../../island";

export function usePanelSummary(moduleId: string, summary: boolean) {
	const { setPanelSummary } = useIsland();
	useLayoutEffect(() => {
		setPanelSummary?.(moduleId, summary);
		return () => setPanelSummary?.(moduleId, undefined);
	}, [moduleId, setPanelSummary, summary]);
}
