import {
	AlignLeftIcon,
	BookTextIcon,
	CheckIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	FileTextIcon,
	FocusIcon,
	PauseIcon,
	PlayIcon,
	PlusIcon,
	RotateCcwIcon,
	SearchIcon,
	SkipBackIcon,
	SkipForwardIcon,
	Trash2Icon,
	XIcon,
} from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button } from "../../../components/ui/button";
import { logFileOperation, pickLocalFile } from "../../../core/filePicker";
import { useT } from "../../../core/i18n";
import { useIsland } from "../../../core/island";
import { useTauriEvent } from "../../bridge";
import { setPluginActivity } from "../activity";
import { updatePluginSettings } from "../registry";
import {
	fitPrompterPages,
	markdownToPlainText,
	predominantReadingUnit,
	sentenceDurationMs,
	splitPrompterParagraphs,
	splitPrompterText,
	wrapIndex,
} from "./islandPrompterCore";
import { usePanelSummary } from "./usePanelSummary";

const ID = "com.island.island-prompter";
const ACCENT = "#B3B5FF";
const MAX_SCRIPT_CHARS = 1_000_000;
type Script = { id: string; title: string; text: string; progress: number; updatedAt: number };
type PrompterSettings = Record<string, unknown>;

const asScripts = (value: unknown): Script[] =>
	Array.isArray(value)
		? value
				.filter((item): item is Script => Boolean(item && typeof item.id === "string" && typeof item.text === "string"))
				.map((item) => ({
					...item,
					title: String(item.title || "Untitled script"),
					progress: Math.max(0, Math.trunc(Number(item.progress) || 0)),
				}))
		: [];
const customEvent = (action: string) =>
	window.dispatchEvent(new CustomEvent("island-prompter-command", { detail: action }));
function persist(settings: PrompterSettings) {
	void updatePluginSettings(ID, settings);
}
function textTitle(name: string, text: string) {
	const fromName = name.replace(/\.(txt|md)$/i, "").trim();
	return fromName || text.trim().split(/\s+/u).slice(0, 6).join(" ") || "Untitled script";
}
function moveProgress(scripts: Script[], scriptId: string, index: number): Script[] {
	return scripts.map((script) =>
		script.id === scriptId ? { ...script, progress: Math.max(0, index), updatedAt: Date.now() } : script,
	);
}
function beginSession(settings: PrompterSettings, script: Script, fromSaved: boolean) {
	const scripts = asScripts(settings.scripts);
	const index = fromSaved && settings.rememberProgress !== false ? script.progress : 0;
	const seconds = Math.max(0, Math.min(10, Number(settings.countdownSeconds ?? 3)));
	return {
		...settings,
		scripts: moveProgress(scripts, script.id, index),
		activeScriptId: script.id,
		progressIndex: index,
		sessionActive: true,
		isPlaying: settings.defaultMode !== "manual" && seconds === 0,
		countdownUntil: seconds ? Date.now() + seconds * 1000 : 0,
		sessionStartedAt: Date.now(),
		focusMode: settings.focusModeDefault === true,
	};
}

