import { CheckIcon, ChevronDownIcon, RadioIcon } from "lucide-react";
import { type ComponentType, type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { useT } from "../../../../core/i18n";
import { useIsland } from "../../../../core/island";
import type { ProviderChoice } from "../selection";

interface Choice<T extends string> extends ProviderChoice<T> {
	name: string;
	color: string;
	Icon: ComponentType<{ size: number }>;
}

export function AgentPicker<T extends string>({
	options,
	selected,
	preference,
	choose,
}: {
	options: Choice<T>[];
	selected: T;
	preference: string;
	choose: (id: T | "auto") => void;
}) {
	const t = useT();
	const { keepOpen } = useIsland();
	const [open, setOpen] = useState(false);
	const button = useRef<HTMLButtonElement>(null);
	const root = useRef<HTMLDivElement>(null);
	const menuId = useId();
	const current = options.find(({ id }) => id === selected) ?? options[0];

	useEffect(() => {
		if (!open) return;
		keepOpen(true, "agent-picker");
		const closeOutside = (event: PointerEvent) => {
			if (!root.current?.contains(event.target as Node)) setOpen(false);
		};
		document.addEventListener("pointerdown", closeOutside);
		return () => {
			document.removeEventListener("pointerdown", closeOutside);
			keepOpen(false, "agent-picker");
		};
	}, [open, keepOpen]);

	const select = (value: T | "auto") => {
		choose(value);
		setOpen(false);
		button.current?.focus();
	};
	const handleKeys = (event: KeyboardEvent) => {
		if (event.key === "Escape" && open) {
			event.stopPropagation();
			event.preventDefault();
			setOpen(false);
			button.current?.focus();
		}
		if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
		event.preventDefault();
		if (!open) {
			setOpen(true);
			window.requestAnimationFrame(() => root.current?.querySelector<HTMLElement>('[role="menuitemradio"]')?.focus());
			return;
		}
		const items = Array.from(root.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? []);
		if (!items.length) return;
		const index = items.indexOf(document.activeElement as HTMLElement);
		items[(index + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
	};
	const itemClass =
		"flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-[11px] font-medium hover:bg-white/10 focus-visible:bg-white/10";
	return (
		<div ref={root} className="relative min-w-0" onKeyDown={handleKeys} data-no-drag>
			<button
				type="button"
				ref={button}
				aria-label={t("pluginQuality.providerPicker")}
				title={`${t("pluginQuality.providerPicker")} · ${current.name}`}
				aria-haspopup="menu"
				aria-expanded={open}
				aria-controls={open ? menuId : undefined}
				onClick={() => setOpen(!open)}
				className="flex h-7 max-w-full items-center gap-1.5 rounded-full bg-white/8 px-2 text-[11px] font-semibold hover:bg-white/14"
			>
				<span className="flex shrink-0" style={{ color: current.color }}>
					<current.Icon size={14} />
				</span>
				<span className="min-w-0 truncate">{current.name}</span>
				<ChevronDownIcon size={12} className="shrink-0 text-text-dim" />
			</button>
			{open && (
				<div
					id={menuId}
					role="menu"
					aria-label={t("pluginQuality.providerPicker")}
					className="absolute left-0 top-full z-30 mt-1 w-max min-w-44 max-w-[230px] rounded-xl border border-white/12 bg-[#18191c] p-1 shadow-lg"
				>
					<button
						type="button"
						role="menuitemradio"
						aria-checked={preference === "auto"}
						className={itemClass}
						onClick={() => select("auto")}
					>
						<RadioIcon size={13} className="shrink-0 text-text-dim" />
						<span className="flex-1">{t("pluginQuality.providerAuto")}</span>
						{preference === "auto" && <CheckIcon size={12} />}
					</button>
					{options.map(({ id, name, color, Icon, snapshot }) => (
						<button
							type="button"
							key={id}
							role="menuitemradio"
							aria-checked={id === preference}
							className={itemClass}
							onClick={() => select(id)}
						>
							<span className="flex shrink-0" style={{ color }}>
								<Icon size={13} />
							</span>
							<span className="flex-1">{name}</span>
							{(snapshot.running ||
								snapshot.sessions.some(({ status }) => status === "working" || status === "waiting")) && (
								<span
									className="size-1.5 shrink-0 rounded-full bg-emerald-400"
									title={t("pluginQuality.providerRunning")}
								/>
							)}
							{id === selected && <CheckIcon size={12} />}
						</button>
					))}
				</div>
			)}
		</div>
	);
}
