import { useRef } from "react";
import { command } from "../../core/bridge";
import { draggingFiles } from "../../core/island";
import { useAvailableCommunityPlugins } from "../../core/plugins/registry";
import { useFileDrop } from "../../core/useFileDrop";
import type { IslandController } from "../../core/useIslandController";
import { attachFiles } from "../../modules/ask/store";
import { addToShelf } from "../../modules/shelf/actions";

/**
 * Files dragged over the island: the shelf opens to take them, unless "Ask
 * Claude" is open (then they become attachments). The backend lets files in a
 * little around the island too, so it stays open meanwhile.
 */
export function useIslandFileDrop(ctl: IslandController) {
	const drop = useAvailableCommunityPlugins().find(
		(plugin) => plugin.manifest.id === "com.island.island-drop" && plugin.enabled && plugin.packageSha256,
	);
	const live = useRef(ctl);
	live.current = ctl;
	const asking = () => live.current.mode === "expanded" && live.current.tab === "ask";
	const destination = useRef<"ask" | "shelf" | "drop">("shelf");

	useFileDrop({
		onEnter: () => {
			draggingFiles.set(true);
			ctl.keepOpen(true, "files");
			const expanded = live.current.mode === "expanded";
			const tab = live.current.tab;
			destination.current = asking()
				? "ask"
				: drop &&
						((tab === drop.manifest.id && expanded) ||
							(drop.customSettings.defaultDrag !== false && !(expanded && tab === "shelf")))
					? "drop"
					: "shelf";
			if (destination.current === "ask") ctl.expand();
			else ctl.expand(destination.current === "drop" ? drop?.manifest.id : "shelf");
		},
		onLeave: () => {
			draggingFiles.set(false);
			ctl.keepOpen(false, "files");
		},
		onDrop: (paths) => {
			draggingFiles.set(false);
			ctl.keepOpen(false, "files");
			if (destination.current === "ask") {
				attachFiles(paths);
			} else if (destination.current === "drop" && drop) {
				void command("island_drop_action", { action: "claimDrop" }).catch((error) =>
					window.dispatchEvent(new CustomEvent("island-drop:local-error", { detail: String(error) })),
				);
				ctl.expand(drop.manifest.id);
			} else {
				addToShelf(paths);
				// Pointer still over the island: it stays open; otherwise a peek.
				ctl.peek("shelf");
			}
		},
	});
}