export function IslandPrompterBackground({ settings }: { settings: PrompterSettings }) {
	const settingsRef = useRef(settings);
	settingsRef.current = settings;
	const scripts = asScripts(settings.scripts);
	const activeId = String(settings.activeScriptId ?? "");
	const active = scripts.find((script) => script.id === activeId);
	const sentences = useMemo(() => splitPrompterText(active?.text ?? ""), [active?.text]);
	const session = settings.sessionActive === true && Boolean(active && sentences.length);
	const index = wrapIndex(Number(settings.progressIndex ?? active?.progress ?? 0), sentences.length);
	const compactControl = settings.isPlaying === true ? "pause" : "play";
	const t = useT();
	useTauriEvent<{ pluginId?: string; action?: string }>("plugin-shortcut", (payload) => {
		if (payload.pluginId === ID && payload.action) customEvent(payload.action);
	});

	useEffect(() => {
		const publish = () => {
			const focus = settings.focusMode === true;
			const countdown = Math.max(0, Number(settings.countdownUntil ?? 0) - Date.now());
			setPluginActivity(
				ID,
				session
					? {
							active: true,
							priority: 62,
							left: active?.title || t("islandPrompter.compactTitle"),
							right: sentences[index] || t("islandPrompter.ready"),
							shortValue: sentences[index] || t("islandPrompter.iconLabel"),
							icon: "ScrollText",
							accent: ACCENT,
							progress: sentences.length ? ((index + 1) / sentences.length) * 100 : 0,
							compactControl:
								settings.defaultMode === "manual" || (settings.countdownUntil && countdown > 0)
									? undefined
									: compactControl,
							forceExpanded: focus,
							standalonePanel: focus,
							activityKey:
								settings.autoExpand === false
									? undefined
									: `prompter:${active?.id}:${settings.sessionStartedAt ?? "resume"}`,
						}
					: null,
			);
		};
		publish();
	}, [
		session,
		active?.id,
		active?.title,
		sentences,
		index,
		compactControl,
		settings.focusMode,
		settings.countdownUntil,
		settings.sessionStartedAt,
		settings.defaultMode,
		settings.autoExpand,
		t,
	]);

	useEffect(() => {
		if (!session) return;
		const onCommand = (event: Event) => {
			const action = (event as CustomEvent<string>).detail;
			if (typeof action !== "string") return;
			const currentScripts = asScripts(settings.scripts);
			const selected = currentScripts.find((script) => script.id === String(settings.activeScriptId ?? ""));
			if (!selected) return;
			const segments = splitPrompterText(selected.text);
			const paragraphs = splitPrompterParagraphs(selected.text);
			const next = { ...settings };
			const current = wrapIndex(Number(settings.progressIndex ?? selected.progress), segments.length);
			if (action === "togglePlayback")
				next.isPlaying = settings.defaultMode === "manual" ? false : settings.isPlaying !== true;
			else if (action === "nextSentence") next.progressIndex = Math.min(segments.length - 1, current + 1);
			else if (action === "previousSentence") next.progressIndex = Math.max(0, current - 1);
			else if (action === "nextParagraph" || action === "previousParagraph") {
				const currentText = segments[current] ?? "";
				const paragraphIndex = Math.max(
					0,
					paragraphs.findIndex((paragraph) => paragraph.includes(currentText)),
				);
				const target =
					paragraphs[wrapIndex(paragraphIndex + (action === "nextParagraph" ? 1 : -1), paragraphs.length)] ?? "";
				const at = segments.findIndex((part) => target.includes(part));
				next.progressIndex = at < 0 ? current : at;
			} else if (action === "faster") next.speed = Math.min(1000, Number(settings.speed ?? 180) + 10);
			else if (action === "slower") next.speed = Math.max(20, Number(settings.speed ?? 180) - 10);
			else if (action === "restart" || action === "restartAndPlay") {
				next.progressIndex = 0;
				next.isPlaying = settings.defaultMode === "auto";
			} else if (action === "toggleFocus") next.focusMode = settings.focusMode !== true;
			else if (action === "stop") {
				next.sessionActive = false;
				next.isPlaying = false;
				next.focusMode = false;
			} else return;
			const newIndex = wrapIndex(Number(next.progressIndex ?? current), segments.length);
			next.scripts = moveProgress(currentScripts, selected.id, newIndex);
			persist(next);
			window.dispatchEvent(new CustomEvent("island-prompter-state", { detail: next }));
		};
		window.addEventListener("island-prompter-command", onCommand);
		return () => {
			window.removeEventListener("island-prompter-command", onCommand);
		};
	}, [session, settings]);

	const countdownDeadline = Number(settings.countdownUntil ?? 0);
	useEffect(() => {
		const deadline = countdownDeadline;
		if (!session || deadline <= 0) return;
		const timer = window.setTimeout(
			() => {
				const current = settingsRef.current;
				const next = { ...current, countdownUntil: 0, isPlaying: current.defaultMode !== "manual" };
				persist(next);
			},
			Math.max(0, deadline - Date.now()),
		);
		return () => window.clearTimeout(timer);
	}, [session, countdownDeadline]);
	useEffect(() => () => setPluginActivity(ID, null), []);

	return null;
}

function PrompterCompactControl({ action }: { action: "play" | "pause" }) {
	const Icon = action === "pause" ? PauseIcon : PlayIcon;
	return (
		<button
			type="button"
			aria-label={action === "pause" ? "Pause prompter" : "Resume prompter"}
			className="grid size-7 shrink-0 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20"
			onClick={(event) => {
				event.stopPropagation();
				customEvent("togglePlayback");
			}}
		>
			<Icon size={13} fill={action === "play" ? "currentColor" : "none"} />
		</button>
	);
}

