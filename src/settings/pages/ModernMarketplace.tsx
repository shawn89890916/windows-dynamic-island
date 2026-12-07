import {
	ArrowLeftIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	ExternalLinkIcon,
	ImageIcon,
	RefreshCwIcon,
	XIcon,
} from "lucide-react";
import { type PointerEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { openExternal } from "../../core/bridge";
import { type Translate, useT } from "../../core/i18n";
import { pluginText, renderPluginIcon, togglePlugin, uninstallPlugin } from "../../core/plugins/registry";
import type { InstalledPlugin, PluginManifest, PluginScreenshot } from "../../core/plugins/types";
import { PluginSearch } from "../components/PluginList";
import { useSettingsToast } from "../components/SettingsToast";
import "./modern-marketplace.css";

type Props = {
	catalog: PluginManifest[];
	installed: InstalledPlugin[];
	updates: PluginManifest[];
	detailId?: string;
	disabled: boolean;
	checking: boolean;
	busy: boolean;
	onRefresh: () => Promise<void>;
	onImport: () => void;
	onInstall: (plugin: PluginManifest) => Promise<void>;
	onUpdate: (plugin: PluginManifest) => Promise<void>;
};

function safeUrl(input: unknown) {
	if (typeof input !== "string" || input.length > 2048) return undefined;
	try {
		const url = new URL(input);
		return !url.username &&
			!url.password &&
			(url.protocol === "https:" || (import.meta.env.DEV && url.origin === window.location.origin))
			? url.href
			: undefined;
	} catch {
		return undefined;
	}
}

function validShots(plugin: PluginManifest) {
	const items = Array.isArray(plugin.screenshots) ? plugin.screenshots : [];
	return items.filter((item): item is PluginScreenshot => Boolean(item && safeUrl(item.image))).slice(0, 16);
}

function categoryLabel(t: Translate, name: string) {
	const keys = {
		tools: "marketplace.ui.categoryTools",
		productivity: "marketplace.ui.categoryProductivity",
		media: "marketplace.ui.categoryMedia",
		developer: "marketplace.modern.developer",
		system: "marketplace.modern.system",
		social: "marketplace.modern.social",
	} as const;
	return Object.hasOwn(keys, name) ? t(keys[name as keyof typeof keys]) : name;
}

function PluginIcon({ plugin, size = 23 }: { plugin: PluginManifest; size?: number }) {
	return (
		<span className="market-icon" data-large={size > 30 || undefined}>
			{renderPluginIcon(plugin.icon, size, plugin.accentColor)}
		</span>
	);
}

const PREVIEW_CACHE_NAME = "island-marketplace-previews-v1";
const PREVIEW_CACHE_LIMIT = 24;
const PREVIEW_CACHE_BYTES = 24 * 1024 * 1024;
const PREVIEW_IMAGE_LIMIT = 4 * 1024 * 1024;
const pendingPreviewBlobs = new Map<string, Promise<Blob>>();

async function loadPreviewBlob(url: string) {
	const canCache = typeof caches !== "undefined";
	const cache = canCache ? await caches.open(PREVIEW_CACHE_NAME) : undefined;
	const cached = await cache?.match(url);
	if (cached) {
		const response = cached.clone();
		if (cache) void cache.delete(url).then(() => cache.put(url, cached));
		return response.blob();
	}
	let pending = pendingPreviewBlobs.get(url);
	if (!pending) {
		pending = (async () => {
			const response = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer" });
			if (!response.ok) throw new Error(`Preview request failed (${response.status})`);
			const blob = await response.blob();
			if (!blob.type.startsWith("image/")) throw new Error("Preview is not an image");
			if (cache && blob.size <= PREVIEW_IMAGE_LIMIT) {
				await cache.put(
					url,
					new Response(blob, { headers: { "Content-Type": blob.type, "Content-Length": String(blob.size) } }),
				);
				const keys = [...(await cache.keys())];
				let totalBytes = 0;
				for (const key of keys) {
					const entry = await cache.match(key);
					totalBytes += Number(entry?.headers.get("Content-Length") ?? 0);
				}
				for (const key of keys) {
					if (keys.length <= PREVIEW_CACHE_LIMIT && totalBytes <= PREVIEW_CACHE_BYTES) break;
					const entry = await cache.match(key);
					const size = Number(entry?.headers.get("Content-Length") ?? 0);
					await cache.delete(key);
					totalBytes -= size;
					keys.shift();
				}
			}
			return blob;
		})();
		pendingPreviewBlobs.set(url, pending);
		void pending.then(
			() => pendingPreviewBlobs.delete(url),
			() => pendingPreviewBlobs.delete(url),
		);
	}
	return pending;
}

function Preview({ url, caption = "", lazy = true }: { url?: string; caption?: string; lazy?: boolean }) {
	const image = useRef<HTMLImageElement>(null);
	const [failed, setFailed] = useState<string>();
	const [nearViewport, setNearViewport] = useState(!lazy);
	const [source, setSource] = useState<string>();
	const [useDirectSource, setUseDirectSource] = useState(false);
	useEffect(() => {
		if (!url || !lazy || nearViewport || !image.current || typeof IntersectionObserver === "undefined") return;
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) {
					setNearViewport(true);
					observer.disconnect();
				}
			},
			{ rootMargin: "200px" },
		);
		observer.observe(image.current);
		return () => observer.disconnect();
	}, [lazy, nearViewport, url]);
	useEffect(() => {
		if (!url || !nearViewport || failed === url) return;
		let active = true;
		let objectUrl: string | undefined;
		setSource(undefined);
		setUseDirectSource(false);
		void loadPreviewBlob(url)
			.then((blob) => {
				objectUrl = URL.createObjectURL(blob);
				if (active) setSource(objectUrl);
				else URL.revokeObjectURL(objectUrl);
			})
			.catch(() => {
				if (active) setUseDirectSource(true);
			});
		return () => {
			active = false;
			if (objectUrl) URL.revokeObjectURL(objectUrl);
		};
	}, [failed, nearViewport, url]);
	useEffect(() => {
		setFailed(undefined);
		setNearViewport(!lazy);
	}, [lazy]);
	return (
		<span ref={image} className="market-preview-content">
			{url && failed !== url && (source || useDirectSource) ? (
				<img
					src={useDirectSource ? url : source}
					alt={caption}
					decoding="async"
					draggable={false}
					referrerPolicy="no-referrer"
					onError={() => setFailed(url)}
				/>
			) : (
				<ImageIcon className="market-placeholder" aria-hidden size={30} />
			)}
		</span>
	);
}

