import { CheckIcon, DownloadIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useEffect, useState } from "react";
import { command, openExternal } from "../../bridge";
import { useT } from "../../i18n";
import { useIsland } from "../../island";
import { formatMemosAsMarkdown, type MemoItem, parseMemoMarkdownTokens } from "./quickMemoMarkdown";
import { usePanelSummary } from "./usePanelSummary";

function renderMemoMarkdown(text: string) {
	return parseMemoMarkdownTokens(text).map((tok, i) => {
		const key = `${i}:${tok.kind}`;
		switch (tok.kind) {
			case "bold":
				return (
					<strong key={key} className="font-semibold text-white">
						{tok.value}
					</strong>
				);
			case "italic":
				return (
					<em key={key} className="italic text-white/90">
						{tok.value}
					</em>
				);
			case "code":
				return (
					<code key={key} className="rounded bg-white/10 px-1 py-px font-mono text-[10.5px] text-amber-200">
						{tok.value}
					</code>
				);
			case "tag":
				return (
					<span
						key={key}
						className="inline-block rounded-md bg-sky-400/15 px-1 py-px text-[10.5px] font-medium text-sky-300"
					>
						{tok.value}
					</span>
				);
			case "link":
				return (
					<a
						key={key}
						href={tok.url}
						onClick={(e) => {
							e.preventDefault();
							e.stopPropagation();
							void openExternal(tok.url);
						}}
						className="underline decoration-amber-300/60 underline-offset-2 text-amber-200 hover:text-amber-100"
					>
						{tok.label}
					</a>
				);
			default:
				return tok.value;
		}
	});
}

const storageKey = "island_memo_items";
function readMemos(): MemoItem[] {
	const value: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
	if (!Array.isArray(value)) throw Error("Invalid memo storage");
	return value;
}

function loadMemos(): MemoItem[] {
	try {
		return readMemos();
	} catch {
		return [];
	}
}

