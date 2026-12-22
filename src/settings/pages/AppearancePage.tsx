import { Block, Card, Desc, Row } from "../../components/ui/card";
import { Segmented } from "../../components/ui/form";
import { BORDER_PRESETS, borderColors, PALETTE, swatchBackground, THICKNESSES } from "../../core/appearance";
import { cn } from "../../core/cn";
import { useT } from "../../core/i18n";
import { macAppearanceEnabled } from "../../core/plugins/appearancePlugin";
import { useAvailableCommunityPlugins } from "../../core/plugins/registry";
import {
	appearanceSettings,
	displayIslandSizePercent,
	floatingPosition,
	ISLAND_HIDDEN_KEY,
	type IslandStyle,
	islandSizeSettings,
	type NumberSettingDef,
	panelWidthSetting,
	positionSettings,
	readHorizontalOffset,
	readIslandSize,
	readNumberSetting,
	readPanelWidth,
	readSetting,
	saveSetting,
	setSetting,
	storeIslandSizePercent,
	usesFixedRestingHeight,
	windowsExpandedScaleSetting,
} from "../../core/settings";
import { Title } from "../components/Heading";
import { NumberSettingRow } from "../components/NumberSettingRow";
import { Toggle, ToggleRow } from "../components/Toggle";
import { ModuleSizeEntry } from "./ModuleSizesPage";

const sizeStyles = ["windows", "dynamic"] as const;
const sizeModes = ["idle", "collapsed", "expanded"] as const;

const STYLES: {
	id: IslandStyle;
	name: "appearance.style.dynamic" | "appearance.style.windows";
}[] = [
	{ id: "dynamic", name: "appearance.style.dynamic" },
	{ id: "windows", name: "appearance.style.windows" },
];

