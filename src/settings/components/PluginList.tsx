import { ArrowDownUpIcon, SearchIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { button } from "../../components/ui/button";
import { useT } from "../../core/i18n";

export function PluginSearch({
	label,
	value,
	onChange,
}: {
	label: string;
	value: string;
	onChange: (value: string) => void;
}) {
	return (
		<label className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-[10px] bg-white/8 px-3 shadow-[inset_0_0_0_1px_var(--hairline)] focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-[#d97757]">
			<SearchIcon aria-hidden size={15} className="shrink-0 text-text-faint" />
			<input
				type="search"
				aria-label={label}
				placeholder={label}
				className="h-full min-w-0 flex-1 bg-transparent text-[13px] text-text outline-none placeholder:text-text-faint"
				value={value}
				onChange={(event) => onChange(event.target.value)}
			/>
		</label>
	);
}

export function PluginOrderLink({ community }: { community?: boolean }) {
	const t = useT();
	return (
		<Link className={button()} to={community ? "/modules/order?from=community" : "/modules/order"}>
			<ArrowDownUpIcon aria-hidden size={14} />
			{t("pluginSettings.order")}
		</Link>
	);
}

export function PluginListRow({ icon, label, children }: { icon: ReactNode; label: ReactNode; children: ReactNode }) {
	return (
		<li data-row className="@container py-3">
			<div className="grid min-h-7 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5">
				<span className="col-start-1 row-start-1 grid size-6 place-items-center text-text-dim">{icon}</span>
				<div className="col-start-2 row-start-1 min-w-0 text-[14px] font-[550] wrap-anywhere">{label}</div>
				<div className="col-start-3 row-start-1 flex max-w-full flex-wrap items-center justify-end gap-1.5 @max-[24rem]:col-span-2 @max-[24rem]:col-start-2 @max-[24rem]:row-start-2">
					{children}
				</div>
			</div>
		</li>
	);
}
