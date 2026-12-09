import { useId, useLayoutEffect, useRef, useState } from "react";

const INK_SIZE = 70;
const INK_WEIGHT = 700;
const INK_FAMILY = '"Cascadia Mono", Consolas, ui-monospace, monospace';
const ROUND_DIGIT_FAMILY = '"Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif';
const HINT_STYLE = "550 12px";
const INK_TRACKING = "-1.4px";
const BASELINE = 71;
const HINT_BASELINE = 70;
const VIEWBOX_HEIGHT = 86;

export function fitHydrationReadout(width: number, availableWidth: number, availableHeight: number) {
	const widthScale = availableWidth > 0 ? availableWidth / width : 1;
	const heightScale = availableHeight > 0 ? availableHeight / VIEWBOX_HEIGHT : 1;
	const scale = Math.min(1, widthScale, heightScale);
	return { width: width * scale, height: VIEWBOX_HEIGHT * scale };
}

/** Cut the lower-right ink out of the countdown, keeping the hint inside its original right edge. */
export function HydrationReadout({
	value,
	hint,
	layout = "inset",
}: {
	value: string;
	hint: string;
	layout?: "inset" | "stacked";
}) {
	const id = useId();
	const stacked = layout === "stacked";
	const inkFamily = stacked ? ROUND_DIGIT_FAMILY : INK_FAMILY;
	// Same-shaped times must not change the SVG, cutout or hint position.
	const template = value.replace(/\d/g, "8");
	const svg = useRef<SVGSVGElement>(null);
	const [shape, setShape] = useState<{ width: number; right: number; left: number; top: number } | null>(null);
	const [viewport, setViewport] = useState({ width: 0, height: 0 });
	useLayoutEffect(() => {
		const host = svg.current?.parentElement;
		if (!host) return;
		const measure = () => {
			const rect = host.getBoundingClientRect();
			setViewport((previous) =>
				previous.width === rect.width && previous.height === rect.height
					? previous
					: { width: rect.width, height: rect.height },
			);
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(host);
		return () => observer.disconnect();
	}, []);
	useLayoutEffect(() => {
		const el = svg.current;
		if (!el) return;
		let active = true;
		const canvas = document.createElement("canvas").getContext("2d");
		if (!canvas) return;
		const measure = () => {
			if (!active) return;
			const family = getComputedStyle(el).fontFamily;
			canvas.font = `${INK_WEIGHT} ${INK_SIZE}px ${inkFamily}`;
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
			setShape(stacked || (left > 0 && top >= 52) ? { width, right, left, top } : null);
		};
		measure();
		void document.fonts.ready.then(measure);
		return () => {
			active = false;
		};
	}, [template, hint, inkFamily, stacked]);

	const width = shape?.width ?? value.length * 39;
	const fitted = fitHydrationReadout(width, viewport.width, viewport.height);
	return (
		<svg
			ref={svg}
			className={stacked ? undefined : "hydration-readout"}
			viewBox={`0 0 ${width} 86`}
			role="img"
			aria-label={hint ? `${hint}: ${value}` : value}
			data-hydration-countdown={stacked ? undefined : value}
			style={{
				width: fitted.width,
				height: fitted.height,
				maxWidth: "100%",
				maxHeight: "100%",
				display: "block",
				fill: "currentColor",
			}}
		>
			{shape && !stacked && (
				<defs>
					<clipPath id={id}>
						<path d={`M0 0H${width}V${shape.top}H${shape.left}V86H0Z`} />
					</clipPath>
				</defs>
			)}
			<text
				x={stacked ? "50%" : "0"}
				y={stacked ? 64 : BASELINE}
				textAnchor={stacked ? "middle" : undefined}
				clipPath={shape && !stacked ? `url(#${id})` : undefined}
				style={{
					fontFamily: inkFamily,
					fontSize: INK_SIZE,
					fontWeight: INK_WEIGHT,
					letterSpacing: INK_TRACKING,
					fontVariantNumeric: "tabular-nums",
				}}
			>
				{value}
			</text>
			{shape && !stacked && (
				<text className="hydration-hint" x={shape.right} y={HINT_BASELINE} textAnchor="end">
					{hint}
				</text>
			)}
		</svg>
	);
}
