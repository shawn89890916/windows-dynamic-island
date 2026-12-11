import { AlertTriangleIcon, ArrowDownRightIcon, ArrowUpRightIcon, RefreshCwIcon, TrendingUpIcon } from "lucide-react";
import { motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "../../../core/i18n";
import { pushPluginAlert, setPluginActivity } from "../activity";
import { NeedsConfigCard } from "./NeedsConfigCard";
import { usePanelSummary } from "./usePanelSummary";

const CRYPTO_PLUGIN_ID = "com.island.crypto-ticker";
const BINANCE_ENDPOINTS = [
	"https://api.binance.com/api/v3/ticker/24hr",
	"https://data-api.binance.vision/api/v3/ticker/24hr",
];

interface LiveCryptoItem {
	symbol: string;
	pair: string;
	price: string;
	change: number;
	high24h: string;
	low24h: string;
	rawPrice: number;
	rawHigh24h: number;
	rawLow24h: number;
	color: string;
	glyph: string;
}

interface BinanceTicker {
	symbol: string;
	lastPrice: string;
	priceChangePercent: string;
	highPrice: string;
	lowPrice: string;
}

const COLOR_MAP: Record<string, { color: string; glyph: string }> = {
	BTC: { color: "#F7931A", glyph: "₿" },
	ETH: { color: "#627EEA", glyph: "Ξ" },
	SOL: { color: "#14F195", glyph: "◎" },
	BNB: { color: "#F3BA2F", glyph: "BNB" },
	DOGE: { color: "#C2A633", glyph: "Ð" },
	XRP: { color: "#23292F", glyph: "✕" },
};

async function fetchBinanceQuotes(symbolsRaw: string, signal?: AbortSignal): Promise<LiveCryptoItem[]> {
	const symbolList = symbolsRaw
		.split(/[,，\s]+/)
		.map((s) => s.trim().toUpperCase())
		.filter(Boolean);
	if (!symbolList.length) return [];

	const pairs = symbolList.map((s) => `"${s}USDT"`).join(",");
	let rawList: BinanceTicker[] | null = null;
	let lastError: unknown;

	for (const base of BINANCE_ENDPOINTS) {
		try {
			const res = await fetch(`${base}?symbols=[${pairs}]`, { signal });
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const parsed = (await res.json()) as BinanceTicker[];
			if (!Array.isArray(parsed)) throw new Error("invalid");
			rawList = parsed;
			break;
		} catch (err) {
			if (signal?.aborted) throw err;
			lastError = err;
		}
	}

	if (!rawList) {
		throw lastError instanceof Error ? lastError : new Error("unavailable");
	}

	return rawList.map((item) => {
		const base = item.symbol.replace("USDT", "");
		const meta = COLOR_MAP[base] || { color: "#818cf8", glyph: base.slice(0, 2) };
		const lastPrice = Number.parseFloat(item.lastPrice);
		const priceChangePercent = Number.parseFloat(item.priceChangePercent);
		const highPrice = Number.parseFloat(item.highPrice);
		const lowPrice = Number.parseFloat(item.lowPrice);

		return {
			symbol: base,
			pair: `${base} / USDT`,
			price: `$${lastPrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`,
			change: priceChangePercent,
			high24h: `$${highPrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
			low24h: `$${lowPrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
			rawPrice: lastPrice,
			rawHigh24h: highPrice,
			rawLow24h: lowPrice,
			color: meta.color,
			glyph: meta.glyph,
		};
	});
}

export function CryptoTickerBackground({ settings }: { settings: Record<string, unknown> }) {
	const t = useT();
	const isConfigured = Boolean(settings.configured && settings.symbols);
	const symbolsRaw = String(settings.symbols || "").trim();
	const thresholdRaw = Number(settings.alertThresholdPct ?? 5);
	const thresholdPct = Number.isFinite(thresholdRaw) ? Math.max(0, thresholdRaw) : 5;
	const showInCompact = settings.showInCompact === true;

	useEffect(() => {
		if (!isConfigured || !symbolsRaw) {
			setPluginActivity(CRYPTO_PLUGIN_ID, null);
			return;
		}
		let disposed = false;
		const controller = new AbortController();

		const poll = async () => {
			try {
				const quotes = await fetchBinanceQuotes(symbolsRaw, controller.signal);
				if (disposed || quotes.length === 0) return;

				if (showInCompact) {
					const lead = quotes[0];
					const sign = lead.change >= 0 ? "+" : "";
					setPluginActivity(CRYPTO_PLUGIN_ID, {
						active: true,
						priority: 15,
						left: `${lead.symbol} ${lead.price}`,
						right: `${sign}${lead.change.toFixed(2)}%`,
						shortValue: `${sign}${lead.change.toFixed(1)}%`,
						pulse: thresholdPct > 0 && Math.abs(lead.change) >= thresholdPct,
						accent: lead.change >= 0 ? "#30D158" : "#FF453A",
						icon: "TrendingUp",
					});
				} else {
					setPluginActivity(CRYPTO_PLUGIN_ID, null);
				}

				if (thresholdPct > 0) {
					for (const item of quotes) {
						if (Math.abs(item.change) >= thresholdPct) {
							const up = item.change >= 0;
							const sign = up ? "+" : "";
							void pushPluginAlert(
								{
									id: `plugin.crypto.${item.symbol.toLowerCase()}`,
									caption: t("marketplace.widgets.pluginExtras.crypto.needsTitle"),
									title: item.pair,
									badge: `${sign}${item.change.toFixed(2)}%`,
									metric: item.price,
									tag: t("marketplace.widgets.pluginExtras.crypto.alertTag"),
									subtitle: `${t("marketplace.widgets.pluginExtras.crypto.high")}: ${item.high24h} · ${t("marketplace.widgets.pluginExtras.crypto.low")}: ${item.low24h}`,
									icon: "info",
									color: up ? "#30D158" : "#FF453A",
									expand: true,
									priority: 62,
									durationSecs: 7,
								},
								{
									dedupeKey: `crypto:${item.symbol}:${up ? "up" : "down"}`,
									cooldownMs: 30 * 60_000,
								},
							);
							break;
						}
					}
				}
			} catch {
				// Preserve last state if Binance endpoints are unreachable.
			}
		};

		void poll();
		const timer = window.setInterval(() => void poll(), 60_000);
		return () => {
			disposed = true;
			controller.abort();
			window.clearInterval(timer);
		};
	}, [isConfigured, symbolsRaw, thresholdPct, showInCompact, t]);

	useEffect(() => () => setPluginActivity(CRYPTO_PLUGIN_ID, null), []);
	return null;
}

export function CryptoTickerWidget({ settings }: { settings: Record<string, unknown> }) {
	const t = useT();
	const translate = useRef(t);
	translate.current = t;
	const isConfigured = Boolean(settings.configured && settings.symbols);
	const symbolsRaw = String(settings.symbols || "").trim();

	const [items, setItems] = useState<LiveCryptoItem[]>([]);
	const [activeSymbol, setActiveSymbol] = useState<string>("");
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const fetchRealQuotes = useCallback(async () => {
		if (!symbolsRaw) return;
		setLoading(true);
		setError(null);

		try {
			const parsed = await fetchBinanceQuotes(symbolsRaw);
			setItems(parsed);
			if (parsed.length > 0 && !activeSymbol) {
				setActiveSymbol(parsed[0].symbol);
			}
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err);
			setError(
				msg === "invalid"
					? translate.current("marketplace.widgets.pluginExtras.crypto.invalidData")
					: translate.current("marketplace.widgets.pluginExtras.crypto.unavailable"),
			);
		} finally {
			setLoading(false);
		}
	}, [symbolsRaw, activeSymbol]);

	useEffect(() => {
		if (isConfigured) {
			fetchRealQuotes();
			const interval = setInterval(fetchRealQuotes, 20_000);
			return () => clearInterval(interval);
		}
	}, [isConfigured, fetchRealQuotes]);

	usePanelSummary("com.island.crypto-ticker", isConfigured);
	if (!isConfigured) {
		return (
			<NeedsConfigCard
				pluginId="com.island.crypto-ticker"
				title={t("marketplace.widgets.pluginExtras.crypto.needsTitle")}
				description={t("marketplace.widgets.pluginExtras.crypto.needsDescription")}
				icon={<TrendingUpIcon size={18} />}
				accentColor="#66BB6A"
				settingsDefs={[
					{
						key: "symbols",
						label: t("marketplace.widgets.pluginExtras.crypto.symbolsLabel"),
						type: "text",
						default: "BTC, ETH",
					},
				]}
				currentSettings={settings}
			/>
		);
	}

	if (loading && items.length === 0) {
		return (
			<div className="flex items-center justify-center gap-2 py-4 text-xs text-text-faint">
				<RefreshCwIcon size={14} className="animate-spin text-emerald-400" />
				<span>{t("marketplace.widgets.pluginExtras.crypto.loading", { symbols: symbolsRaw })}</span>
			</div>
		);
	}

	if (error && items.length === 0) {
		return (
			<div className="flex items-center justify-between px-4 py-4 text-xs">
				<div className="flex items-center gap-2 text-rose-400">
					<AlertTriangleIcon size={16} />
					<span>{error}</span>
				</div>
				<button
					type="button"
					onClick={fetchRealQuotes}
					className="flex items-center gap-1 rounded-lg bg-white/8 px-2.5 py-1 text-[11px] text-text hover:bg-white/16"
				>
					<RefreshCwIcon size={11} />
					<span>{t("marketplace.widgets.pluginExtras.crypto.retry")}</span>
				</button>
			</div>
		);
	}

	const current = items.find((i) => i.symbol === activeSymbol) || items[0];
	if (!current) return null;

	const isUp = current.change >= 0;
	const rangeSpan = current.rawHigh24h - current.rawLow24h;
	const rangePct =
		rangeSpan > 0 ? Math.max(4, Math.min(96, ((current.rawPrice - current.rawLow24h) / rangeSpan) * 100)) : 50;

	return (
		<div className="flex flex-col gap-1.5 px-1 py-0.5 select-none">
			{/* Leading Column: Icon, Pair Name, 24h Metrics & Range Bar */}
			<div className="flex min-w-0 items-center gap-2">
				<div
					className="flex size-9 shrink-0 items-center justify-center rounded-2xl text-lg font-bold text-white shadow-sm ring-1 ring-white/15"
					style={{ backgroundColor: current.color }}
				>
					{current.glyph}
				</div>
				<div className="flex min-w-0 flex-1 flex-col">
					<div className="flex items-center gap-1.5">
						<span className="truncate text-[13px] font-semibold text-text">{current.pair}</span>
						<span
							className={`flex shrink-0 items-center rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
								isUp ? "bg-emerald-500/18 text-emerald-400" : "bg-rose-500/18 text-rose-400"
							}`}
						>
							{isUp ? <ArrowUpRightIcon size={11} /> : <ArrowDownRightIcon size={11} />}
							{Math.abs(current.change).toFixed(2)}%
						</span>
						<button
							type="button"
							onClick={fetchRealQuotes}
							disabled={loading}
							aria-label={t("marketplace.ui.refresh")}
							className="ml-auto flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full bg-white/[0.06] text-text-faint transition-colors hover:bg-white/12 hover:text-text"
						>
							<RefreshCwIcon size={11} className={loading ? "animate-spin text-emerald-400" : ""} />
						</button>
					</div>
					<div className="truncate font-mono text-[19px]/none font-bold text-text tabular-nums">{current.price}</div>
					<div className="mt-0.5 flex items-center gap-2 font-mono text-[10px] text-text-faint tabular-nums">
						<span className="shrink-0">{current.low24h}</span>
						<div className="relative h-1 min-w-[48px] flex-1 overflow-hidden rounded-full bg-white/10">
							<div
								className="h-full rounded-full transition-[width] duration-300"
								style={{
									width: `${rangePct}%`,
									backgroundColor: isUp ? "#30D158" : "#FF453A",
								}}
							/>
						</div>
						<span className="shrink-0">{current.high24h}</span>
					</div>
				</div>
			</div>

			{/* Trailing: Live Quotes Ticker Switcher */}
			<div className="flex min-w-0 items-stretch gap-1 overflow-x-auto pr-0.5" data-scroll>
				{items.map((item) => {
					const itemUp = item.change >= 0;
					const isSelected = item.symbol === current.symbol;
					return (
						<button
							key={item.symbol}
							type="button"
							onClick={() => setActiveSymbol(item.symbol)}
							className={`relative flex min-w-12 flex-1 cursor-pointer flex-col items-center justify-center rounded-xl border px-0.5 py-0.5 leading-tight transition-colors ${
								isSelected
									? "border-transparent text-text"
									: "border-white/6 bg-white/[0.04] hover:border-white/12 hover:bg-white/[0.08]"
							}`}
						>
							{isSelected && (
								<motion.span
									layoutId="crypto-coin-pill"
									transition={{ type: "spring", stiffness: 460, damping: 34 }}
									className="absolute inset-0 rounded-2xl border border-white/20 bg-white/[0.11] shadow-sm"
								/>
							)}
							<span className="relative z-10 text-[11px] font-bold text-text">{item.symbol}</span>
							<span className="relative z-10 font-mono text-[9px] text-text-dim tabular-nums">{item.price}</span>
							<span
								className={`relative z-10 text-[9.5px] font-semibold tabular-nums ${
									itemUp ? "text-emerald-400" : "text-rose-400"
								}`}
							>
								{itemUp ? "+" : ""}
								{item.change.toFixed(2)}%
							</span>
						</button>
					);
				})}
			</div>
		</div>
	);
}