const inputClass = "min-w-0 flex-1 rounded-lg border border-white/10 bg-white/6 px-2 py-1 text-xs";
export function QuickMemoWidget({ settings }: { settings: Record<string, unknown> }) {
	const t = useT();
	const { keepOpen } = useIsland();
	const [memos, setMemos] = useState(loadMemos);
	const [draft, setDraft] = useState("");
	const [query, setQuery] = useState("");
	const [all, setAll] = useState(false);
	const [editing, setEditing] = useState<string | null>(null);
	const [editText, setEditText] = useState("");
	const [failed, setFailed] = useState(false);
	const [exported, setExported] = useState(false);
	useEffect(() => {
		const reload = (event: StorageEvent) => {
			if (event.key === storageKey) setMemos(loadMemos());
		};
		window.addEventListener("storage", reload);
		return () => {
			window.removeEventListener("storage", reload);
			keepOpen(false, "memo");
		};
	}, [keepOpen]);

	const save = (change: (current: MemoItem[]) => MemoItem[]) => {
		try {
			const next = change(readMemos());
			localStorage.setItem(storageKey, JSON.stringify(next));
			setMemos(next);
			setFailed(false);
			return true;
		} catch {
			setFailed(true);
			return false;
		}
	};

	const handleExportMarkdown = () => {
		if (!memos.length) return;
		const md = `# ${t("marketplace.widgets.memo.title")}\n\n${formatMemosAsMarkdown(memos)}\n`;
		if (navigator.clipboard) {
			void navigator.clipboard.writeText(md).catch(() => {});
		}
		try {
			const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
			const url = URL.createObjectURL(blob);
			const link = document.createElement("a");
			const date = new Date().toISOString().slice(0, 10);
			link.href = url;
			link.download = `island-memos-${date}.md`;
			link.click();
			setTimeout(() => URL.revokeObjectURL(url), 1000);
		} catch {
			// Clipboard copy already ran above if download is blocked.
		}
		setExported(true);
		setTimeout(() => setExported(false), 2000);
	};

	const visible = all
		? memos.filter((item) => item.text.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
		: memos.slice(0, 3);
	usePanelSummary("com.island.quick-memo", !all || !memos.length);
	const focus = {
		onFocus: () => keepOpen(true, "memo"),
		onBlur: () => keepOpen(false, "memo"),
		onPointerDown: (event: React.PointerEvent<HTMLInputElement>) => {
			const input = event.currentTarget;
			void command("focus_island")
				.then(() => input.isConnected && input.focus())
				.catch(() => {});
		},
		onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => event.stopPropagation(),
	};
	return (
		<section
			className={`flex flex-col gap-1 text-xs ${all && memos.length ? "h-full min-h-0" : ""}`}
			data-no-drag
			data-panel-fill={all && memos.length ? "" : undefined}
		>
			<header className="flex flex-wrap items-center justify-between gap-2">
				<strong>{t("marketplace.widgets.memo.title")}</strong>
				<div className="flex items-center gap-1.5">
					{memos.length > 0 && (
						<button
							type="button"
							className={`flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] transition-colors cursor-pointer ${
								exported ? "bg-emerald-500/20 text-emerald-300" : "bg-white/8 hover:bg-white/14"
							}`}
							onClick={handleExportMarkdown}
							title={t("marketplace.widgets.memo.exportMarkdown")}
						>
							{exported ? <CheckIcon size={12} /> : <DownloadIcon size={12} />}
							<span>
								{t(exported ? "marketplace.widgets.memo.exported" : "marketplace.widgets.memo.exportMarkdown")}
							</span>
						</button>
					)}
					<button
						type="button"
						className="rounded-lg bg-white/8 px-2 py-1 hover:bg-white/14 transition-colors cursor-pointer"
						onClick={() => setAll(!all)}
					>
						{t(all ? "pluginQuality.memoRecent" : "pluginQuality.memoAll", { n: memos.length })}
					</button>
				</div>
			</header>
			<form
				className="flex gap-2"
				onSubmit={(event) => {
					event.preventDefault();
					if (draft.trim() && save((items) => [{ id: crypto.randomUUID(), text: draft.trim(), done: false }, ...items]))
						setDraft("");
				}}
			>
				<input
					{...focus}
					className={inputClass}
					value={draft}
					onChange={(event) => setDraft(event.target.value)}
					aria-label={t("marketplace.widgets.memo.placeholder")}
					placeholder={t("marketplace.widgets.memo.placeholder")}
				/>
				<button
					type="submit"
					aria-label={t("pluginQuality.add")}
					disabled={!draft.trim()}
					className="rounded-lg bg-amber-400 px-2 text-black disabled:opacity-40 cursor-pointer"
				>
					<PlusIcon size={14} />
				</button>
			</form>
			{all && (
				<input
					{...focus}
					className={`${inputClass} flex-none`}
					type="search"
					value={query}
					onChange={(event) => setQuery(event.target.value)}
					placeholder={t("pluginQuality.memoSearch")}
					aria-label={t("pluginQuality.memoSearch")}
				/>
			)}
			{failed && (
				<p role="alert" className="text-rose-300">
					{t("pluginQuality.memoFailed")}
				</p>
			)}
			<div className="min-h-0 flex-1 space-y-1 overflow-y-auto">
				{!visible.length && (
					<p className="py-2 text-center text-text-faint">
						{t(query && all ? "pluginQuality.noMatches" : "marketplace.widgets.memo.empty")}
					</p>
				)}
				{visible.map((item) => (
					<div key={item.id} className="flex items-center gap-2 rounded-lg bg-white/5 px-2 py-0.5">
						<input
							type="checkbox"
							checked={item.done}
							aria-label={item.text}
							onChange={(event) =>
								save((items) =>
									items.map((entry) => (entry.id === item.id ? { ...entry, done: event.target.checked } : entry)),
								)
							}
						/>
						{editing === item.id ? (
							<form
								className="flex min-w-0 flex-1 gap-2"
								onSubmit={(event) => {
									event.preventDefault();
									if (
										editText.trim() &&
										save((items) =>
											items.map((entry) => (entry.id === item.id ? { ...entry, text: editText.trim() } : entry)),
										)
									)
										setEditing(null);
								}}
							>
								<input
									{...focus}
									aria-label={t("pluginQuality.edit")}
									className={inputClass}
									value={editText}
									onChange={(event) => setEditText(event.target.value)}
								/>
								<button type="submit" aria-label={t("pluginQuality.save")}>
									<CheckIcon size={14} />
								</button>
								<button type="button" onClick={() => setEditing(null)}>
									{t("pluginQuality.cancel")}
								</button>
							</form>
						) : (
							<>
								<span
									className={`min-w-0 flex-1 wrap-anywhere ${item.done ? "text-text-faint line-through" : ""}`}
									style={{ fontSize: settings.fontSize === "large" ? 15 : undefined }}
								>
									{renderMemoMarkdown(item.text)}
								</span>
								<button
									type="button"
									aria-label={t("pluginQuality.edit")}
									onClick={() => {
										setEditing(item.id);
										setEditText(item.text);
									}}
								>
									<PencilIcon size={13} />
								</button>
							</>
						)}
						<button
							type="button"
							aria-label={t("pluginQuality.delete")}
							onClick={() => save((items) => items.filter((entry) => entry.id !== item.id))}
						>
							<Trash2Icon size={13} />
						</button>
					</div>
				))}
			</div>
		</section>
	);
}