const detailsPath = (id: string) => `/marketplace/${encodeURIComponent(id)}`;
const scrollOffsets = new Map<string, number>();

export function ModernMarketplace(props: Props) {
	const { catalog, installed, updates, detailId, disabled, checking, busy, onRefresh, onImport, onInstall, onUpdate } =
		props;
	const t = useT();
	const navigate = useNavigate();
	const notify = useSettingsToast();
	const root = useRef<HTMLDivElement>(null);
	const [query, setQuery] = useSearchParams();
	const search = query.get("q") ?? "";
	const category = query.get("category") ?? "";
	const installedOnly = query.get("installed") === "1";
	const theme = query.get("theme") ?? "dark";
	const listUrl = `/marketplace${query.size ? `?${query.toString()}` : ""}`;
	const [tab, setTab] = useState<"overview" | "whatsNew" | "information">("overview");
	const installedById = new Map(installed.map((item) => [item.manifest.id, item]));
	const byId = new Map(catalog.map((plugin) => [plugin.id, plugin]));
	for (const item of installed) {
		if (!byId.has(item.manifest.id)) byId.set(item.manifest.id, item.manifest);
	}
	const categories = [...new Set([...byId.values()].map((plugin) => plugin.category))].sort((a, b) =>
		categoryLabel(t, a).localeCompare(categoryLabel(t, b)),
	);

	function filter(key: string, value: string) {
		const next = new URLSearchParams(query);
		if (value) next.set(key, value);
		else next.delete(key);
		setQuery(next, { replace: true });
	}

	function rememberScroll() {
		const scroll = root.current?.closest("main");
		if (!scroll) return;
		scrollOffsets.delete(listUrl);
		scrollOffsets.set(listUrl, scroll.scrollTop);
		if (scrollOffsets.size > 16) {
			const oldest = scrollOffsets.keys().next().value;
			if (oldest) scrollOffsets.delete(oldest);
		}
	}

	useLayoutEffect(() => {
		if (detailId) return;
		const scroll = root.current?.closest("main");
		const raf = requestAnimationFrame(() => {
			if (scroll) scroll.scrollTop = scrollOffsets.get(listUrl) ?? 0;
		});
		return () => cancelAnimationFrame(raf);
	}, [detailId, listUrl]);

	function action(plugin: PluginManifest) {
		const item = installedById.get(plugin.id);
		const update = updates.find((entry) => entry.id === plugin.id);
		const available = catalog.find((entry) => entry.id === plugin.id);
		if (update) return { label: t("marketplace.ui.update"), run: () => onUpdate(update) };
		if (available && !item?.packageSha256 && (!item || item.source === "marketplace")) {
			return { label: t("marketplace.ui.install"), run: () => onInstall(available) };
		}
		return null;
	}

	function openLink(value: unknown) {
		const url = safeUrl(value);
		if (url) void openExternal(url);
	}

	function showDetails(plugin: PluginManifest) {
		rememberScroll();
		navigate(detailsPath(plugin.id) + (query.size ? `?${query.toString()}` : ""));
	}

	const titleOf = (plugin: PluginManifest) => pluginText(t, plugin.titleKey, plugin.name);
	const descriptionOf = (plugin: PluginManifest) => pluginText(t, plugin.descKey, plugin.description);

	if (detailId) {
		const plugin = byId.get(detailId);
		if (!plugin)
			return (
				<div className="market-modern" data-market-theme={theme}>
					<Link to={listUrl}>
						<ArrowLeftIcon size={17} /> {t("marketplace.modern.back")}
					</Link>
					<p role="status">{t(checking ? "pluginSettings.checking" : "marketplace.ui.noResults")}</p>
				</div>
			);
		const item = installedById.get(plugin.id);
		const title = titleOf(plugin);
		const operation = action(plugin);
		const status = t(item ? "marketplace.ui.installedBadge" : "marketplace.modern.notInstalled");
		const details = [
			[t("marketplace.modern.developer"), plugin.author.name],
			[t("marketplace.modern.version"), item?.manifest.version ?? plugin.version],
			[t("marketplace.modern.category"), categoryLabel(t, plugin.category)],
			[t("marketplace.modern.compatibility"), plugin.compatibility],
			[t("marketplace.modern.license"), plugin.license],
			[
				t("marketplace.modern.size"),
				typeof plugin.packageSize === "number" && plugin.packageSize > 0
					? new Intl.NumberFormat(undefined, { style: "unit", unit: "kilobyte", maximumFractionDigits: 1 }).format(
							plugin.packageSize / 1000,
						)
					: undefined,
			],
			[t("marketplace.modern.permissions"), plugin.permissions?.join(" · ")],
		].filter(([, value]) => Boolean(value));
		const features = [
			...(plugin.guide?.featuresKeys ?? []).map((label) => t(label)),
			...(plugin.guide?.features ?? []),
		];
		return (
			<div className="market-modern" data-market-theme={theme} ref={root}>
				<Link to={listUrl} className="market-back">
					<ArrowLeftIcon size={17} /> {t("marketplace.modern.back")}
				</Link>
				<header className="market-detail-head">
					<PluginIcon plugin={plugin} size={40} />
					<div>
						<h1>{title}</h1>
						<p>{descriptionOf(plugin)}</p>
						<small>{plugin.author.name}</small>
					</div>
					{operation ? (
						<button type="button" className="market-primary" disabled={disabled} onClick={() => void operation.run()}>
							{operation.label}
						</button>
					) : (
						item && <span className="market-state">{status}</span>
					)}
				</header>
				<dl className="market-facts">
					<div>
						<dt>{t("marketplace.modern.version")}</dt>
						<dd>{item?.manifest.version ?? plugin.version}</dd>
					</div>
					<div>
						<dt>{t("marketplace.modern.category")}</dt>
						<dd>{categoryLabel(t, plugin.category)}</dd>
					</div>
					<div>
						<dt>{t("marketplace.modern.status")}</dt>
						<dd>{status}</dd>
					</div>
				</dl>
				<nav aria-label={t("marketplace.modern.sections")} className="market-detail-tabs">
					{(["overview", "whatsNew", "information"] as const).map((id) => (
						<button type="button" key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>
							{t(`marketplace.modern.${id}` as "marketplace.modern.overview")}
						</button>
					))}
				</nav>
				<div key={tab} className="market-detail-panel">
					{tab === "overview" && (
						<>
							<Gallery shots={validShots(plugin)} />
							<section>
								<h2>{t("marketplace.modern.about")}</h2>
								<p className="whitespace-pre-wrap">{descriptionOf(plugin)}</p>
							</section>
							{features.length > 0 && (
								<section>
									<h2>{t("marketplace.modern.features")}</h2>
									<ul>
										{[...new Set(features)].map((feature) => (
											<li key={feature}>{feature}</li>
										))}
									</ul>
								</section>
							)}
						</>
					)}
					{tab === "whatsNew" && (
						<section>
							<h2>{t("marketplace.modern.whatsNew")}</h2>
							{Array.isArray(plugin.changelog) && plugin.changelog.length ? (
								plugin.changelog.map((entry) => (
									<div key={entry.version}>
										<h3>
											{entry.version} {entry.date && <small>{entry.date}</small>}
										</h3>
										<ul>
											{entry.notes.map((note) => (
												<li key={note}>{note}</li>
											))}
										</ul>
									</div>
								))
							) : (
								<p>{t("marketplace.modern.noChangelog")}</p>
							)}
						</section>
					)}
					{tab === "information" && (
						<section>
							<h2>{t("marketplace.modern.information")}</h2>
							<dl className="market-information">
								{details.map(([label, value]) => (
									<div key={label}>
										<dt>{label}</dt>
										<dd>{value}</dd>
									</div>
								))}
								{(
									[
										[t("marketplace.modern.repository"), plugin.repository],
										[t("marketplace.modern.website"), plugin.homepage ?? plugin.author.url],
									] as const
								)
									.filter(([, url]) => safeUrl(url))
									.map(([label, url]) => (
										<div key={label}>
											<dt>{label}</dt>
											<dd>
												<button type="button" onClick={() => openLink(url)}>
													{t("marketplace.modern.openLink")} <ExternalLinkIcon size={13} />
												</button>
											</dd>
										</div>
									))}
							</dl>
						</section>
					)}
				</div>
				{item && (
					<section className="market-manage" aria-label={t("marketplace.modern.manage")}>
						<Link to={`/plugins/${encodeURIComponent(plugin.id)}`}>{t("marketplace.modern.configure")}</Link>
						<button type="button" disabled={disabled} onClick={() => togglePlugin(plugin.id, !item.enabled)}>
							{t(item.enabled ? "marketplace.modern.disable" : "marketplace.modern.enable")}
						</button>
						{operation && (
							<button type="button" disabled={disabled} onClick={() => void operation.run()}>
								{operation.label}
							</button>
						)}
						<button
							type="button"
							className="market-danger"
							disabled={busy}
							onClick={() => {
								if (!window.confirm(t("pluginSettings.confirmRemove", { name: title }))) return;
								void uninstallPlugin(plugin.id).catch(() =>
									notify({ message: t("pluginQuality.settingsFailed"), error: true }),
								);
							}}
						>
							{t("marketplace.ui.uninstall")}
						</button>
					</section>
				)}
			</div>
		);
	}

	const folded = search.trim().toLocaleLowerCase();
	const visible = [...byId.values()].filter(
		(plugin) =>
			(!installedOnly || installedById.has(plugin.id)) &&
			(!category || plugin.category === category) &&
			(!folded ||
				[
					titleOf(plugin),
					descriptionOf(plugin),
					plugin.name,
					plugin.description,
					plugin.author.name,
					...(plugin.tags ?? []),
				].some((value) => value.toLocaleLowerCase().includes(folded))),
	);
	return (
		<div className="market-modern" data-market-theme={theme} ref={root}>
			<header className="market-heading">
				<div>
					<h1>{t("marketplace.title")}</h1>
					<p>{t("marketplace.modern.lead")}</p>
				</div>
				<div className="market-links">
					<Link to="/community-plugins">{t("marketplace.modern.manage")}</Link>
					<Link to="/marketplace?layout=classic">{t("marketplace.modern.legacyView")}</Link>
					<button
						type="button"
						aria-label={t("marketplace.modern.theme")}
						onClick={() => filter("theme", theme === "light" ? "" : "light")}
					>
						{t(theme === "light" ? "marketplace.modern.dark" : "marketplace.modern.light")}
					</button>
					<button type="button" onClick={() => void onRefresh()} disabled={checking}>
						<RefreshCwIcon size={14} className={checking ? "animate-spin" : undefined} /> {t("marketplace.ui.refresh")}
					</button>
					<button type="button" onClick={onImport}>
						{t("marketplace.ui.importTab")}
					</button>
					<button
						type="button"
						onClick={() =>
							openLink(
								"https://github.com/shawn89890916/windows-dynamic-island/issues/new?template=plugin-submission.yml",
							)
						}
					>
						{t("marketplace.ui.submitPlugin")} <ExternalLinkIcon size={13} />
					</button>
				</div>
			</header>
			<div className="market-filters">
				<PluginSearch label={t("marketplace.ui.search")} value={search} onChange={(value) => filter("q", value)} />
				<div className="market-categories">
					<button type="button" aria-pressed={!category} onClick={() => filter("category", "")}>
						{t("marketplace.ui.categoryAll")}
					</button>
					{categories.map((name) => (
						<button type="button" key={name} aria-pressed={category === name} onClick={() => filter("category", name)}>
							{categoryLabel(t, name)}
						</button>
					))}
					<button
						type="button"
						aria-pressed={installedOnly}
						onClick={() => filter("installed", installedOnly ? "" : "1")}
					>
						{t("marketplace.ui.installedBadge")} <span>{installed.length}</span>
					</button>
				</div>
			</div>
			{disabled && !busy && <p role="status">{t("pluginSettings.restrictedActive")}</p>}
			<div className="market-grid">
				{visible.map((plugin) => {
					const title = titleOf(plugin);
					const item = installedById.get(plugin.id);
					const operation = action(plugin);
					const cover = plugin.cover ?? validShots(plugin)[0];
					return (
						<article key={plugin.id} className="market-card">
							<Link
								to={detailsPath(plugin.id) + (query.size ? `?${query.toString()}` : "")}
								onClick={rememberScroll}
								className="market-card-body"
							>
								<div className="market-cover">
									<Preview url={safeUrl(cover?.thumbnail)} />
								</div>
								<div className="market-card-copy">
									<div>
										<PluginIcon plugin={plugin} />
										<span>
											<h2 title={title}>{title}</h2>
											<small>{plugin.author.name}</small>
										</span>
									</div>
									<p>{descriptionOf(plugin)}</p>
								</div>
							</Link>
							<footer>
								<span className={item ? "market-state" : ""}>
									{t(item ? "marketplace.ui.installedBadge" : "marketplace.modern.notInstalled")}
								</span>
								{operation ? (
									<button
										className="market-primary"
										type="button"
										disabled={disabled}
										onClick={() => void operation.run()}
									>
										{operation.label}
									</button>
								) : (
									<button type="button" className="market-secondary" onClick={() => showDetails(plugin)}>
										{t("marketplace.modern.details")}
									</button>
								)}
							</footer>
						</article>
					);
				})}
			</div>
			{!visible.length && (
				<p role="status" className="market-empty">
					{t("marketplace.ui.noResults")}
				</p>
			)}
		</div>
	);
}

