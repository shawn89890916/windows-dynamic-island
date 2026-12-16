import { useEffect, useState } from "react";
import { Row } from "../../components/ui/card";
import { NumberField } from "../../components/ui/form";
import { useT } from "../../core/i18n";
import { type NumberSettingDef, setSetting } from "../../core/settings";

export function NumberSettingRow({
	def,
	value,
	unit,
	disabled,
	onCommit = (value) => setSetting(def, value),
}: {
	def: NumberSettingDef;
	value: number;
	unit: string;
	disabled?: boolean;
	onCommit?: (value: number) => void;
}) {
	const t = useT();
	const [draft, setDraft] = useState(String(value));
	useEffect(() => setDraft(String(value)), [value]);
	const commit = () => {
		const n = Number.parseFloat(draft);
		if (!Number.isFinite(n) || n < def.min || (def.max !== undefined && n > def.max)) {
			setDraft(String(value));
			return;
		}
		const step = def.step ?? 1;
		const next = Number((Math.round(n / step) * step).toFixed(2));
		setDraft(String(next));
		if (next !== value) onCommit(next);
	};

	return (
		<Row as="label" label={t(def.label)} disabled={disabled}>
			<NumberField
				unit={unit}
				min={def.min}
				max={def.max}
				step={def.step ?? 1}
				value={draft}
				disabled={disabled}
				onChange={(e) => setDraft(e.target.value)}
				onBlur={commit}
				onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
			/>
		</Row>
	);
}