/** Look of the island: the visual style and, for Windows Island, its rim. */
export function AppearancePage({ values }: { values: Record<string, unknown> }) {
	const t = useT();
	const style = readSetting(values, appearanceSettings.style);
	const border = readSetting(values, appearanceSettings.border);
	const custom = readSetting(values, appearanceSettings.customColors);
	const thickness = readSetting(values, appearanceSettings.thickness);
	const rim = borderColors(border, custom);
	const position = floatingPosition(values);
	const windows = style === "windows";
	const macCompact = macAppearanceEnabled(useAvailableCommunityPlugins());
	const floating = windows && !macCompact;
	const horizontal = floating ? position : readHorizontalOffset(values);
	const hidden = values[ISLAND_HIDDEN_KEY] === true;

	return (
		<>
			<Title>{t("appearance.title")}</Title>
			<Card heading={t("appearance.style.label")} collapsible>
				<Row label={t("appearance.style.label")} className="flex-wrap gap-y-2">
					<Segmented
						className="max-w-full flex-wrap"
						options={STYLES.map((option) => ({ value: option.id, label: t(option.name) }))}
						value={style}
						onChange={(value) => setSetting(appearanceSettings.style, value)}
					/>
				</Row>
			</Card>

			<ModuleSizeEntry values={values} />
			<Card heading={t(positionSettings.horizontalOffset.label)} collapsible>
				{floating && (
					<Block>
						<fieldset className="grid min-w-0 grid-cols-3 gap-2">
							<legend className="mb-2 text-sm font-medium text-text">{t("appearance.position.label")}</legend>
							{(["left", "center", "right"] as const).map((side, index) => (
								<button
									key={side}
									type="button"
									data-position-preset={side}
									aria-pressed={position === side}
									onClick={() => setSetting(positionSettings.floating, side)}
									className="flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl bg-current/5 px-1 py-2 text-xs text-text-dim transition-colors hover:text-text focus-visible:outline-accent aria-pressed:bg-accent/10 aria-pressed:text-accent aria-pressed:ring-1 aria-pressed:ring-accent/60"
								>
									<svg aria-hidden="true" width="58" height="34" viewBox="0 0 58 34" className="max-w-full" fill="none">
										<rect
											x="1"
											y="1"
											width="56"
											height="32"
											rx="5"
											stroke="currentColor"
											strokeWidth="1.5"
											opacity=".65"
										/>
										<rect x={5 + index * 16} y="5" width="16" height="5" rx="2.5" fill="currentColor" />
									</svg>
									{t(`appearance.position.${side}`)}
								</button>
							))}
						</fieldset>
					</Block>
				)}
				<NumberSettingRow
					def={positionSettings.horizontalOffset}
					value={typeof horizontal === "number" ? horizontal : 0}
					unit="px"
					onCommit={(value) =>
						setSetting(floating ? positionSettings.floating.key : positionSettings.horizontalOffset.key, value)
					}
				/>
				<ToggleRow def={positionSettings.returnToCenter} value={readSetting(values, positionSettings.returnToCenter)} />
				<NumberSettingRow
					def={positionSettings.returnDelay}
					value={readNumberSetting(values, positionSettings.returnDelay)}
					unit="s"
					disabled={!readSetting(values, positionSettings.returnToCenter)}
				/>
			</Card>

			<Card heading={t("appearance.border.label")} collapsible>
				<Block>
					<Row label={t("appearance.border.label")}>
						<span className="text-[13px] text-text-dim">
							{border === "custom"
								? t("appearance.preset.custom")
								: t(BORDER_PRESETS.find((p) => p.id === border)?.name ?? "appearance.preset.none")}
						</span>
					</Row>
					<div className="flex flex-wrap gap-1.5">
						{BORDER_PRESETS.map((p) => (
							<Swatch
								key={p.id}
								fill={swatchBackground(p.colors)}
								outlined={!p.colors.length}
								title={t(p.name)}
								selected={border === p.id}
								onPick={() => setSetting(appearanceSettings.border, p.id)}
							/>
						))}
						<Swatch
							fill={swatchBackground(custom)}
							title={t("appearance.preset.custom")}
							selected={border === "custom"}
							onPick={() => setSetting(appearanceSettings.border, "custom")}
							edit
						/>
					</div>
					{border === "custom" &&
						[0, 1].map((index) => (
							<div key={index} className="flex flex-col gap-1">
								<Desc>{t(index ? "appearance.custom.end" : "appearance.custom.start")}</Desc>
								<div className="flex flex-wrap gap-1.5">
									{PALETTE.map((color) => (
										<Swatch
											key={color}
											small
											fill={color}
											title={color}
											selected={custom[index]?.toLowerCase() === color.toLowerCase()}
											onPick={() => {
												const next = [custom[0] ?? PALETTE[7], custom[1] ?? PALETTE[4]];
												next[index] = color;
												setSetting(appearanceSettings.customColors, next);
											}}
										/>
									))}
									<input
										type="color"
										aria-label={t(index ? "appearance.custom.end" : "appearance.custom.start")}
										value={custom[index] ?? (index ? PALETTE[4] : PALETTE[7])}
										title={t(index ? "appearance.custom.end" : "appearance.custom.start")}
										className="size-8 cursor-pointer rounded-full border border-white/10 bg-transparent p-0.5"
										onChange={(event) => {
											const next = [custom[0] ?? PALETTE[7], custom[1] ?? PALETTE[4]];
											next[index] = event.target.value;
											setSetting(appearanceSettings.customColors, next);
										}}
									/>
								</div>
							</div>
						))}
				</Block>

				<Row
					label={t("appearance.thickness.label")}
					disabled={!rim.length}
					className="flex-wrap gap-x-4 gap-y-2 [&>span:first-child]:flex-[1_1_16rem]"
				>
					<Segmented
						className="max-w-full flex-wrap"
						options={THICKNESSES.map((n) => ({ value: n, label: t(`appearance.thickness.${n}`) }))}
						value={thickness}
						disabled={!rim.length}
						onChange={(n) => setSetting(appearanceSettings.thickness, n)}
					/>
				</Row>
				<ToggleRow def={appearanceSettings.animate} value={readSetting(values, appearanceSettings.animate)} />
				<ToggleRow
					def={appearanceSettings.rimExpandedOnly}
					value={readSetting(values, appearanceSettings.rimExpandedOnly)}
					disabled={!rim.length}
				/>
				<ToggleRow
					def={appearanceSettings.compactRim}
					value={readSetting(values, appearanceSettings.compactRim)}
					disabled={!windows || !rim.length || readSetting(values, appearanceSettings.rimExpandedOnly)}
				/>
				<ToggleRow def={appearanceSettings.idleClock} value={readSetting(values, appearanceSettings.idleClock)} />
			</Card>

			<Card heading={t("appearance.hide.label")} collapsible>
				<Row as="label" label={t("appearance.hide.label")}>
					<Toggle checked={hidden} onChange={(v) => setSetting(ISLAND_HIDDEN_KEY, v)} />
				</Row>
			</Card>

			<Card heading={t("settings.advanced")} collapsible defaultOpen={false}>
				<NumberSettingRow def={panelWidthSetting} value={readPanelWidth(values)} unit="px" />
				{sizeStyles.map((sizeStyle) => (
					<section key={sizeStyle} aria-labelledby={`island-size-${sizeStyle}`} className="border-t border-hairline">
						<h2 id={`island-size-${sizeStyle}`} className="pt-4 text-sm font-semibold">
							{t(sizeStyle === "windows" ? "appearance.style.windows" : "appearance.style.dynamic")}
						</h2>
						{sizeModes.map((mode) => {
							const defs = islandSizeSettings(sizeStyle, mode);
							const size = readIslandSize(values, sizeStyle, mode);
							return (
								<div
									key={mode}
									className="border-b border-hairline last:border-b-0 [&>[data-row]+[data-row]]:border-t [&>[data-row]+[data-row]]:border-hairline"
								>
									{mode !== "expanded" && <SizeRow def={defs.width} stored={size.width} />}
									{!usesFixedRestingHeight(sizeStyle, mode) && <SizeRow def={defs.height} stored={size.height} />}
								</div>
							);
						})}
					</section>
				))}
				<div className="flex justify-end border-t border-hairline py-3">
					<button
						type="button"
						className="rounded-lg bg-[var(--settings-control)] px-3 py-2 text-sm text-text-dim hover:text-text"
						onClick={resetIslandSizes}
					>
						{t("settings.restoreIslandSizes")}
					</button>
				</div>
			</Card>
		</>
	);
}

