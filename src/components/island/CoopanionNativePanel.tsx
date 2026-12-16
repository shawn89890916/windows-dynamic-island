import { ArrowDownRight, ArrowUpLeft, Eye, RotateCw, Settings2 } from "lucide-react";
import { useRef } from "react";
import { useT } from "../../core/i18n";
import { nativePetControls, type PanelPet } from "../../core/plugins/widgets/nativePetControls";

type PanelAction = "dock" | "release" | "dress" | "hide" | "show" | "retry";
type Props = {
	pet: PanelPet | null;
	request: (action: PanelAction) => void;
	openSettings: () => void;
};

const primaryActions = {
	dock: [ArrowUpLeft, "petDock"],
	release: [ArrowDownRight, "petRelease"],
	retry: [RotateCw, "petReconnect"],
	show: [Eye, "petShow"],
} as const;
const button =
	"inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white motion-reduce:transition-none";
const secondary = `${button} bg-white/10 text-white/90 hover:bg-white/20 active:bg-white/25`;

export function CoopanionNativePanel({ pet, request, openSettings }: Props) {
	const t = useT();
	const { state, action } = nativePetControls(pet);
	const [Icon, label] = action ? primaryActions[action] : [null, null];
	const visible = action === "release" || action === "dock";
	// A quick second tap on a button whose meaning just flipped must not undo the first.
	const nextTap = useRef(0);
	function perform(fn: () => void) {
		const now = performance.now();
		if (now < nextTap.current) return;
		nextTap.current = now + 350;
		fn();
	}
	return (
		<div
			data-panel-fill
			data-pet-native-panel
			className="flex h-full min-h-0 w-full flex-col overflow-y-auto text-white"
		>
			<div className="my-auto flex flex-col items-center gap-2 px-1 py-1">
				<div role="status" className="text-center text-[13px] font-medium leading-4 text-white/75">
					{t(`pluginSettings.${state}`)}
				</div>
				<div className="flex max-w-full flex-wrap items-center justify-center gap-1.5">
					{action && Icon && label && (
						<button
							type="button"
							data-no-drag
							onClick={() => perform(() => request(action))}
							className={`${button} bg-white text-black hover:bg-white/90 active:bg-white/80`}
						>
							<Icon size={15} aria-hidden />
							{t(`pluginSettings.${label}`)}
						</button>
					)}
					{visible && (
						<>
							<button type="button" data-no-drag className={secondary} onClick={() => perform(() => request("dress"))}>
								{t("pluginSettings.petWardrobe")}
							</button>
							<button type="button" data-no-drag className={secondary} onClick={() => perform(() => request("hide"))}>
								{t("pluginSettings.petHide")}
							</button>
						</>
					)}
					<button
						type="button"
						data-no-drag
						className={`${secondary} px-0`}
						onClick={() => perform(openSettings)}
						aria-label={t("pluginSettings.petManage")}
						title={t("pluginSettings.petManage")}
					>
						<Settings2 size={17} aria-hidden />
					</button>
				</div>
			</div>
		</div>
	);
}
