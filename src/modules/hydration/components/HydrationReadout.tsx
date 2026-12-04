import { useId, useLayoutEffect, useRef, useState } from "react";

const INK_STYLE = "700 70px";
const INK_FAMILY = '"Cascadia Mono", Consolas, ui-monospace, monospace';
const HINT_STYLE = "550 12px";
const INK_TRACKING = "-1.4px";
const BASELINE = 71;
const HINT_BASELINE = 70;

/** Cut the lower-right ink out of the countdown, keeping the hint inside its original right edge. */
export function HydrationReadout({ value, hint }: { value: string; hint: string }) {
	const id = useId();
	// Same-shaped times must not change the SVG, cutout or hint position.
	const template = value.replace(/\d/g, "8");
	const svg = useRef<SVGSVGElement>(null);
	const [shape, setShape] = useState<{ width: number; right: number; left: number; top: number } | null>(null);
	useLayoutEffect(() => {
		const el = svg.current;
		if (!el) return;
		let active = true;
		const canvas = document.createElement("canvas").getContext("2d");
		if (!canvas) return;
		const measure = () => {
			if (!active) return;
			const family = getComputedStyle(el).fontFamily;
			canvas.font = `${INK_STYLE} ${INK_FAMILY}`;
			canvas.letterSpacing = INK_TRACKING;
			canvas.textAlign = "left";
			const digits = canvas.measureText(template);
			canvas.font = `${HINT_STYLE} ${family}`;
			canvas.letterSpacing = "0px";
			canvas.textAlign = "right";
			const label = canvas.measureText(hint);
			const width = Math.ceil(Math.max(digits.width, digits.actualBoundingBoxRight) + 4);
			const right = digits.actualBoundingBoxRight - label.actualBoundingBoxRight;
			const left = right - label.actualBoundingBoxLeft - 2;
			const top = HINT_BASELINE - label.actualBoundingBoxAscent - 1.5;
			setShape(left > 0 && top >= 52 ? { width, right, left, top } : null);
		};
		measure();
		void document.fonts.ready.then(measure);
		return () => {
			active = false;
		};
	}, [template, hint]);

	const width = shape?.width ?? value.length * 39;
	return (
		<svg
			ref={svg}
			className="hydration-readout"
			viewBox={`0 0 ${width} 86`}
			role="img"
			aria-label={`${hint}: ${value}`}
			data-hydration-countdown={value}
			style={{ width }}
		>
			{shape && (
				<defs>
					<clipPath id={id}>
						<path d={`M0 0H${width}V${shape.top}H${shape.left}V86H0Z`} />
					</clipPath>
				</defs>
			)}
			<text
				x="0"
				y={BASELINE}
				clipPath={shape ? `url(#${id})` : undefined}
				style={{
					fontFamily: INK_FAMILY,
					fontSize: 70,
					fontWeight: 700,
					letterSpacing: INK_TRACKING,
					fontVariantNumeric: "tabular-nums",
				}}
			>
				{value}
			</text>
			{shape && (
				<text className="hydration-hint" x={shape.right} y={HINT_BASELINE} textAnchor="end">
					{hint}
				</text>
			)}
		</svg>
	);
}
