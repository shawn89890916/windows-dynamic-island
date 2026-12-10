import {
	AudioLinesIcon,
	ChevronDownIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	CpuIcon,
	LockKeyholeIcon,
	ShieldCheckIcon,
	SparklesIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { MessageKey } from "../../../../locales/keys.gen";
import { GlassOrb } from "../../../../modules/island-intelligence/GlassOrb";
import { command, isTauri } from "../../../bridge";
import { useT } from "../../../i18n";

type Provider = "openai" | "gemini" | "qwen" | "deepseek" | "custom";
const HISTORY_KEY = "island.island-intelligence.history.v1";
const providers: Record<Provider, string> = {
	openai: "OpenAI",
	gemini: "Google Gemini",
	qwen: "Alibaba Cloud Qwen",
	deepseek: "DeepSeek",
	custom: "Custom API",
};
const defaultModels: Record<Provider, string> = {
	openai: "gpt-4.1-mini",
	gemini: "gemini-2.5-flash",
	qwen: "qwen-plus",
	deepseek: "deepseek-flash",
	custom: "",
};
const defaultVisionModels: Partial<Record<Provider, string>> = {
	openai: "gpt-4.1-mini",
	gemini: "gemini-2.5-flash",
	qwen: "qwen-vl-max",
	deepseek: "deepseek-flash",
};
const str = (settings: Record<string, unknown>, key: string, fallback = "") => String(settings[key] ?? fallback);
const on = (settings: Record<string, unknown>, key: string, fallback = false) =>
	settings[key] === true || (settings[key] === undefined && fallback);
const pages = [
	{ id: "provider", Icon: CpuIcon },
	{ id: "voice", Icon: AudioLinesIcon },
	{ id: "appearance", Icon: SparklesIcon },
	{ id: "permissions", Icon: ShieldCheckIcon },
	{ id: "privacy", Icon: LockKeyholeIcon },
] as const;
type Page = "general" | (typeof pages)[number]["id"];

const settingClass =
	"min-h-8 max-w-full rounded-lg border-0 bg-transparent px-2.5 py-1.5 text-[13px] text-text-dim hover:bg-[var(--settings-hover)] focus-visible:text-text focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent";
const rowClass =
	"grid min-h-12 min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,46%)] items-center gap-3 px-3.5 py-1 text-[13px] sm:px-4";
const groupClass =
	"island-intelligence-settings-group overflow-hidden rounded-2xl bg-[var(--settings-surface)] divide-y divide-hairline";
const actionClass =
	"flex min-h-12 w-full items-center gap-3 px-3.5 py-2 text-start text-[13px] font-medium hover:bg-[var(--settings-hover)] focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-accent disabled:opacity-50 sm:px-4";
const noteClass = "px-3.5 py-3 text-xs leading-relaxed wrap-anywhere text-text-dim sm:px-4";

function SettingsToggle({
	label,
	checked,
	onChange,
	disabled,
}: {
	label: string;
	checked: boolean;
	onChange?: () => void;
	disabled?: boolean;
}) {
	return (
		<div className={rowClass}>
			<span className={disabled ? "text-text-dim" : undefined}>{label}</span>
			<button
				type="button"
				role="switch"
				aria-checked={checked}
				aria-label={label}
				disabled={disabled}
				className={`flex h-6.5 w-11 items-center justify-self-end rounded-full p-0.75 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-40 ${checked ? "bg-ok" : "bg-white/16"}`}
				onClick={onChange}
			>
				<span
					className={`size-5 rounded-full bg-white shadow-sm transition-transform motion-reduce:transition-none ${checked ? "translate-x-4.5 rtl:-translate-x-4.5" : ""}`}
				/>
			</button>
		</div>
	);
}

function ConfigField({
	label,
	settingKey,
	value,
	placeholder,
	isSecret,
	multiline,
	onChange,
}: {
	label: string;
	settingKey: string;
	value: string;
	placeholder: string;
	isSecret: boolean;
	multiline: boolean;
	onChange: (key: string, value: string) => void;
}) {
	const inputId = useId();
	const [draft, setDraft] = useState(value);
	const [editing, setEditing] = useState(false);
	function finish() {
		if (isSecret) {
			if (draft.trim()) onChange(settingKey, draft.trim());
			setDraft("");
		} else if (draft !== value) {
			onChange(settingKey, draft);
		}
		setEditing(false);
	}
	const props = {
		id: inputId,
		value: editing ? draft : value,
		placeholder,
		onFocus: () => {
			setDraft(value);
			setEditing(true);
		},
		onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft(event.currentTarget.value),
		onBlur: finish,
	};
	return (
		<label htmlFor={inputId} className={multiline ? "block space-y-2 px-3.5 py-3 text-[13px] sm:px-4" : rowClass}>
			<span>{label}</span>
			{multiline ? (
				<textarea
					{...props}
					rows={3}
					className={`${settingClass} block w-full resize-y bg-[var(--settings-control)] text-start`}
				/>
			) : (
				<input
					{...props}
					type={isSecret ? "password" : "text"}
					className={`${settingClass} w-full text-end`}
					autoComplete={isSecret ? "new-password" : "off"}
					spellCheck={false}
					onKeyDown={(event) => {
						if (event.key === "Enter" && !event.nativeEvent.isComposing) event.currentTarget.blur();
					}}
				/>
			)}
		</label>
	);
}

function Group({ children }: { children: ReactNode }) {
	return <div className={groupClass}>{children}</div>;
}

export function IslandIntelligenceConfigure({
	settings,
	onChange,
}: {
	settings: Record<string, unknown>;
	onChange: (key: string, value: unknown) => void;
}) {
	const t = useT();
	const [page, setPage] = useState<Page>("general");
	const [status, setStatus] = useState("");
	const [busy, setBusy] = useState(false);
	const [modelList, setModelList] = useState<{ provider: Provider; entries: { id: string; displayName: string }[] }>();
	const [devices, setDevices] = useState<{ inputs: MediaDeviceInfo[]; outputs: MediaDeviceInfo[] }>({
		inputs: [],
		outputs: [],
	});
	const [preview, setPreview] = useState(false);
	const provider = str(settings, "provider", "openai") as Provider;
	const modelKey = `${provider}ChatModel`;
	const models = modelList?.provider === provider ? modelList.entries : [];
	const style = str(settings, "animationStyle", "orb");
	const reduceMotion = on(settings, "reduceMotion");
	const heading = useRef<HTMLHeadingElement>(null);
	const previousPage = useRef<Page>("general");
	const navReturn = useRef<HTMLButtonElement>(null);
	const pendingFocus = useRef(false);
	useLayoutEffect(() => {
		if (!pendingFocus.current) return;
		pendingFocus.current = false;
		if (page === "general") navReturn.current?.focus();
		else if (heading.current) {
			heading.current.focus({ preventScroll: true });
			const scrollHost = heading.current.closest(".settings-content");
			if (scrollHost) scrollHost.scrollTop = 0;
		}
	}, [page]);

	function navigateTo(next: Page) {
		if (next === "general") {
			previousPage.current = page;
			if (preview) setPreview(false);
		}
		pendingFocus.current = true;
		setStatus("");
		setPage(next);
	}
	useEffect(() => {
		if (!navigator.mediaDevices?.enumerateDevices) return;
		void navigator.mediaDevices
			.enumerateDevices()
			.then((all) =>
				setDevices({
					inputs: all.filter((device) => device.kind === "audioinput"),
					outputs: all.filter((device) => device.kind === "audiooutput"),
				}),
			)
			.catch(() => {});
	}, []);
	useEffect(
		() => () => {
			if (preview && isTauri) void command("island_intelligence_stop_effect").catch(() => {});
		},
		[preview],
	);
	function field(key: string, label: string, fallback = "", type: "text" | "password" = "text", placeholder = "") {
		const secret = type === "password";
		const saved = secret && str(settings, key).startsWith("island:credential");
		return (
			<ConfigField
				key={key}
				label={label}
				settingKey={key}
				value={secret ? "" : str(settings, key, fallback)}
				placeholder={saved ? "••••••••" : placeholder}
				isSecret={secret}
				multiline={key === "systemPrompt"}
				onChange={onChange}
			/>
		);
	}
	function toggle(key: string, label: string, defaultValue = false) {
		return (
			<SettingsToggle
				checked={on(settings, key, defaultValue)}
				label={label}
				onChange={() => onChange(key, !on(settings, key, defaultValue))}
			/>
		);
	}
	function select(key: string, label: string, choices: [string, string][], fallback: string) {
		const selected = str(settings, key, fallback);
		return (
			<label className={rowClass}>
				<span>{label}</span>
				<span className="relative flex min-w-0 items-center justify-end">
					<select
						value={selected}
						onChange={(event) => onChange(key, event.currentTarget.value)}
						className={`${settingClass} min-w-0 appearance-none pe-6 text-end [color-scheme:dark]`}
					>
						{!choices.some(([value]) => value === selected) && <option value={selected}>{selected}</option>}
						{choices.map(([value, text]) => (
							<option key={value} value={value}>
								{text}
							</option>
						))}
					</select>
					<ChevronDownIcon
						className="pointer-events-none absolute end-1.5 text-text-faint"
						size={13}
						aria-hidden="true"
					/>
				</span>
			</label>
		);
	}
	function slider(key: string, label: string, min: number, max: number, fallback: number) {
		const numeric = Number(settings[key] ?? fallback);
		const value = Number.isFinite(numeric) ? Math.max(min, Math.min(max, numeric)) : fallback;
		return (
			<label className={rowClass}>
				<span>{label}</span>
				<span className="flex min-w-0 items-center justify-end gap-2">
					<input
						type="range"
						min={min}
						max={max}
						value={value}
						onChange={(event) => onChange(key, Number(event.currentTarget.value))}
						className="min-w-0 w-full max-w-34 accent-accent focus-visible:outline-2 focus-visible:outline-accent"
					/>
					<span className="min-w-8 text-end text-xs tabular-nums text-text-dim" aria-hidden="true">
						{value}
					</span>
				</span>
			</label>
		);
	}
	async function testConnection() {
		setBusy(true);
		setStatus("");
		try {
			const ms = await command<number>("island_intelligence_test_connection");
			setStatus(t("pluginQuality.islandIntelligence.connectionOk", { ms }));
		} catch (cause) {
			setStatus(String(cause));
		} finally {
			setBusy(false);
		}
	}
	async function refreshModels() {
		setBusy(true);
		setStatus("");
		try {
			const entries = await command<NonNullable<typeof modelList>["entries"]>("island_intelligence_models");
			setModelList({ provider, entries: Array.isArray(entries) ? entries : [] });
			setStatus(t("pluginQuality.islandIntelligence.modelsUpdated"));
		} catch (cause) {
			setStatus(String(cause));
		} finally {
			setBusy(false);
		}
	}
	function restoreProviderModels() {
		const visionModel = defaultVisionModels[provider];
		if (!visionModel) return;
		// A model reset must never modify credentials, endpoints, or provider selection.
		onChange(modelKey, defaultModels[provider]);
		onChange(`${provider}VisionModel`, visionModel);
	}
	return (
		<div className="flex min-w-0 flex-col gap-3 text-text" data-island-intelligence-settings>
			{page !== "general" && (
				<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
					<button
						type="button"
						className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-[13px] font-medium text-accent hover:bg-[var(--settings-hover)] focus-visible:outline-2 focus-visible:outline-accent"
						onClick={() => navigateTo("general")}
					>
						<ChevronLeftIcon size={16} className="rtl:rotate-180" aria-hidden="true" />
						{t("pluginQuality.islandIntelligence.section.general")}
					</button>
					<h2 ref={heading} tabIndex={-1} className="text-base font-semibold outline-none">
						{t(`pluginQuality.islandIntelligence.section.${page}`)}
					</h2>
				</div>
			)}
			<div className="min-w-0 space-y-3">
				{page === "general" && (
					<>
						<Group>
							{toggle("enabled", t("pluginQuality.islandIntelligence.enable"), true)}
							{select(
								"defaultInputMethod",
								t("pluginQuality.islandIntelligence.defaultInput"),
								[
									["text", t("pluginQuality.islandIntelligence.text")],
									["voice", t("pluginQuality.islandIntelligence.voice")],
								],
								"text",
							)}
							{select(
								"responseLanguage",
								t("pluginQuality.islandIntelligence.language"),
								[
									["auto", t("pluginQuality.islandIntelligence.autoLanguage")],
									["en", "English"],
									["zh-CN", "简体中文"],
									["zh-TW", "繁體中文"],
									["ja", "日本語"],
									["ko", "한국어"],
									["fr", "Français"],
									["de", "Deutsch"],
									["es", "Español"],
								],
								"auto",
							)}
						</Group>
						<Group>
							{pages.map(({ id, Icon }) => (
								<button
									key={id}
									type="button"
									ref={previousPage.current === id ? navReturn : undefined}
									className={actionClass}
									onClick={() => navigateTo(id)}
								>
									<Icon size={16} className="shrink-0 text-text-dim" aria-hidden="true" />
									<span className="min-w-0 flex-1">{t(`pluginQuality.islandIntelligence.section.${id}`)}</span>
									{id === "provider" && (
										<span className="max-w-[45%] truncate text-text-dim">{providers[provider] ?? provider}</span>
									)}
									<ChevronRightIcon size={15} className="shrink-0 text-text-faint rtl:rotate-180" aria-hidden="true" />
								</button>
							))}
						</Group>
						<Group>{field("systemPrompt", t("pluginQuality.islandIntelligence.customInstructions"))}</Group>
					</>
				)}
				{page === "provider" && (
					<>
						<Group>
							{select(
								"provider",
								t("pluginQuality.islandIntelligence.provider"),
								[
									["openai", "OpenAI"],
									["gemini", "Google Gemini"],
									["qwen", "Alibaba Cloud Qwen"],
									["deepseek", "DeepSeek"],
									["custom", "Custom OpenAI-compatible API"],
								],
								"openai",
							)}
							{provider === "openai" && (
								<>
									{field("openaiApiKey", t("pluginQuality.islandIntelligence.apiKey"), "", "password", "sk-…")}
									{field("openaiChatModel", t("pluginQuality.islandIntelligence.chatModel"), defaultModels.openai)}
									{field("openaiVisionModel", t("pluginQuality.islandIntelligence.visionModel"), "gpt-4.1-mini")}
									{field("openaiSpeechModel", t("pluginQuality.islandIntelligence.sttModel"), "gpt-4o-mini-transcribe")}
									{field("openaiTtsModel", t("pluginQuality.islandIntelligence.ttsModel"), "gpt-4o-mini-tts")}
								</>
							)}
							{provider === "gemini" && (
								<>
									{field("geminiApiKey", t("pluginQuality.islandIntelligence.apiKey"), "", "password", "AIza…")}
									{field("geminiChatModel", t("pluginQuality.islandIntelligence.chatModel"), defaultModels.gemini)}
									{field("geminiVisionModel", t("pluginQuality.islandIntelligence.visionModel"), "gemini-2.5-flash")}
									{field(
										"geminiBaseUrl",
										t("pluginQuality.islandIntelligence.baseUrl"),
										"https://generativelanguage.googleapis.com/v1beta",
									)}
								</>
							)}
							{provider === "qwen" && (
								<>
									{field("qwenApiKey", t("pluginQuality.islandIntelligence.apiKey"), "", "password", "sk-…")}
									{field("qwenChatModel", t("pluginQuality.islandIntelligence.chatModel"), defaultModels.qwen)}
									{field("qwenVisionModel", t("pluginQuality.islandIntelligence.visionModel"), "qwen-vl-max")}
									{field(
										"qwenBaseUrl",
										t("pluginQuality.islandIntelligence.baseUrl"),
										"https://dashscope.aliyuncs.com/compatible-mode/v1",
									)}
								</>
							)}
							{provider === "deepseek" && (
								<>
									{field("deepseekApiKey", t("pluginQuality.islandIntelligence.apiKey"), "", "password", "sk-…")}
									{field("deepseekChatModel", t("pluginQuality.islandIntelligence.chatModel"), defaultModels.deepseek)}
									{field("deepseekVisionModel", t("pluginQuality.islandIntelligence.visionModel"), "deepseek-flash")}
								</>
							)}
							{provider === "custom" && (
								<>
									{field(
										"customBaseUrl",
										t("pluginQuality.islandIntelligence.baseUrl"),
										"",
										"text",
										"https://api.example.com/v1",
									)}
									{field("customApiKey", t("pluginQuality.islandIntelligence.apiKey"), "", "password")}
									{field("customChatModel", t("pluginQuality.islandIntelligence.chatModel"))}
									{field("customVisionModel", t("pluginQuality.islandIntelligence.visionModel"))}
								</>
							)}
							{models.length > 0 &&
								select(
									modelKey,
									t("pluginQuality.islandIntelligence.chatModel"),
									models.map((row) => [row.id, row.displayName || row.id]),
									defaultModels[provider],
								)}
							<button
								type="button"
								className={`${actionClass} text-accent`}
								disabled={busy}
								onClick={() => void testConnection()}
							>
								{t("pluginQuality.islandIntelligence.testConnection")}
							</button>
							<button
								type="button"
								className={`${actionClass} text-accent`}
								disabled={busy}
								onClick={() => void refreshModels()}
							>
								{t("pluginQuality.islandIntelligence.refreshModels")}
							</button>
							{status && (
								<p role="status" className={noteClass}>
									{status}
								</p>
							)}
						</Group>
						<details className="rounded-2xl bg-[var(--settings-surface)]">
							<summary className="cursor-pointer px-4 py-3 text-[13px] font-medium focus-visible:outline-2 focus-visible:outline-accent">
								{t("settings.advanced")}
							</summary>
							<div className="divide-y divide-hairline">
								{field("connectionTimeout", t("pluginQuality.islandIntelligence.timeout"), "45")}
								<p className={noteClass}>{t("pluginQuality.islandIntelligence.keyStorage")}</p>
								{defaultVisionModels[provider] && (
									<button
										type="button"
										className={`${actionClass} text-accent`}
										disabled={busy}
										onClick={restoreProviderModels}
									>
										{t("pluginQuality.islandIntelligence.reset")}
									</button>
								)}
							</div>
						</details>
					</>
				)}
				{page === "appearance" && (
					<Group>
						<div className="flex items-center gap-3.5 px-3.5 py-2 sm:px-4">
							<GlassOrb
								phase={preview && !isTauri ? "listening" : "idle"}
								className="relative h-10 w-13 shrink-0"
								reduceMotion={reduceMotion || !preview}
							/>
							<span className="text-[13px] font-medium">{t("pluginQuality.islandIntelligence.liquidOrb")}</span>
						</div>
						<button
							type="button"
							className={`${actionClass} text-accent`}
							aria-pressed={preview}
							onClick={() => {
								if (preview) {
									setPreview(false);
								} else {
									setPreview(true);
									if (isTauri)
										void command("island_intelligence_show_effect", {
											style,
											intensity: Number(settings.animationIntensity ?? 65),
											speed: Number(settings.animationSpeed ?? 50),
											orbSize: Number(settings.orbSize ?? 280),
											display: str(settings, "displaySelection", "current"),
											phase: "activating",
											reduceMotion,
										}).catch((cause) => {
											setPreview(false);
											setStatus(String(cause));
										});
								}
							}}
						>
							{t(
								preview
									? "pluginQuality.islandIntelligence.hideEffect"
									: "pluginQuality.islandIntelligence.previewAnimation",
							)}
						</button>
						{slider("orbSize", t("pluginQuality.islandIntelligence.orbSize"), 140, 520, 280)}
						{slider("animationIntensity", t("pluginQuality.islandIntelligence.intensity"), 10, 100, 65)}
						{slider("animationSpeed", t("pluginQuality.islandIntelligence.speed"), 10, 100, 50)}
						{select(
							"displaySelection",
							t("pluginQuality.islandIntelligence.display"),
							[
								["current", t("pluginQuality.islandIntelligence.currentDisplay")],
								["all", t("pluginQuality.islandIntelligence.allDisplays")],
							],
							"current",
						)}
						{toggle("reduceMotion", t("pluginQuality.islandIntelligence.reduceMotion"))}
						{style === "edgeGlow" &&
							select(
								"animationStyle",
								t("pluginQuality.islandIntelligence.section.appearance"),
								[
									["edgeGlow", t("pluginQuality.islandIntelligence.edgeGlow")],
									["orb", t("pluginQuality.islandIntelligence.liquidOrb")],
								],
								"orb",
							)}
					</Group>
				)}
				{page === "voice" && (
					<Group>
						{toggle("voiceInput", t("pluginQuality.islandIntelligence.voiceInput"))}
						{select(
							"microphoneDevice",
							t("pluginQuality.islandIntelligence.microphone"),
							[
								["", t("pluginQuality.islandIntelligence.defaultDevice")],
								...devices.inputs.map(
									(device, index) =>
										[
											device.deviceId,
											device.label || `${t("pluginQuality.islandIntelligence.microphone")} ${index + 1}`,
										] as [string, string],
								),
							],
							"",
						)}
						{toggle("voiceResponse", t("pluginQuality.islandIntelligence.voiceResponse"))}
						{select(
							"voiceSelection",
							t("pluginQuality.islandIntelligence.voiceSelection"),
							[
								["alloy", "Alloy"],
								["ash", "Ash"],
								["ballad", "Ballad"],
								["coral", "Coral"],
								["echo", "Echo"],
								["fable", "Fable"],
								["nova", "Nova"],
								["onyx", "Onyx"],
								["sage", "Sage"],
								["shimmer", "Shimmer"],
							],
							"alloy",
						)}
						{select(
							"audioOutputDevice",
							t("pluginQuality.islandIntelligence.audioOutput"),
							[
								["", t("pluginQuality.islandIntelligence.defaultDevice")],
								...devices.outputs.map(
									(device, index) =>
										[
											device.deviceId,
											device.label || `${t("pluginQuality.islandIntelligence.audioOutput")} ${index + 1}`,
										] as [string, string],
								),
							],
							"",
						)}
						{select(
							"pushToTalk",
							t("pluginQuality.islandIntelligence.pushToTalk"),
							[
								["hold", t("pluginQuality.islandIntelligence.holdToTalk")],
								["toggle", t("pluginQuality.islandIntelligence.clickToTalk")],
							],
							"hold",
						)}
						{provider !== "openai" && (
							<p className={noteClass}>{t("pluginQuality.islandIntelligence.voiceProviderLimit")}</p>
						)}
						<p className={noteClass}>{t("pluginQuality.islandIntelligence.wakeWordOff")}</p>
					</Group>
				)}
				{page === "permissions" && (
					<Group>
						{toggle("allowMicrophone", t("pluginQuality.islandIntelligence.permissionMicrophone"))}
						{toggle("allowImages", t("pluginQuality.islandIntelligence.permissionImages"), true)}
						{["permissionSelectedText", "permissionPluginActions", "permissionSystemActions"].map((key) => (
							<SettingsToggle
								key={key}
								label={t(`pluginQuality.islandIntelligence.${key}` as MessageKey)}
								checked={false}
								disabled
							/>
						))}
						<p className={noteClass}>{t("pluginQuality.islandIntelligence.permissionsNote")}</p>
					</Group>
				)}
				{page === "privacy" && (
					<Group>
						{toggle("conversationHistory", t("pluginQuality.islandIntelligence.history"))}
						<button
							className={`${actionClass} text-rose-300`}
							type="button"
							onClick={() => localStorage.removeItem(HISTORY_KEY)}
						>
							{t("pluginQuality.islandIntelligence.clearHistory")}
						</button>
						<p className={noteClass}>{t("pluginQuality.islandIntelligence.privacyNote")}</p>
						<p className={noteClass}>
							{providers[provider] ?? provider} · {t("pluginQuality.islandIntelligence.apiUsageNotice")}
						</p>
					</Group>
				)}
			</div>
		</div>
	);
}