export function IslandPrompterWidget({ settings }: { settings: PrompterSettings }) {
	const t = useT();
	const island = useIsland();
	const [local, setLocal] = useState(settings);
	const scripts = useMemo(() => asScripts(local.scripts), [local.scripts]);
	const activeId = String(local.activeScriptId ?? "");
	const script = scripts.find((item) => item.id === activeId);
	const sentences = useMemo(() => splitPrompterText(script?.text ?? ""), [script?.text]);
	const paragraphs = useMemo(() => splitPrompterParagraphs(script?.text ?? ""), [script?.text]);
	const index = wrapIndex(Number(local.progressIndex ?? script?.progress ?? 0), sentences.length);
	const mode = String(local.defaultMode ?? "auto");
	const focus = local.focusMode === true;
	const scriptId = script?.id;
	const [hovered, setHovered] = useState(false);
	const [clockNow, setClockNow] = useState(Date.now());
	const viewportRef = useRef<HTMLDivElement>(null);
	const measureRef = useRef<HTMLParagraphElement>(null);
	const [fit, setFit] = useState<{ text: string; pages: string[] }>();
	const [readingPage, setReadingPage] = useState({ index: -1, page: 0 });
	const localRef = useRef(local);
	localRef.current = local;
	const previousIslandMode = useRef(island.mode);
	const current = sentences[index] ?? "";
	const previous = sentences[index - 1] ?? "";
	const next = sentences[index + 1] ?? "";
	const active = Boolean(script && sentences.length && local.sessionActive === true);
	usePanelSummary("com.island.island-prompter", !active);
	const fontSize = Math.max(20, Math.min(46, Number(local.fontSize ?? 30)));
	const lineHeight = Math.max(1.15, Math.min(2, Number(local.lineSpacing ?? 1.4)));
	const fontWeight = Number(local.fontWeight ?? 550);
	const showNeighbors = local.showNeighbors !== false;
	const pages = fit?.text === current ? fit.pages : undefined;
	const pageIndex = Math.min((pages?.length ?? 1) - 1, readingPage.index === index ? readingPage.page : 0);

	useLayoutEffect(() => {
		const viewport = viewportRef.current;
		const measure = measureRef.current;
		if (!active || !viewport || !measure) return;
		Object.assign(measure.style, {
			fontSize: `${fontSize}px`,
			lineHeight: String(lineHeight),
			fontWeight: String(fontWeight),
		});
		const resize = () => {
			if (!viewport.clientWidth || !viewport.clientHeight) return;
			const available = viewport.clientHeight;
			const result = fitPrompterPages(current, (candidate) => {
				measure.textContent = candidate;
				return measure.offsetHeight <= available;
			});
			measure.textContent = "";
			setFit((prior) =>
				prior?.text === current &&
				prior.pages.length === result.length &&
				prior.pages.every((page, i) => page === result[i])
					? prior
					: { text: current, pages: result },
			);
		};
		const observer = new ResizeObserver(resize);
		observer.observe(viewport);
		resize();
		return () => observer.disconnect();
	}, [active, current, fontSize, fontWeight, lineHeight]);

	useEffect(() => setLocal(settings), [settings]);
	useEffect(() => {
		const receive = (event: Event) => setLocal((event as CustomEvent<PrompterSettings>).detail);
		window.addEventListener("island-prompter-state", receive);
		return () => window.removeEventListener("island-prompter-state", receive);
	}, []);
	useEffect(() => {
		if (!active || !scriptId || !pages || local.isPlaying !== true || mode !== "auto" || island.mode !== "expanded")
			return;
		const timer = window.setTimeout(
			() => {
				if (pageIndex + 1 < pages.length) {
					setReadingPage({ index, page: pageIndex + 1 });
					return;
				}
				const nextIndex = Math.min(sentences.length - 1, index + 1);
				setReadingPage({ index: nextIndex, page: 0 });
				const updatedScripts = moveProgress(scripts, scriptId, nextIndex);
				const value = {
					...local,
					scripts: updatedScripts,
					progressIndex: nextIndex,
					isPlaying: nextIndex !== index,
				};
				setLocal(value);
				persist(value);
			},
			sentenceDurationMs(pages[pageIndex], Number(local.speed ?? 180), "auto"),
		);
		return () => window.clearTimeout(timer);
	}, [active, scriptId, local, mode, index, pageIndex, pages, sentences.length, island.mode, scripts]);
	useEffect(() => {
		const wasExpanded = previousIslandMode.current === "expanded";
		previousIslandMode.current = island.mode;
		if (!wasExpanded || island.mode === "expanded" || local.isPlaying !== true || !scriptId) return;
		const value = { ...local, isPlaying: false };
		setLocal(value);
		persist(value);
	}, [island.mode, local.isPlaying, scriptId, local]);
	useEffect(() => {
		if (Number(local.countdownUntil ?? 0) <= Date.now()) return;
		const timer = window.setInterval(() => setClockNow(Date.now()), 1000);
		return () => window.clearInterval(timer);
	}, [local.countdownUntil]);
	useEffect(
		() => () => {
			if (localRef.current.sessionActive === true) persist({ ...localRef.current, isPlaying: false });
		},
		[],
	);
	useEffect(() => {
		island.keepOpen(active && focus, "island-prompter-focus");
		return () => island.keepOpen(false, "island-prompter-focus");
	}, [active, focus, island.keepOpen]);

	if (!script || !active)
		return (
			<div className="grid h-full place-items-center text-sm text-white/45">{t("islandPrompter.noActiveScript")}</div>
		);
	const setProgress = (at: number) => {
		const newIndex = wrapIndex(at, sentences.length);
		setReadingPage({ index: newIndex, page: 0 });
		const value = {
			...local,
			progressIndex: newIndex,
			scripts: moveProgress(scripts, script.id, newIndex),
			isPlaying: false,
		};
		setLocal(value);
		persist(value);
	};
	const command = (action: string) => customEvent(action);
	const goParagraph = (direction: number) => {
		const paragraph = paragraphs.findIndex((item) => item.includes(current));
		const target = paragraphs[wrapIndex(Math.max(0, paragraph) + direction, paragraphs.length)] ?? "";
		const targetIndex = sentences.findIndex((item) => target.includes(item));
		setProgress(targetIndex < 0 ? index : targetIndex);
	};
	const pageCount = pages?.length ?? 1;
	const done = index >= sentences.length - 1 && pageIndex >= pageCount - 1 && local.isPlaying !== true;
	const turn = (direction: number) => {
		const target = pageIndex + direction;
		if (target < 0 || target >= pageCount) {
			if (index + direction >= 0 && index + direction < sentences.length) {
				setProgress(index + direction);
				if (direction < 0) setReadingPage({ index: index - 1, page: Number.POSITIVE_INFINITY });
			}
			return;
		}
		setReadingPage({ index, page: target });
		if (local.isPlaying === true) {
			const value = { ...local, isPlaying: false };
			setLocal(value);
			persist(value);
		}
	};
	const textStyle = {
		fontSize,
		lineHeight,
		fontWeight,
		textAlign: String(local.alignment ?? "left") as "left" | "center" | "right",
	} as const;

	return (
		<section
			className="group relative flex h-full min-h-0 flex-col gap-2 px-5 py-3 text-white"
			onMouseEnter={() => setHovered(true)}
			onMouseLeave={() => setHovered(false)}
			onWheel={(event) => {
				if (event.deltaY) {
					turn(event.deltaY > 0 ? 1 : -1);
				}
			}}
		>
			{!focus && (
				<header className="flex shrink-0 items-center justify-between gap-3 text-xs text-white/55">
					<div className="flex min-w-0 items-center gap-2">
						<BookTextIcon size={14} className="shrink-0 text-[#B3B5FF]" />
						<span className="truncate font-medium text-white/85">{script.title}</span>
					</div>
					<span className="shrink-0 tabular-nums">
						{Number(local.countdownUntil ?? 0) > clockNow
							? `${Math.ceil((Number(local.countdownUntil) - clockNow) / 1000)}s`
							: `${Math.min(index + 1, sentences.length)} / ${sentences.length}`}
					</span>
				</header>
			)}
			{!focus && showNeighbors && previous && <p className="line-clamp-1 shrink-0 text-xs text-white/30">{previous}</p>}
			<div ref={viewportRef} className="relative flex min-h-0 flex-1 flex-col justify-center">
				<p
					ref={measureRef}
					aria-hidden="true"
					className="invisible pointer-events-none absolute inset-x-0 top-0 wrap-anywhere"
				/>
				<motion.p
					key={`${script.id}:${index}:${pageIndex}`}
					initial={{ opacity: 0 }}
					animate={{ opacity: local.highlightCurrent === false ? 0.82 : 1 }}
					transition={{ duration: 0.16 }}
					style={textStyle}
					className="shrink-0 wrap-anywhere text-white"
				>
					{pages?.[pageIndex]}
				</motion.p>
			</div>
			{!focus && showNeighbors && next && <p className="line-clamp-1 shrink-0 text-xs text-white/42">{next}</p>}
			{local.showProgress !== false && (
				<div className="h-px shrink-0 overflow-hidden bg-white/12">
					<div
						className="h-full bg-[#B3B5FF] transition-[width] duration-300"
						style={{ width: `${((index + (pageIndex + 1) / pageCount) / sentences.length) * 100}%` }}
					/>
				</div>
			)}
			<div
				className={`flex shrink-0 items-center justify-center gap-2 transition-opacity ${focus && pageCount === 1 && !hovered ? "opacity-0 focus-within:opacity-100" : "opacity-100"}`}
			>
				<button
					type="button"
					title={t("islandPrompter.previousParagraph")}
					className="grid size-8 place-items-center rounded-full text-white/60 hover:bg-white/10"
					onClick={() => goParagraph(-1)}
				>
					<SkipBackIcon size={15} />
				</button>
				<button
					type="button"
					title={pageCount > 1 ? t("pluginQuality.previousPage") : t("islandPrompter.previousSentence")}
					className="grid size-8 place-items-center rounded-full text-white/70 hover:bg-white/10"
					onClick={() => turn(-1)}
				>
					<ChevronLeftIcon size={17} />
				</button>
				{pageCount > 1 && (
					<span className="text-xs tabular-nums text-white/55">
						{pageIndex + 1} / {pageCount}
					</span>
				)}
				{mode === "auto" && (
					<button
						type="button"
						title={local.isPlaying === true ? t("islandPrompter.pause") : t("islandPrompter.play")}
						className="grid size-10 place-items-center rounded-full bg-[#B3B5FF] text-[#171821] hover:brightness-110"
						onClick={() => {
							if (done) command("restartAndPlay");
							else command("togglePlayback");
						}}
					>
						{local.isPlaying === true ? <PauseIcon size={16} /> : <PlayIcon size={16} fill="currentColor" />}
					</button>
				)}
				<button
					type="button"
					title={pageCount > 1 ? t("pluginQuality.nextPage") : t("islandPrompter.nextSentence")}
					className="grid size-8 place-items-center rounded-full text-white/70 hover:bg-white/10"
					onClick={() => turn(1)}
				>
					<ChevronRightIcon size={17} />
				</button>
				<button
					type="button"
					title={t("islandPrompter.nextParagraph")}
					className="grid size-8 place-items-center rounded-full text-white/60 hover:bg-white/10"
					onClick={() => goParagraph(1)}
				>
					<SkipForwardIcon size={15} />
				</button>
				<button
					type="button"
					title={t("islandPrompter.focusMode")}
					className="grid size-8 place-items-center rounded-full text-white/55 hover:bg-white/10"
					onClick={() => {
						const value = { ...local, focusMode: !focus };
						setLocal(value);
						persist(value);
					}}
				>
					<FocusIcon size={15} />
				</button>
				<button
					type="button"
					title={t("islandPrompter.stop")}
					className="grid size-8 place-items-center rounded-full text-white/45 hover:bg-white/10"
					onClick={() => command("stop")}
				>
					<XIcon size={15} />
				</button>
			</div>
		</section>
	);
}

