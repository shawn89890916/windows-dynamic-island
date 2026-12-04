import { ArrowDownUpIcon, SearchIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { button } from "../../components/ui/button";
import { Input } from "../../components/ui/form";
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
		<div className="relative min-w-0 flex-1">
			<SearchIcon
				aria-hidden
				size={15}
				className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-text-faint"
			/>
			<Input
				type="search"
				aria-label={label}
				placeholder={label}
				className="w-full pl-9"
				value={value}
				onChange={(event) => onChange(event.target.value)}
			/>
		</div>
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