async function resetIslandSizes() {
	await saveSetting(panelWidthSetting, panelWidthSetting.default);
	await saveSetting(windowsExpandedScaleSetting, windowsExpandedScaleSetting.default);
	for (const style of sizeStyles) {
		for (const mode of sizeModes) {
			const { width, height } = islandSizeSettings(style, mode);
			await saveSetting(width, width.default);
			if (!usesFixedRestingHeight(style, mode)) await saveSetting(height, height.default);
		}
	}
}

function SizeRow({ def, stored }: { def: NumberSettingDef; stored: number }) {
	return (
		<NumberSettingRow
			def={{ ...def, min: displayIslandSizePercent(def, def.min), step: 0.01 }}
			value={displayIslandSizePercent(def, stored)}
			unit="%"
			onCommit={(percent) => setSetting(def, storeIslandSizePercent(def, percent))}
		/>
	);
}

function Swatch({
	fill,
	title,
	selected,
	onPick,
	outlined,
	small,
	edit,
}: {
	fill: string;
	title: string;
	selected: boolean;
	onPick: () => void;
	outlined?: boolean;
	small?: boolean;
	edit?: boolean;
}) {
	return (
		<button
			type="button"
			className={cn(
				"grid size-8 place-items-center rounded-full shadow-[inset_0_0_0_2px_transparent] transition-shadow duration-150 hover:shadow-[inset_0_0_0_2px_rgba(255,255,255,0.35)]",
				small && "size-6",
				selected && "shadow-[inset_0_0_0_2px_#fff] hover:shadow-[inset_0_0_0_2px_#fff]",
			)}
			title={title}
			aria-pressed={selected}
			onClick={onPick}
		>
			<span
				className={cn(
					"grid size-[calc(100%-8px)] place-items-center rounded-full text-[11px] text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.6)]",
					outlined && "shadow-[inset_0_0_0_1px_rgba(255,255,255,0.35)]",
				)}
				style={{ background: fill }}
			>
				{edit && "✎"}
			</span>
		</button>
	);
}