export function IslandPrompterConfigure({
	settings,
	onChange,
}: {
	settings: PrompterSettings;
	onChange: (key: string, value: unknown) => void;
}) {
	const t = useT();
	const scripts = asScripts(settings.scripts);
	const [selected, setSelected] = useState(() =>
		String(settings.activeScriptId ?? asScripts(settings.scripts)[0]?.id ?? ""),
	);
	const [query, setQuery] = useState("");
	const [draftTitle, setDraftTitle] = useState("");
	const [draftText, setDraftText] = useState("");
	const [message, setMessage] = useState("");
	const [busy, setBusy] = useState(false);
	const filtered = scripts.filter((script) =>
		`${script.title}\n${script.text}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
	);
	const current = scripts.find((script) => script.id === selected);
	const currentId = current?.id;
	const currentTitle = current?.title;
	const currentText = current?.text;
	useEffect(() => {
		if (currentId) {
			setDraftTitle(currentTitle ?? "");
			setDraftText(currentText ?? "");
		}
	}, [currentId, currentTitle, currentText]);
	const saveScripts = (value: Script[]) => onChange("scripts", value);
	const saveDraft = () => {
		if (!current) return;
		const text = draftText.slice(0, MAX_SCRIPT_CHARS);
		const value = scripts.map((script) =>
			script.id === current.id
				? {
						...script,
						title: draftTitle.trim() || "Untitled script",
						text,
						updatedAt: Date.now(),
						progress: Math.min(script.progress, Math.max(0, splitPrompterText(text).length - 1)),
					}
				: script,
		);
		saveScripts(value);
		setMessage(t("islandPrompter.saved"));
	};
	const createScript = () => {
		const fresh: Script = {
			id: crypto.randomUUID(),
			title: t("islandPrompter.newScript"),
			text: "",
			progress: 0,
			updatedAt: Date.now(),
		};
		saveScripts([...scripts, fresh]);
		setSelected(fresh.id);
	};
	const importScript = async () => {
		setBusy(true);
		logFileOperation("prompter-import", "started");
		try {
			const file = await pickLocalFile("text", ".txt,.md", 3_000_000);
			if (!file) {
				logFileOperation("prompter-import", "cancelled");
				return;
			}
			const raw = await file.text();
			const plain = file.name.toLocaleLowerCase().endsWith(".md")
				? markdownToPlainText(raw)
				: raw.replace(/\r\n?/g, "\n").trim();
			if (!plain) throw Error(t("islandPrompter.emptyImport"));
			if (plain.length > MAX_SCRIPT_CHARS) throw Error(t("islandPrompter.scriptTooLong"));
			const fresh: Script = {
				id: crypto.randomUUID(),
				title: textTitle(file.name, plain),
				text: plain,
				progress: 0,
				updatedAt: Date.now(),
			};
			saveScripts([...scripts, fresh]);
			setSelected(fresh.id);
			logFileOperation("prompter-import", "completed");
		} catch (error) {
			const detail = error instanceof Error ? error.message : String(error);
			setMessage(detail);
			logFileOperation("prompter-import", "failed");
		} finally {
			setBusy(false);
		}
	};
	const start = (fromSaved: boolean) => {
		if (!current || !splitPrompterText(draftText).length) {
			setMessage(t("islandPrompter.addTextFirst"));
			return;
		}
		const saved = {
			...current,
			title: draftTitle.trim() || t("islandPrompter.untitled"),
			text: draftText.slice(0, MAX_SCRIPT_CHARS),
			updatedAt: Date.now(),
		};
		const nextScripts = scripts.map((script) => (script.id === saved.id ? saved : script));
		const state = beginSession({ ...settings, scripts: nextScripts }, saved, fromSaved);
		void updatePluginSettings(ID, state);
	};
	const duplicate = () => {
		if (!current) return;
		const source = {
			...current,
			title: draftTitle.trim() || t("islandPrompter.untitled"),
			text: draftText.slice(0, MAX_SCRIPT_CHARS),
			updatedAt: Date.now(),
		};
		const copy = {
			...source,
			id: crypto.randomUUID(),
			title: `${source.title} (${t("islandPrompter.copySuffix")})`,
			progress: 0,
		};
		saveScripts([...scripts.map((script) => (script.id === source.id ? source : script)), copy]);
		setSelected(copy.id);
	};
	const remove = () => {
		if (!current) return;
		const remain = scripts.filter((script) => script.id !== current.id);
		saveScripts(remain);
		if (settings.activeScriptId === current.id) {
			onChange("sessionActive", false);
			onChange("isPlaying", false);
		}
		setSelected(remain[0]?.id ?? "");
	};
	return (
		<div className="grid min-h-0 gap-5 text-sm">
			<section className="grid gap-3">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<div>
						<h3 className="font-semibold text-text">{t("islandPrompter.scriptsTitle")}</h3>
						<p className="text-xs text-text-dim">{t("islandPrompter.scriptsDescription")}</p>
					</div>
					<div className="flex gap-2">
						<Button onClick={createScript}>
							<PlusIcon size={14} />
							{t("islandPrompter.newScript")}
						</Button>
						<Button onClick={() => void importScript()} disabled={busy}>
							<FileTextIcon size={14} />
							{busy ? t("islandPrompter.importing") : t("islandPrompter.import")}
						</Button>
					</div>
				</div>
				<label className="flex items-center gap-2 rounded-xl bg-card px-3">
					<SearchIcon size={15} className="text-text-dim" />
					<input
						value={query}
						onChange={(event) => setQuery(event.target.value)}
						placeholder={t("islandPrompter.searchScripts")}
						className="h-9 min-w-0 flex-1 bg-transparent outline-none"
					/>
				</label>
				<div className="grid max-h-32 gap-1 overflow-y-auto">
					{filtered.map((item) => (
						<button
							type="button"
							key={item.id}
							onClick={() => setSelected(item.id)}
							className={`flex min-w-0 items-center gap-2 rounded-lg px-3 py-2 text-left ${selected === item.id ? "bg-[#B3B5FF]/15 text-text" : "text-text-dim hover:bg-white/5"}`}
						>
							<BookTextIcon size={14} />
							<span className="min-w-0 flex-1 truncate">{item.title}</span>
							<span className="shrink-0 text-[10px]">{splitPrompterText(item.text).length}</span>
						</button>
					))}
					{!filtered.length && <p className="px-3 py-3 text-xs text-text-dim">{t("islandPrompter.noScripts")}</p>}
				</div>
				{current && (
					<div className="grid gap-2 rounded-xl bg-card p-3">
						<input
							aria-label={t("islandPrompter.scriptName")}
							value={draftTitle}
							maxLength={100}
							onChange={(event) => setDraftTitle(event.target.value)}
							onBlur={saveDraft}
							className="h-9 rounded-lg bg-white/5 px-3 font-medium outline-none focus:ring-1 focus:ring-[#B3B5FF]"
						/>
						<textarea
							aria-label={t("islandPrompter.scriptText")}
							value={draftText}
							maxLength={MAX_SCRIPT_CHARS}
							onChange={(event) => setDraftText(event.target.value)}
							onBlur={saveDraft}
							rows={5}
							className="min-h-24 resize-y rounded-lg bg-white/5 px-3 py-2 outline-none focus:ring-1 focus:ring-[#B3B5FF]"
						/>
						<div className="flex flex-wrap items-center justify-between gap-2">
							<span className="text-[11px] text-text-dim">
								{draftText.length.toLocaleString()} / {MAX_SCRIPT_CHARS.toLocaleString()}
							</span>
							<div className="flex gap-1">
								<Button onClick={duplicate}>
									<AlignLeftIcon size={13} />
									{t("islandPrompter.duplicate")}
								</Button>
								<Button onClick={remove}>
									<Trash2Icon size={13} />
									{t("islandPrompter.delete")}
								</Button>
								<Button onClick={saveDraft}>
									<CheckIcon size={13} />
									{t("islandPrompter.save")}
								</Button>
								<Button onClick={() => start(true)} disabled={!draftText.trim()}>
									<PlayIcon size={13} />
									{t("islandPrompter.continue")}
								</Button>
								<Button onClick={() => start(false)} disabled={!draftText.trim()}>
									<RotateCcwIcon size={13} />
									{t("islandPrompter.startFromBeginning")}
								</Button>
							</div>
						</div>
					</div>
				)}
				{message && (
					<p role="status" className="text-xs text-text-dim">
						{message}
					</p>
				)}
			</section>
			<section className="grid gap-3 border-t border-white/8 pt-4">
				<h3 className="font-semibold text-text">{t("islandPrompter.playbackTitle")}</h3>
				<label className="flex items-center justify-between gap-3">
					{t("islandPrompter.defaultMode")}
					<select
						value={String(settings.defaultMode ?? "auto")}
						onChange={(event) => onChange("defaultMode", event.target.value)}
						className="rounded-lg bg-card px-3 py-2"
					>
						<option value="auto">{t("islandPrompter.autoScroll")}</option>
						<option value="manual">{t("islandPrompter.manual")}</option>
					</select>
				</label>
				<label className="grid grid-cols-[1fr_auto] items-center gap-3">
					{t("islandPrompter.speed")}
					<span className="font-mono tabular-nums">
						{Number(settings.speed ?? 180)} {predominantReadingUnit(draftText) === "cpm" ? "CPM" : "WPM"}
					</span>
					<input
						type="range"
						min={20}
						max={600}
						step={5}
						value={Number(settings.speed ?? 180)}
						onChange={(event) => onChange("speed", Number(event.target.value))}
						className="col-span-2 w-full accent-[#B3B5FF]"
					/>
				</label>
				<label className="flex items-center justify-between gap-3">
					{t("islandPrompter.countdown")}
					<select
						value={Number(settings.countdownSeconds ?? 3)}
						onChange={(event) => onChange("countdownSeconds", Number(event.target.value))}
						className="rounded-lg bg-card px-3 py-2"
					>
						<option value={0}>{t("islandPrompter.off")}</option>
						<option value={3}>3 s</option>
						<option value={5}>5 s</option>
						<option value={10}>10 s</option>
					</select>
				</label>
				{(
					[
						["rememberProgress", "rememberProgress"],
						["autoExpand", "autoExpand"],
						["focusModeDefault", "focusModeDefault"],
					] as const
				).map(([key, label]) => (
					<label key={key} className="flex items-center justify-between gap-3">
						{t(`islandPrompter.${label}`)}
						<input
							type="checkbox"
							checked={key === "focusModeDefault" ? settings[key] === true : settings[key] !== false}
							onChange={(event) => onChange(key, event.target.checked)}
							className="accent-[#7777E8]"
						/>
					</label>
				))}
			</section>
			<section className="grid gap-3 border-t border-white/8 pt-4">
				<h3 className="font-semibold text-text">{t("islandPrompter.appearanceTitle")}</h3>
				<label className="flex items-center justify-between">
					{t("islandPrompter.fontSize")}
					<input
						type="number"
						min={20}
						max={46}
						value={Number(settings.fontSize ?? 30)}
						onChange={(event) => onChange("fontSize", Math.max(20, Math.min(46, Number(event.target.value))))}
						className="w-20 rounded-lg bg-card px-2 py-1.5"
					/>
				</label>
				<label className="flex items-center justify-between">
					{t("islandPrompter.lineSpacing")}
					<input
						type="number"
						min={1.15}
						max={2}
						step={0.05}
						value={Number(settings.lineSpacing ?? 1.4)}
						onChange={(event) => onChange("lineSpacing", Math.max(1.15, Math.min(2, Number(event.target.value))))}
						className="w-20 rounded-lg bg-card px-2 py-1.5"
					/>
				</label>
				<label className="flex items-center justify-between">
					{t("islandPrompter.alignment")}
					<select
						value={String(settings.alignment ?? "left")}
						onChange={(event) => onChange("alignment", event.target.value)}
						className="rounded-lg bg-card px-3 py-2"
					>
						<option value="left">{t("islandPrompter.alignLeft")}</option>
						<option value="center">{t("islandPrompter.alignCenter")}</option>
						<option value="right">{t("islandPrompter.alignRight")}</option>
					</select>
				</label>
				{(
					[
						["fontWeight", "fontWeight", 400, 700, 50],
						["showNeighbors", "showNeighbors", 0, 1, 1],
						["highlightCurrent", "highlightCurrent", 0, 1, 1],
						["showProgress", "showProgress", 0, 1, 1],
					] as const
				).map(([key, label]) => (
					<label key={key} htmlFor={`prompter-setting-${key}`} className="flex items-center justify-between">
						{t(`islandPrompter.${label}`)}
						{key === "fontWeight" ? (
							<input
								id={`prompter-setting-${key}`}
								type="range"
								min={400}
								max={700}
								step={50}
								value={Number(settings[key] ?? 550)}
								onChange={(event) => onChange(key, Number(event.target.value))}
								className="w-32 accent-[#B3B5FF]"
							/>
						) : (
							<input
								id={`prompter-setting-${key}`}
								type="checkbox"
								checked={settings[key] !== false}
								onChange={(event) => onChange(key, event.target.checked)}
								className="accent-[#7777E8]"
							/>
						)}
					</label>
				))}
			</section>
			<section className="grid gap-2 border-t border-white/8 pt-4">
				<h3 className="font-semibold text-text">{t("shortcuts.title")}</h3>
				<p className="text-xs text-text-dim">{t("islandPrompter.shortcutsHint")}</p>
			</section>
		</div>
	);
}

export function IslandPrompterCompactControl({ action }: { action: "play" | "pause" }) {
	return <PrompterCompactControl action={action} />;
}
