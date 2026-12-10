import { emit } from "@tauri-apps/api/event";
import { CheckIcon, CopyIcon, ImagePlusIcon, MicIcon, SearchIcon, SquareIcon, Trash2Icon, XIcon } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { type CSSProperties, type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { command, isTauri } from "../../../core/bridge";
import { logFileOperation, pickLocalFile } from "../../../core/filePicker";
import { useT } from "../../../core/i18n";
import { useIsland } from "../../../core/island";
import { GlassOrb } from "../../../modules/island-intelligence/GlassOrb";

import { useSurfaceMotion } from "./siri/SurfaceMotion";

type Role = "user" | "assistant";
type ChatMessage = {
	id: string;
	role: Role;
	text: string;
	imageDataUrl?: string;
	streaming?: boolean;
	error?: boolean;
};
type StreamEvent = { requestId: string; delta?: string; error?: string; done: boolean; latencyMs?: number };
type Provider = "openai" | "gemini" | "qwen" | "deepseek" | "custom";
const HISTORY_KEY = "island.island-intelligence.history.v1";
const str = (settings: Record<string, unknown>, key: string, fallback = "") => String(settings[key] ?? fallback);
const on = (settings: Record<string, unknown>, key: string, fallback = false) =>
	settings[key] === true || (settings[key] === undefined && fallback);

export function IslandIntelligenceWidget({ settings }: { settings: Record<string, unknown> }) {
	const t = useT();
	const { keepOpen, collapse } = useIsland();
	const scrollRef = useRef<HTMLDivElement>(null);
	useEffect(() => () => keepOpen(false, "island-intelligence"), [keepOpen]);
	const [messages, setMessages] = useState<ChatMessage[]>(() => {
		if (!on(settings, "conversationHistory")) return [];
		try {
			const saved = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
			return Array.isArray(saved) ? saved.slice(-40).map((row) => ({ ...row, imageDataUrl: undefined })) : [];
		} catch {
			return [];
		}
	});
	const [draft, setDraft] = useState("");
	const [entry, setEntry] = useState<"orb" | "typing" | "answer">("orb");
	const [image, setImage] = useState<{ dataUrl: string; name: string }>();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [copied, setCopied] = useState("");
	const [listening, setListening] = useState(false);
	const [speaking, setSpeaking] = useState(false);
	const [voiceLevel, setVoiceLevel] = useState(0);
	const recorder = useRef<MediaRecorder | undefined>(undefined);
	const mediaStream = useRef<MediaStream | undefined>(undefined);
	const audioContext = useRef<AudioContext | undefined>(undefined);
	const speechAudio = useRef<HTMLAudioElement | undefined>(undefined);
	const speechUrl = useRef<string | undefined>(undefined);
	const speechContext = useRef<AudioContext | undefined>(undefined);
	const speechFrame = useRef(0);
	const dismissTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const finishEffectRef = useRef<(delay?: number) => void>(() => {});
	const playResponseAudioRef = useRef<(text: string) => Promise<void>>(async () => {});
	const animationFrame = useRef(0);
	const lastMeterUpdate = useRef(0);
	const requestId = useRef("");
	const responseText = useRef("");
	const streamReady = useRef<Promise<() => void> | undefined>(undefined);
	const settingsRef = useRef(settings);
	settingsRef.current = settings;
	const inputRef = useRef<HTMLTextAreaElement>(null);
	useEffect(() => {
		const activate = () => {
			if (document.documentElement.dataset.islandIntelligenceShortcut !== "1") return;
			delete document.documentElement.dataset.islandIntelligenceShortcut;
			setEntry("orb");
			inputRef.current?.focus();
		};
		window.addEventListener("island-intelligence-text-entry", activate);
		activate();
		return () => window.removeEventListener("island-intelligence-text-entry", activate);
	}, []);
	const provider = str(settings, "provider", "openai") as Provider;
	const providerRef = useRef(provider);
	providerRef.current = provider;
	const [systemReduceMotion, setSystemReduceMotion] = useState(
		() => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
	);
	useEffect(() => {
		const media = window.matchMedia("(prefers-reduced-motion: reduce)");
		const sync = () => setSystemReduceMotion(media.matches);
		media.addEventListener("change", sync);
		sync();
		return () => media.removeEventListener("change", sync);
	}, []);
	const reduceMotion = on(settings, "reduceMotion") || Boolean(systemReduceMotion);
	const historyEnabled = on(settings, "conversationHistory");
	const voiceSupported = provider === "openai";
	const orbUsesVoice =
		str(settings, "defaultInputMethod") === "voice" &&
		voiceSupported &&
		on(settings, "voiceInput") &&
		on(settings, "allowMicrophone");
	const orbLabel = t(
		listening
			? "pluginQuality.islandIntelligence.stopListening"
			: orbUsesVoice && !busy && !speaking
				? "pluginQuality.islandIntelligence.voiceInput"
				: "pluginQuality.islandIntelligence.promptPlaceholder",
	);

	useEffect(() => {
		if (!historyEnabled) {
			localStorage.removeItem(HISTORY_KEY);
			return;
		}
		try {
			localStorage.setItem(
				HISTORY_KEY,
				JSON.stringify(
					messages
						.filter((m) => !m.streaming)
						.slice(-40)
						.map(({ id, role, text }) => ({ id, role, text })),
				),
			);
		} catch {
			setError(t("pluginQuality.islandIntelligence.storageError"));
		}
	}, [historyEnabled, messages, t]);

	useEffect(() => {
		const element = scrollRef.current;
		if (element && messages.length > 0) element.scrollTop = element.scrollHeight;
	}, [messages]);

	useEffect(
		() => () => {
			if (dismissTimer.current) clearTimeout(dismissTimer.current);
			if (requestId.current)
				void command("island_intelligence_cancel", { requestId: requestId.current }).catch(() => {});
			if (recorder.current && recorder.current.state !== "inactive") recorder.current.onstop = null;
			cancelAnimationFrame(animationFrame.current);
			mediaStream.current?.getTracks().forEach((track) => {
				track.stop();
			});
			void audioContext.current?.close().catch(() => {});
			cancelAnimationFrame(speechFrame.current);
			if (speechAudio.current) {
				speechAudio.current.pause();
				speechAudio.current.src = "";
			}
			void speechContext.current?.close().catch(() => {});
			if (speechUrl.current) URL.revokeObjectURL(speechUrl.current);
			if (isTauri) void command("island_intelligence_set_audio_capture", { active: false }).catch(() => {});
			if (isTauri) void emit("island-intelligence://audio-level", 0).catch(() => {});
			if (isTauri) void command("island_intelligence_stop_effect").catch(() => {});
		},
		[],
	);

	function stopMicrophone() {
		cancelAnimationFrame(animationFrame.current);
		if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
		recorder.current = undefined;
		mediaStream.current?.getTracks().forEach((track) => {
			track.stop();
		});
		mediaStream.current = undefined;
		void audioContext.current?.close().catch(() => {});
		audioContext.current = undefined;
		setVoiceLevel(0);
		setListening(false);
		if (isTauri) void command("island_intelligence_set_audio_capture", { active: false }).catch(() => {});
		if (isTauri) void emit("island-intelligence://audio-level", 0).catch(() => {});
	}

	function finishEffect(delay = 500) {
		if (!isTauri) return;
		if (dismissTimer.current) clearTimeout(dismissTimer.current);
		void emit("island-intelligence://state", "dismissing").catch(() => {});
		dismissTimer.current = setTimeout(() => {
			void command("island_intelligence_stop_effect").catch(() => {});
		}, delay);
	}
	finishEffectRef.current = finishEffect;

	function stopSpeech() {
		cancelAnimationFrame(speechFrame.current);
		if (speechAudio.current) {
			speechAudio.current.onended = null;
			speechAudio.current.onerror = null;
			speechAudio.current.pause();
			speechAudio.current.src = "";
			speechAudio.current = undefined;
		}
		void speechContext.current?.close().catch(() => {});
		speechContext.current = undefined;
		if (speechUrl.current) URL.revokeObjectURL(speechUrl.current);
		speechUrl.current = undefined;
		setSpeaking(false);
		setVoiceLevel(0);
		if (isTauri) void emit("island-intelligence://audio-level", 0).catch(() => {});
	}

	async function playResponseAudio(text: string) {
		const current = settingsRef.current;
		if (!on(current, "voiceResponse") || providerRef.current !== "openai") {
			finishEffect(900);
			return;
		}
		try {
			void emit("island-intelligence://state", "speaking").catch(() => {});
			const base64 = await command<string>("island_intelligence_speak", { text: text.slice(0, 24_000) });
			const bytes = Uint8Array.from(atob(base64), (value) => value.charCodeAt(0));
			const url = URL.createObjectURL(new Blob([bytes], { type: "audio/mpeg" }));
			speechUrl.current = url;
			const audio = new Audio(url);
			speechAudio.current = audio;
			const sinkId = str(current, "audioOutputDevice");
			const output = audio as HTMLAudioElement & { setSinkId?: (deviceId: string) => Promise<void> };
			if (sinkId && output.setSinkId) await output.setSinkId(sinkId);
			const context = new AudioContext();
			speechContext.current = context;
			const analyser = context.createAnalyser();
			analyser.fftSize = 512;
			const source = context.createMediaElementSource(audio);
			source.connect(analyser);
			analyser.connect(context.destination);
			const values = new Uint8Array(analyser.frequencyBinCount);
			let lastEmit = 0;
			const meter = (now: number) => {
				analyser.getByteTimeDomainData(values);
				let sum = 0;
				for (const value of values) sum += (value - 128) ** 2;
				if (now - lastEmit > 80) {
					lastEmit = now;
					setVoiceLevel(Math.min(1, Math.sqrt(sum / values.length) / 38));
				}
				speechFrame.current = requestAnimationFrame(meter);
			};
			const finish = () => {
				stopSpeech();
				finishEffect();
			};
			audio.onended = finish;
			audio.onerror = finish;
			setSpeaking(true);
			setBusy(false);
			await context.resume();
			await audio.play();
			meter(performance.now());
		} catch (cause) {
			setError(String(cause));
			setBusy(false);
			finishEffect();
		}
	}
	playResponseAudioRef.current = playResponseAudio;

	const receiveChunk = useCallback((event: StreamEvent) => {
		if (event.requestId !== requestId.current) return;
		if (event.delta) {
			responseText.current += event.delta;
			setMessages((current) =>
				current.map((row) => (row.id === event.requestId ? { ...row, text: row.text + event.delta } : row)),
			);
		}
		if (event.error) {
			setError(event.error);
			setMessages((current) =>
				current.map((row) => (row.id === event.requestId ? { ...row, error: true, streaming: false } : row)),
			);
			finishEffectRef.current(0);
		}
		if (event.done) {
			if (!on(settingsRef.current, "voiceResponse") || providerRef.current !== "openai" || event.error) setBusy(false);
			else void playResponseAudioRef.current(responseText.current);
			requestId.current = "";
		}
	}, []);

	useEffect(() => {
		let unlisten: (() => void) | undefined;
		let live = true;
		if (!isTauri) return;
		streamReady.current = import("@tauri-apps/api/event").then(({ listen }) =>
			listen<StreamEvent>("island-intelligence://stream", (event) => receiveChunk(event.payload)),
		);
		void streamReady.current
			.then((fn) => {
				if (live) unlisten = fn;
				else fn();
			})
			.catch(() => {
				/* send reports a failed native stream setup */
			});
		return () => {
			live = false;
			unlisten?.();
		};
	}, [receiveChunk]);

	async function send(event?: FormEvent) {
		event?.preventDefault();
		const text = draft.trim();
		if ((!text && !image) || busy) return;
		if (!isTauri) {
			setError(t("pluginQuality.islandIntelligence.nativeOnly"));
			return;
		}
		const user: ChatMessage = {
			id: crypto.randomUUID(),
			role: "user",
			text,
			...(image ? { imageDataUrl: image.dataUrl } : {}),
		};
		const answerId = crypto.randomUUID();
		const next = [...messages, user, { id: answerId, role: "assistant" as const, text: "", streaming: true }];
		setMessages(next);
		setEntry("answer");
		setDraft("");
		setImage(undefined);
		setError("");
		setBusy(true);
		requestId.current = answerId;
		responseText.current = "";
		try {
			await streamReady.current;
			void emit("island-intelligence://state", "thinking").catch(() => {});
			await command("island_intelligence_chat", {
				request: {
					requestId: answerId,
					messages: next
						.filter((row) => !row.streaming)
						.map(({ role, text: content, imageDataUrl }) => ({
							role,
							text: content,
							...(imageDataUrl ? { imageDataUrl } : {}),
						})),
				},
			});
			setMessages((current) => current.map((row) => (row.id === answerId ? { ...row, streaming: false } : row)));
		} catch (cause) {
			const message = String(cause);
			setError(message);
			setBusy(false);
			requestId.current = "";
			finishEffect(0);
			setMessages((current) =>
				current.map((row) =>
					row.id === answerId
						? {
								...row,
								streaming: false,
								error: true,
								text: row.text || t("pluginQuality.islandIntelligence.requestFailed"),
							}
						: row,
				),
			);
		}
	}

	async function attachImage(file?: File) {
		if (!file) return;
		logFileOperation("ai-image", "started");
		if (!on(settings, "allowImages", true)) {
			setError(t("pluginQuality.islandIntelligence.imagesNotAllowed"));
			logFileOperation("ai-image", "failed");
			return;
		}
		if (!file.type.startsWith("image/") || file.size > 8 * 1024 * 1024) {
			setError(t("pluginQuality.islandIntelligence.imageLimit"));
			logFileOperation("ai-image", "failed");
			return;
		}
		const dataUrl = await new Promise<string>((resolve, reject) => {
			const reader = new FileReader();
			reader.onerror = () => reject(Error("Could not read image"));
			reader.onload = () => resolve(String(reader.result));
			reader.readAsDataURL(file);
		});
		setImage({ dataUrl, name: file.name });
		logFileOperation("ai-image", "completed");
	}

	async function toggleMicrophone() {
		if (listening) {
			recorder.current?.stop();
			return;
		}
		if (!on(settings, "voiceInput") || !on(settings, "allowMicrophone")) {
			setError(t("pluginQuality.islandIntelligence.microphonePermissionRequired"));
			return;
		}
		if (!voiceSupported) {
			setError(t("pluginQuality.islandIntelligence.voiceUnavailable"));
			return;
		}
		try {
			const deviceId = str(settings, "microphoneDevice");
			const stream = await navigator.mediaDevices.getUserMedia({
				audio: deviceId ? { deviceId: { exact: deviceId } } : true,
			});
			mediaStream.current = stream;
			const context = new AudioContext();
			audioContext.current = context;
			const analyser = context.createAnalyser();
			analyser.fftSize = 512;
			context.createMediaStreamSource(stream).connect(analyser);
			const values = new Uint8Array(analyser.frequencyBinCount);
			const sample = () => {
				analyser.getByteTimeDomainData(values);
				let sum = 0;
				for (const value of values) sum += (value - 128) ** 2;
				const level = Math.min(1, Math.sqrt(sum / values.length) / 38);
				if (performance.now() - lastMeterUpdate.current > 80) {
					lastMeterUpdate.current = performance.now();
					setVoiceLevel(level);
					void emit("island-intelligence://audio-level", level).catch(() => {});
				}
				animationFrame.current = requestAnimationFrame(sample);
			};
			sample();
			const chunks: BlobPart[] = [];
			const recorderInstance = new MediaRecorder(stream);
			recorder.current = recorderInstance;
			recorderInstance.ondataavailable = (event) => {
				if (event.data.size) chunks.push(event.data);
			};
			recorderInstance.onstop = async () => {
				const blob = new Blob(chunks, { type: recorderInstance.mimeType || "audio/webm" });
				stopMicrophone();
				setBusy(true);
				try {
					const base64 = await new Promise<string>((resolve, reject) => {
						const reader = new FileReader();
						reader.onerror = () => reject(Error("Could not read microphone recording"));
						reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
						reader.readAsDataURL(blob);
					});
					const transcript = await command<string>("island_intelligence_transcribe", {
						audioBase64: base64,
						contentType: blob.type,
					});
					void emit("island-intelligence://state", "thinking").catch(() => {});
					setDraft((current) => `${current}${current ? " " : ""}${transcript}`);
					setEntry("typing");
					inputRef.current?.focus();
				} catch (cause) {
					setError(String(cause));
				} finally {
					setBusy(false);
				}
			};
			if (isTauri) await command("island_intelligence_set_audio_capture", { active: true });
			recorderInstance.start();
			setListening(true);
			void emit("island-intelligence://state", "listening").catch(() => {});
		} catch (cause) {
			setError(String(cause));
			stopMicrophone();
		}
	}

	function clearConversation() {
		setMessages([]);
		setEntry("orb");
		setError("");
		localStorage.removeItem(HISTORY_KEY);
	}

	const latest = messages.at(-1);
	const older = messages.slice(0, -1);
	const showAnswer = entry === "answer" && !!latest?.text;
	const showOrb = listening || (entry !== "typing" && !showAnswer);
	const shellRef = useRef<HTMLDivElement>(null);
	useSurfaceMotion(shellRef, !showOrb, reduceMotion);
	const orbPhase = listening ? "listening" : speaking ? "speaking" : busy ? "thinking" : "activating";

	return (
		<section
			className="flex min-h-0 flex-col gap-2 text-text"
			data-siri-stage={showAnswer ? "answer" : showOrb ? "orb" : "typing"}
			data-no-drag
			data-panel-fill={showAnswer ? "" : undefined}
		>
			{showAnswer && (
				<div
					ref={scrollRef}
					data-siri-answer
					className="mx-2 mt-2 min-h-0 flex-1 overflow-y-auto rounded-[26px] bg-[linear-gradient(168deg,#090a0ef5_18%,#151923eb_67%,#283045d9)] p-3 text-white ring-1 ring-inset ring-white/15"
					aria-live="polite"
				>
					{older.length > 1 && (
						<details className="mb-2 px-3 text-[11px] text-white/65">
							<summary className="cursor-pointer">{t("pluginQuality.islandIntelligence.earlierMessages")}</summary>
							{older.map((row) => (
								<p key={row.id} className="mt-1 whitespace-pre-wrap wrap-anywhere">
									{row.text}
								</p>
							))}
						</details>
					)}
					<AnimatePresence initial={false}>
						{[latest]
							.filter((message): message is ChatMessage => !!message)
							.map((message) => (
								<motion.article
									key={message.id}
									initial={reduceMotion ? false : { opacity: 0, y: 4 }}
									animate={{ opacity: 1, y: 0 }}
									className="px-3 py-1.5 text-[14px] leading-relaxed"
								>
									{message.imageDataUrl && (
										<img
											src={message.imageDataUrl}
											alt={t("pluginQuality.islandIntelligence.attachment")}
											className="mb-2 max-h-32 max-w-full rounded-lg object-contain"
										/>
									)}
									{message.text && <p className="whitespace-pre-wrap wrap-anywhere">{message.text}</p>}
									{message.streaming && !message.text && (
										<span className="mt-1 inline-flex items-center gap-1 text-accent">
											{t("pluginQuality.islandIntelligence.thinking")}
										</span>
									)}
									{message.role === "assistant" && !message.streaming && message.text && (
										<button
											type="button"
											className="mt-1 flex items-center gap-1 text-[10px] text-text-dim hover:text-text"
											onClick={() => {
												void navigator.clipboard.writeText(message.text).then(() => {
													setCopied(message.id);
													setTimeout(() => setCopied(""), 1200);
												});
											}}
										>
											{copied === message.id ? <CheckIcon size={11} /> : <CopyIcon size={11} />}
											{copied === message.id
												? t("pluginQuality.islandIntelligence.copied")
												: t("pluginQuality.islandIntelligence.copy")}
										</button>
									)}
								</motion.article>
							))}
					</AnimatePresence>
				</div>
			)}
			{error && (
				<div
					role="alert"
					className="max-h-14 shrink-0 overflow-auto rounded-xl bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300"
				>
					{error}
				</div>
			)}
			{image && (
				<div className="flex shrink-0 items-center gap-2 rounded-xl bg-white/6 px-2 py-1 text-[10px]">
					<ImagePlusIcon size={13} className="text-accent" />
					<span className="min-w-0 flex-1 truncate">{image.name}</span>
					<button
						type="button"
						aria-label={t("pluginQuality.islandIntelligence.removeAttachment")}
						onClick={() => setImage(undefined)}
					>
						<XIcon size={13} />
					</button>
				</div>
			)}
			<div
				ref={shellRef}
				data-siri-shared-surface
				className="relative isolate mx-auto shrink-0"
				style={
					{
						"--siri-orb-width": "clamp(122px, 19vw, 190px)",
						width:
							"calc((1 - var(--siri-shape, 0)) * var(--siri-orb-width) + var(--siri-shape, 0) * min(390px, calc(100% - 16px)))",
						height:
							"calc((1 - var(--siri-shape, 0)) * var(--siri-orb-width) * 102 / 132 + var(--siri-shape, 0) * 42px)",
					} as CSSProperties
				}
			>
				<div
					aria-hidden="true"
					className="pointer-events-none absolute inset-0 rounded-full"
					style={{
						opacity: "var(--siri-glass, 0)",
						background:
							"radial-gradient(ellipse at 17% 0%,#a9bdd233,transparent 34%), linear-gradient(173deg,#090c11e8 12%,#11161de9 73%,#252e3bdf)",
						boxShadow:
							"inset 0 1px 1px #e2effb6e,inset 0 -1px 1px #a8c0dd48,inset 1px 0 2px #b8c8df30,inset -1px 0 2px #b8c8df24,0 4px 10px #0003",
						backdropFilter: "blur(12px) saturate(1.45)",
					}}
				/>

				<button
					type="button"
					aria-label={orbLabel}
					title={orbLabel}
					data-siri-orb-trigger
					onClick={() => {
						if (listening || (orbUsesVoice && !busy && !speaking)) void toggleMicrophone();
						else {
							setEntry("typing");
							inputRef.current?.focus();
						}
					}}
					tabIndex={showOrb ? 0 : -1}
					aria-hidden={!showOrb || undefined}
					className="absolute left-1/2 top-0 grid place-items-center rounded-[44%] focus-visible:outline-2 focus-visible:outline-accent"
					style={{
						width: "var(--siri-orb-width)",
						aspectRatio: "132 / 102",
						opacity: "var(--siri-lens, 1)",
						transformOrigin: "50% 0%",
						transform:
							"translateX(-50%) scale(calc(1 + var(--siri-shape, 0) * 1.5), calc(1 - var(--siri-shape, 0) * .67))",
						pointerEvents: showOrb ? "auto" : "none",
					}}
				>
					<GlassOrb
						phase={showOrb ? orbPhase : "idle"}
						alignTop
						level={voiceLevel}
						levelAt={performance.now()}
						intensity={Number(settings.animationIntensity ?? 65)}
						speed={Number(settings.animationSpeed ?? 50)}
						reduceMotion={reduceMotion}
						className="relative h-full w-full"
					/>
				</button>
				<form
					data-siri-composer
					className="absolute inset-x-0 top-0 isolate flex h-[42px] items-center gap-2 px-3 text-white"
					style={{ opacity: "var(--siri-text, 0)", pointerEvents: showOrb ? "none" : "auto" }}
					onSubmit={(event) => void send(event)}
				>
					<span
						className="pointer-events-none grid size-[18px] shrink-0 place-items-center text-white/56"
						aria-hidden="true"
					>
						<SearchIcon size={15} strokeWidth={1.7} />
					</span>
					<textarea
						ref={inputRef}
						tabIndex={entry === "orb" ? -1 : undefined}
						value={draft}
						onChange={(event) => {
							setDraft(event.target.value);
							setEntry("typing");
						}}
						onPaste={(event) => {
							const attachment = Array.from(event.clipboardData.files).find((file) => file.type.startsWith("image/"));
							if (!attachment || !on(settings, "allowImages", true)) return;
							event.preventDefault();
							setEntry("typing");
							void attachImage(attachment).catch((cause) => setError(String(cause)));
						}}
						onMouseDown={() => void command("focus_island")}
						onFocus={() => {
							keepOpen(true, "island-intelligence");
							void command("focus_island");
						}}
						onBlur={() => keepOpen(false, "island-intelligence")}
						onKeyDown={(event) => {
							if (event.key === "Escape" && !event.nativeEvent.isComposing) {
								event.stopPropagation();
								event.currentTarget.blur();
								collapse();
								return;
							}
							if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
								event.preventDefault();
								void send();
							}
						}}
						placeholder={t("pluginQuality.islandIntelligence.searchOrAsk")}
						aria-label={t("pluginQuality.islandIntelligence.promptPlaceholder")}
						className="h-[42px] min-w-0 flex-1 resize-none bg-transparent py-[11px] text-[13px] leading-5 tracking-[-0.015em] text-white outline-none placeholder:text-white/52"
						rows={1}
					/>
					<button
						type="button"
						className={`sr-only focus-visible:not-sr-only focus-visible:absolute focus-visible:right-9 focus-visible:top-2 focus-visible:grid focus-visible:size-6 focus-visible:place-items-center focus-visible:rounded-full focus-visible:bg-black focus-visible:text-white ${on(settings, "allowImages", true) ? "cursor-pointer" : "cursor-not-allowed opacity-40"}`}
						title={t("pluginQuality.islandIntelligence.addImage")}
						aria-label={t("pluginQuality.islandIntelligence.addImage")}
						tabIndex={entry === "orb" ? -1 : undefined}
						disabled={!on(settings, "allowImages", true)}
						onClick={() => {
							void pickLocalFile("image", "image/*", 8 * 1024 * 1024)
								.then((file) => {
									if (file)
										void attachImage(file).catch((cause) => {
											logFileOperation("ai-image", "failed");
											setError(String(cause));
										});
									else logFileOperation("ai-image", "cancelled");
								})
								.catch((cause) => {
									logFileOperation("ai-image", "failed");
									setError(String(cause));
								});
						}}
					>
						<ImagePlusIcon size={14} />
					</button>
					<button
						type="button"
						title={
							listening
								? t("pluginQuality.islandIntelligence.stopListening")
								: t("pluginQuality.islandIntelligence.voiceInput")
						}
						tabIndex={entry === "orb" ? -1 : undefined}
						style={busy || speaking ? { display: "none" } : undefined}
						onClick={() => void toggleMicrophone()}
						className={`grid size-7 shrink-0 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-accent transition ${listening ? "bg-rose-500/20 text-rose-300" : "text-white/65 hover:bg-white/8 hover:text-white"}`}
					>
						{listening ? <SquareIcon size={14} /> : <MicIcon size={15} strokeWidth={1.6} />}
					</button>
					{busy || speaking ? (
						<button
							type="button"
							className="grid size-9 shrink-0 place-items-center rounded-full bg-white/15 text-text hover:bg-white/25 focus-visible:outline-2 focus-visible:outline-accent"
							aria-label={t("pluginQuality.islandIntelligence.stop")}
							title={t("pluginQuality.islandIntelligence.stop")}
							onClick={() => {
								if (speaking) {
									stopSpeech();
									finishEffect();
								} else if (requestId.current) {
									void command("island_intelligence_cancel", { requestId: requestId.current }).catch((cause) =>
										setError(String(cause)),
									);
								}
							}}
						>
							<SquareIcon size={14} />
						</button>
					) : null}
				</form>
			</div>
			{showAnswer && older.length > 1 && (
				<button type="button" className="sr-only focus-visible:not-sr-only" onClick={clearConversation}>
					<Trash2Icon size={13} /> {t("pluginQuality.islandIntelligence.clearConversation")}
				</button>
			)}

			{listening && (
				<span role="status" className="text-center text-xs text-text-dim">
					{t("pluginQuality.islandIntelligence.listening")}
				</span>
			)}
			{image && (
				<p className="shrink-0 text-center text-[11px] text-text-dim">
					{t("pluginQuality.islandIntelligence.dataNotice")}
				</p>
			)}
		</section>
	);
}

export { IslandIntelligenceConfigure } from "./siri/Configure";

export function IslandIntelligenceDispose() {
	if (isTauri) void command("island_intelligence_stop_effect").catch(() => {});
}
