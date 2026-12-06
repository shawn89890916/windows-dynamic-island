import { AlertTriangleIcon, ArrowDownRightIcon, ArrowUpRightIcon, RefreshCwIcon, TrendingUpIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "../../../core/i18n";
import { pushPluginAlert, setPluginActivity } from "../activity";
import { NeedsConfigCard } from "./NeedsConfigCard";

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
			<div className="flex h-full items-center justify-center gap-2 text-xs text-text-faint">
				<RefreshCwIcon size={14} className="animate-spin text-emerald-400" />
				<span>{t("marketplace.widgets.pluginExtras.crypto.loading", { symbols: symbolsRaw })}</span>
			</div>
		);
	}

	if (error && items.length === 0) {
		return (
			<div className="flex h-full items-center justify-between px-4 text-xs">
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

	return (
		<div className="flex h-full items-center justify-between px-3 select-none">
			{/* Leading Column: Icon, Pair Name & Real 24h Metrics */}
			<div className="flex w-[210px] shrink-0 items-center gap-3">
				<div
					className="flex size-11.5 shrink-0 items-center justify-center rounded-2xl text-white font-bold text-lg shadow-sm"
					style={{ backgroundColor: current.color }}
				>
					{current.glyph}
				</div>
				<div className="flex min-w-0 flex-col">
					<div className="flex items-center gap-1.5">
						<span className="text-[13px] font-semibold text-text truncate">{current.pair}</span>
						<span
							className={`flex items-center rounded-full px-1.5 py-0.2 text-[10px] font-bold ${
								isUp ? "bg-emerald-500/18 text-emerald-400" : "bg-rose-500/18 text-rose-400"
							}`}
						>
							{isUp ? <ArrowUpRightIcon size={11} /> : <ArrowDownRightIcon size={11} />}
							{Math.abs(current.change).toFixed(2)}%
						</span>
					</div>
					<div className="mt-0.5 font-mono text-[22px]/[1.1] font-bold text-text tabular-nums truncate">
						{current.price}
					</div>
					<div className="flex items-center gap-2 text-[10px] text-text-faint font-mono">
						<span>
							{t("marketplace.widgets.pluginExtras.crypto.high")}: {current.high24h}
						</span>
						<span>
							{t("marketplace.widgets.pluginExtras.crypto.low")}: {current.low24h}
						</span>
					</div>
				</div>
			</div>

			{/* Center / Trailing: Live Quotes Ticker Switcher */}
			<div className="flex items-center gap-2 overflow-x-auto pr-1">
				{items.map((item) => {
					const itemUp = item.change >= 0;
					const isSelected = item.symbol === current.symbol;
					return (
						<button
							key={item.symbol}
							type="button"
							onClick={() => setActiveSymbol(item.symbol)}
							className={`flex flex-col items-center rounded-xl px-2.5 py-1.5 border transition-all min-w-[70px] ${
								isSelected
									? "bg-white/12 border-white/20 shadow-sm"
									: "bg-white/4 border-white/6 hover:bg-white/8 hover:border-white/10"
							}`}
						>
							<span className="text-[11px] font-bold text-text">{item.symbol}</span>
							<span className="font-mono text-[10.5px] text-text-dim tabular-nums">{item.price}</span>
							<span className={`text-[9.5px] font-semibold ${itemUp ? "text-emerald-400" : "text-rose-400"}`}>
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