function Gallery({ shots }: { shots: PluginScreenshot[] }) {
	const t = useT();
	const dialog = useRef<HTMLDialogElement>(null);
	const gallery = useRef<HTMLDivElement>(null);
	const drag = useRef<{ x: number; left: number; moved: boolean } | null>(null);
	const [index, setIndex] = useState<number | null>(null);
	const shot = index === null ? undefined : shots[index];
	useEffect(() => {
		const element = gallery.current;
		if (!element) return;
		const onWheel = (event: WheelEvent) => {
			if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
			const maxScroll = element.scrollWidth - element.clientWidth;
			const next = Math.max(0, Math.min(maxScroll, element.scrollLeft + event.deltaY));
			if (next === element.scrollLeft) return;
			event.preventDefault();
			element.scrollLeft = next;
		};
		element.addEventListener("wheel", onWheel, { passive: false });
		return () => element.removeEventListener("wheel", onWheel);
	}, []);
	useEffect(() => {
		if (shot && dialog.current && !dialog.current.open) dialog.current.showModal();
	}, [shot]);
	function advance(direction: number) {
		setIndex((current) => (current === null ? current : (current + direction + shots.length) % shots.length));
	}
	function move(event: PointerEvent<HTMLDivElement>) {
		const start = drag.current;
		if (!start || !(event.buttons & 1)) return;
		const delta = event.clientX - start.x;
		if (Math.abs(delta) > 5 && !start.moved) {
			start.moved = true;
			event.currentTarget.setPointerCapture(event.pointerId);
		}
		if (start.moved) event.currentTarget.scrollLeft = start.left - delta;
	}
	if (!shots.length) return null;
	return (
		<section>
			<h2>{t("marketplace.modern.previews")}</h2>
			<div
				ref={gallery}
				className="market-gallery"
				onPointerDown={(event) => {
					if (event.pointerType === "mouse" && event.button === 0)
						drag.current = { x: event.clientX, left: event.currentTarget.scrollLeft, moved: false };
				}}
				onPointerMove={move}
				onPointerCancel={() => {
					drag.current = null;
				}}
			>
				{shots.map((image, number) => (
					<figure key={image.image}>
						<button
							type="button"
							aria-label={
								image.caption ?? t("marketplace.modern.imageNumber", { number: number + 1, total: shots.length })
							}
							onClick={(event) => {
								if (event.detail === 0 || !drag.current?.moved) setIndex(number);
								drag.current = null;
							}}
						>
							<Preview url={safeUrl(image.thumbnail)} />
						</button>
						{image.caption && <figcaption>{image.caption}</figcaption>}
					</figure>
				))}
			</div>
			<dialog
				ref={dialog}
				className="market-dialog"
				onClose={() => setIndex(null)}
				onKeyDown={(event) => {
					if (event.key === "ArrowLeft") advance(-1);
					if (event.key === "ArrowRight") advance(1);
				}}
				aria-label={t("marketplace.modern.previews")}
			>
				{shot && (
					<>
						<button
							type="button"
							className="market-close"
							aria-label={t("marketplace.modern.close")}
							onClick={() => dialog.current?.close()}
						>
							<XIcon size={22} />
						</button>
						<div className="market-full">
							<Preview url={safeUrl(shot.image)} caption={shot.caption} lazy={false} />
						</div>
						<div className="market-gallery-controls">
							<button
								type="button"
								disabled={shots.length < 2}
								onClick={() => advance(-1)}
								aria-label={t("marketplace.modern.previous")}
							>
								<ChevronLeftIcon size={20} />
							</button>
							<span aria-live="polite">
								{t("marketplace.modern.imageNumber", { number: (index ?? 0) + 1, total: shots.length })}
							</span>
							<button
								type="button"
								disabled={shots.length < 2}
								onClick={() => advance(1)}
								aria-label={t("marketplace.modern.next")}
							>
								<ChevronRightIcon size={20} />
							</button>
						</div>
					</>
				)}
			</dialog>
		</section>
	);
}
