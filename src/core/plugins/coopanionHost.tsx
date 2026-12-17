import { listen } from "@tauri-apps/api/event";
import { ArrowDownRight, ArrowUpLeft, Coffee, Moon, PawPrint, Settings2 } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { CoopanionNativePanel } from "../../components/island/CoopanionNativePanel";
import { command } from "../bridge";
import { useT } from "../i18n";
import { createStore } from "../island";
import { PET_REACTION_CHANNEL, petEventData, petMotion, wolfPreviewActions } from "./coopanionEvents";
import { type Figure, mergePet, type Pet, petStartupIssue, type Snapshot, safePortrait } from "./coopanionModel";
import { resumePetSession } from "./coopanionSession";

export const PET_ID = "com.island.coopanion";
export const PET_HASH = "e0001aba6375b9b5c8619fd10a1363d4b40eee3bc9280b3b124474a266cce669";

export const petState = createStore<Pet | null>(null);

const eventName = "island-coopanion-host";
export const PET_ANCHOR_CHANNEL = "island-coopanion-anchor";
const invoke = <T = unknown>(action: string, data: unknown = {}) => command<T>("coopanion_control", { action, data });
type Action =
	| "dress"
	| "dock"
	| "release"
	| "retry"
	| "hide"
	| "show"
	| "settings"
	| "hydration.due"
	| "pet.sleep"
	| Figure;
export const requestPet = (detail: Action) => window.dispatchEvent(new CustomEvent(eventName, { detail }));
export const openPetSettings = () => {
	localStorage.setItem("settings_navigate", `/plugins/${PET_ID}`);
	void command("open_settings");
};
const standardEvents = new Set([
	"hydration.due",
	"hydration.completed",
	"timer.started",
	"timer.completed",
	"ai.waiting_approval",
	"ai.completed",
	"power.low_battery",
	"pet.sleep",
]);
const PET_START_TIMEOUT_MS = 65_000; // Native startup allows up to 60 seconds.
const wolfWords = new Set(wolfPreviewActions.map(({ id }) => id));
export function previewWolf(word: string, profile: unknown) {
	if (!wolfWords.has(word)) return Promise.reject(Error("unknown-reaction"));
	return invoke("preview", {
		source: "dynamic-island",
		word,
		motion: petMotion(profile, matchMedia("(prefers-reduced-motion: reduce)").matches),
	});
}
export const setPetVisibility = (mode: "show" | "hide") => invoke("visibility", { mode });

export function PetAvatar({ pet, size = 22 }: { pet: Pet; size?: number }) {
	const reduce = useReducedMotion();
	return (
		<span
			className="pointer-events-none relative grid place-items-center"
			style={{ width: size, height: size }}
			aria-hidden
		>
			<AnimatePresence initial={false} mode="sync">
				<motion.span
					key={pet.place === "island" ? (pet.portrait ?? "paw") : "away"}
					className="absolute inset-0 grid place-items-center"
					initial={reduce ? false : { opacity: 0, scale: 0.64, y: pet.place === "island" ? 6 : -3 }}
					animate={{ opacity: 1, scale: 1, y: 0 }}
					exit={
						reduce
							? { opacity: 0, transition: { duration: 0 } }
							: { opacity: 0, scale: 0.84, y: -6, transition: { duration: 0.12 } }
					}
					transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 430, damping: 28 }}
				>
					{pet.place === "island" && safePortrait(pet.portrait) ? (
						<img src={pet.portrait} alt="" draggable={false} className="size-full object-contain" />
					) : (
						<PawPrint size={size * 0.72} className={pet.place === "offline" ? "text-white/45" : "text-white/80"} />
					)}
				</motion.span>
			</AnimatePresence>
		</span>
	);
}

export function PetPanel({ settings }: { settings: Record<string, unknown> }) {
	const t = useT(),
		pet = petState.use();
	const [selected, setSelected] = useState<Figure | null>(null);
	useEffect(() => {
		if (!selected) return;
		const timeout = window.setTimeout(() => setSelected(null), 6000);
		return () => window.clearTimeout(timeout);
	}, [selected]);
	const place = pet?.place ?? "starting";
	const usable = place === "island" || place === "desktop";
	const title =
		pet?.figure === "ruian-wolf"
			? t("pluginSettings.petWolf")
			: pet?.figure === "coo"
				? "Coo"
				: t("pluginSettings.petTitle");
	const away = place === "desktop";
	const status = pet?.updateInProgress
		? "petUpdateInProgress"
		: pet?.updateAvailable
			? "petComponentUpdate"
			: pet?.managedReconnectBlocked
				? "petManagedReconnectBlocked"
				: pet?.standaloneOpen
					? "petStandaloneOpen"
					: pet?.retry
						? "petRetry"
						: place === "island"
							? "petOnIsland"
							: away
								? "petOnDesktop"
								: place === "offline"
									? "petOffline"
									: "petConnecting";
	const canStart = settings.allowSidecar === true;
	const ActionIcon = away ? ArrowUpLeft : ArrowDownRight;
	const primary =
		"inline-flex min-h-10 max-w-full shrink-0 items-center justify-center gap-1.5 rounded-full bg-white px-3.5 text-[13px] font-semibold text-black transition hover:bg-white/85 active:scale-[.96] motion-reduce:transform-none disabled:opacity-55";
	const secondary =
		"grid size-10 flex-none place-items-center rounded-full bg-white/9 text-white/85 transition hover:bg-white/16 hover:text-white active:scale-95 motion-reduce:transform-none";
	if (pet?.nativeDock && pet.experienceV1) {
		return (
			<CoopanionNativePanel
				pet={pet}
				request={requestPet}
				openSettings={
					pet.place === "desktop" || pet.place === "island" ? () => requestPet("settings") : openPetSettings
				}
			/>
		);
	}
	if (pet?.nativeDock) {
		return (
			<div data-panel-fill className="flex h-full flex-wrap items-center justify-center gap-2">
				<button type="button" data-no-drag className={primary} onClick={() => requestPet("dress")}>
					{t("pluginSettings.petNativeDress")}
				</button>
				{usable && (
					<button
						type="button"
						data-no-drag
						className={secondary}
						title={t(away ? "pluginSettings.petDock" : "pluginSettings.petRelease")}
						aria-label={t(away ? "pluginSettings.petDock" : "pluginSettings.petRelease")}
						onClick={() => requestPet(away ? "dock" : "release")}
					>
						<ActionIcon size={17} />
					</button>
				)}
			</div>
		);
	}
	return (
		<div
			data-panel-fill
			data-pet-native-panel
			className="mx-auto flex h-full min-h-0 w-full max-w-[26rem] flex-col justify-center gap-2 overflow-y-auto px-1 text-white"
		>
			<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
				<div className="flex min-w-0 items-center gap-2.5">
					<div role="status" className="min-w-0 text-left">
						<div className="truncate text-[15px] font-semibold leading-tight">{title}</div>
						<div className="text-[12px] leading-4 text-white/60">
							{canStart ? t(`pluginSettings.${status}`) : t("pluginSettings.petStartInSettings")}
						</div>
					</div>
				</div>
				{usable ? (
					<button
						type="button"
						disabled={pet?.busy}
						data-no-drag
						className={primary}
						onClick={() => requestPet(away ? "dock" : "release")}
					>
						<ActionIcon size={15} aria-hidden />
						{t(away ? "pluginSettings.petDock" : "pluginSettings.petRelease")}
					</button>
				) : canStart && place === "offline" && !pet?.updateAvailable ? (
					<button type="button" data-no-drag className={primary} onClick={() => requestPet("retry")}>
						{t("pluginSettings.petReconnect")}
					</button>
				) : (
					<button type="button" data-no-drag className={primary} onClick={openPetSettings}>
						{t(pet?.updateAvailable ? "pluginSettings.companionUpdate" : "pluginSettings.petManage")}
					</button>
				)}
			</div>
			{usable && (
				<div className="flex min-h-10 flex-wrap items-center gap-1.5">
					{pet?.figuresV1 && (
						<fieldset
							aria-label={t("pluginSettings.petCharacters")}
							className="mr-auto flex max-w-full rounded-full bg-white/8 p-0.5"
						>
							{(["coo", "ruian-wolf"] as const).map((id) => (
								<button
									key={id}
									type="button"
									data-no-drag
									aria-pressed={pet.figure === id}
									aria-busy={!!selected && pet.figure !== id && selected === id}
									className="min-h-9 rounded-full px-2.5 text-[12px] transition-colors hover:bg-white/10 aria-pressed:bg-white/20"
									onClick={() => {
										setSelected(id);
										requestPet(id);
									}}
								>
									{id === "coo" ? "Coo" : t("pluginSettings.petWolf")}
								</button>
							))}
						</fieldset>
					)}
					{[
						[Coffee, "hydration.due", t("pluginSettings.petDrink")],
						[Moon, "pet.sleep", t("pluginSettings.petNap")],
					].map(([Icon, action, label]) => {
						const Glyph = Icon as typeof Coffee;
						return (
							<button
								type="button"
								key={String(action)}
								data-no-drag
								aria-label={String(label)}
								title={String(label)}
								className={secondary}
								onClick={() => requestPet(action as Action)}
							>
								<Glyph size={17} aria-hidden />
							</button>
						);
					})}
					<button
						type="button"
						data-no-drag
						aria-label={t("pluginSettings.petManage")}
						title={t("pluginSettings.petManage")}
						className={secondary}
						onClick={openPetSettings}
					>
						<Settings2 size={17} aria-hidden />
					</button>
				</div>
			)}
		</div>
	);
}

/** This component is native, invisible and loaded only for the verified catalog package. */
export function PetBridge({ settings }: { settings: Record<string, unknown> }) {
	const allowed = settings.allowSidecar === true;
	const profileMotion = useRef(settings.motion);
	profileMotion.current = settings.motion;
	useEffect(() => {
		if (!allowed) return;
		const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
		let cancelled = false,
			stateRevision = 0,
			connecting = false,
			startupTimer = 0,
			timer = 0,
			swap = 0,
			geometry = "",
			masked: boolean | null = null,
			syncingNow = false;
		const place = (pet: Pet | null) => {
			if (!cancelled) petState.set(pet);
		};
		const fail = () => {
			window.clearTimeout(startupTimer);
			place({ place: "offline" });
		};
		const coords = () => {
			// A native body must follow its dedicated dock, never the main alert’s moving panel.
			const surface = petState.get()?.nativeDock
				? document.querySelector("[data-pet-native-target]")
				: (document.querySelector("[data-pet-side-island][data-hit] [data-pet-face]") ??
					document.querySelector("[data-island-surface]"));
			const hit = surface?.closest("[data-hit], [data-pet-native-target]");
			// A parked native target is intentionally not exposed as an extra keyboard stop.
			// Its geometry remains authoritative for moving/releasing the real Electron pet.
			if (
				!hit ||
				hit.closest("[inert]") ||
				(hit.matches("[data-pet-native-target]")
					? hit.parentElement?.closest("[aria-hidden=true]")
					: hit.closest("[aria-hidden=true]"))
			)
				return;
			const r = surface?.getBoundingClientRect();
			if (!r?.width || !r.height) return;
			return {
				x: Math.round(window.screenX + r.x),
				y: Math.round(window.screenY + r.y),
				width: Math.round(r.width),
				height: Math.round(r.height),
			};
		};
		// Serialize visibility with geometry. A new anchor is installed before an unmask
		// and an invisible capsule can never retain a stale magnetic target.
		const syncing = async () => {
			const pet = petState.get();
			if (cancelled || syncingNow || (pet?.place !== "desktop" && !(pet?.nativeDock && pet.place === "island"))) return;
			const islandRect = pet.hidden ? null : coords();
			if (!islandRect && (!pet.experienceV1 || masked === true)) return;
			const key = islandRect ? JSON.stringify(islandRect) : "";
			if (islandRect && key === geometry && (!pet.experienceV1 || masked === false)) return;
			syncingNow = true;
			try {
				if (!islandRect) {
					await invoke("visibility", { mode: "mask" });
					masked = true;
					geometry = "";
				} else {
					await invoke("bounds", { islandRect });
					if (cancelled) return;
					if (masked !== false && pet.experienceV1 && !petState.get()?.hidden && coords()) {
						await invoke("visibility", { mode: "unmask" });
						masked = false;
					}
					geometry = key;
				}
			} catch {
				geometry = "";
			} finally {
				syncingNow = false;
			}
		};
		const acceptSnapshot = (payload: Snapshot) => {
			if (cancelled) return;
			const before = petState.get() ?? { place: "starting" };
			if (connecting && before.place === "starting" && payload.offline) return;
			// A magnet pulse is partial and must not mask the only complete state on rebind.
			if (typeof payload.docked === "boolean" || payload.offline) {
				stateRevision++;
				window.clearTimeout(startupTimer);
			}
			const next = mergePet(before, payload);
			if (Boolean(before.hidden) !== Boolean(next.hidden)) {
				// Manual hide invalidates the native anchor; show must install fresh bounds even
				// if this capsule returned to exactly the same pixels.
				masked = true;
				geometry = "";
			}
			if (before.place !== "desktop" && next.place === "desktop") geometry = "";
			place(next);
			void syncing();
		};
		const watchStartup = () => {
			window.clearTimeout(startupTimer);
			startupTimer = window.setTimeout(() => {
				if (petState.get()?.place === "starting") fail();
			}, PET_START_TIMEOUT_MS);
		};
		const start = async () => {
			if (cancelled || connecting) return;
			connecting = true;
			geometry = "";
			masked = null;
			place({ place: "starting" });
			watchStartup();
			try {
				await resumePetSession({
					start: () => invoke("start"),
					read: () => invoke<Snapshot | null>("state"),
					current: () => !cancelled,
					revision: () => stateRevision,
					apply: acceptSnapshot,
					onUpdating: () => {
						window.clearTimeout(startupTimer);
						if (!petState.get()?.updateInProgress) place({ place: "starting", updateInProgress: true });
					},
				});
				if (!cancelled && petState.get()?.place === "starting") {
					place({ place: "starting" });
					watchStartup();
				}
			} catch (error) {
				window.clearTimeout(startupTimer);
				const issue = petStartupIssue(error);
				if (issue === "petStandaloneOpen") place({ place: "offline", standaloneOpen: true });
				else if (issue === "petManagedReconnectBlocked") place({ place: "offline", managedReconnectBlocked: true });
				else if (String(error).includes("pet-update-available")) place({ place: "offline", updateAvailable: true });
				else fail();
			} finally {
				connecting = false;
			}
		};
		const reactionAt = new Map<string, number>();
		const automaticReaction = (e: Event) => {
			const pet = petState.get();
			if (cancelled || !pet || pet.hidden || (pet.place !== "island" && pet.place !== "desktop")) return;
			const data = petEventData((e as CustomEvent<unknown>).detail, petMotion(profileMotion.current, reduced()));
			if (!data || (!pet.experienceV1 && !standardEvents.has(data.event))) return;
			if (e.type === PET_REACTION_CHANNEL) {
				const now = performance.now();
				if (now - (reactionAt.get(data.event) ?? -Infinity) < 900) return;
				reactionAt.set(data.event, now);
			}
			void invoke("event", data).catch(() => {});
		};
		const action = (e: Event) => {
			const name = (e as CustomEvent<Action>).detail;
			const pet = petState.get();
			if (cancelled || !pet) return;
			if (name === "retry" && pet.place === "offline") {
				void start();
				return;
			}
			if (pet.place !== "island" && pet.place !== "desktop") return;
			const retry = () => {
				const next = petState.get();
				if (next && next.place !== "offline") place({ ...next, busy: false, retry: true });
			};
			if (name === "settings" && pet.nativeDock) {
				void invoke("settings").catch(openPetSettings);
				return;
			}
			if (name === "hide" || name === "show") {
				if (!pet.experienceV1 || pet.busy || Boolean(pet.hidden) !== (name === "show")) return;
				place({ ...pet, busy: true, retry: false });
				window.clearTimeout(timer);
				timer = window.setTimeout(() => {
					if (petState.get()?.busy) retry();
				}, 3800);
				void setPetVisibility(name).catch(retry);
				return;
			}
			if (pet.hidden) return;
			if (name === "dress") {
				if (pet.nativeDock) void invoke("dress").catch(retry);
				return;
			}
			if (name === "dock" || name === "release") {
				if (pet.busy || (name === "dock") !== (pet.place === "desktop")) return;
				const islandRect = coords();
				if (!islandRect) {
					retry();
					return;
				}
				place({ ...pet, busy: true, retry: false });
				window.clearTimeout(timer);
				timer = window.setTimeout(() => {
					if (petState.get()?.busy) retry();
				}, 3800);
				const move = () =>
					invoke(
						name,
						name === "dock" ? {} : { islandRect, impulse: { vx: reduced() ? 0 : 140, vy: reduced() ? 0 : -100 } },
					);
				const placeOnIsland = async () => {
					await invoke("bounds", { islandRect });
					if (pet.experienceV1 && masked !== false && !cancelled && coords()) {
						await invoke("visibility", { mode: "unmask" });
						masked = false;
					}
					if (cancelled) return;
					if (!coords() || petState.get()?.hidden) return retry();
					await move();
				};
				void (name === "dock" && pet.nativeDock ? placeOnIsland() : move()).catch(retry);
			} else if ((name === "coo" || name === "ruian-wolf") && pet.figuresV1) {
				window.clearTimeout(swap);
				swap = window.setTimeout(() => {
					if (!cancelled) void invoke("figure", { figure: name }).catch(retry);
				}, 65);
			} else if (name === "hydration.due" || name === "pet.sleep") {
				automaticReaction(e);
			}
		};
		const offs = [
			listen<Snapshot>("coopanion://state", ({ payload }) => acceptSnapshot(payload)),
			listen("coopanion://error", () => {
				stateRevision++;
				fail();
			}),
		];
		void Promise.all(offs)
			.then(() => start())
			.catch(fail);
		let anchorFrame = 0;
		const refreshAnchor = () => {
			window.cancelAnimationFrame(anchorFrame);
			anchorFrame = window.requestAnimationFrame(() => void syncing());
		};
		const poll = window.setInterval(syncing, 120);
		window.addEventListener(PET_ANCHOR_CHANNEL, refreshAnchor);
		window.addEventListener(eventName, action);
		window.addEventListener(PET_REACTION_CHANNEL, automaticReaction);
		return () => {
			cancelled = true;
			petState.set(null);
			window.removeEventListener(PET_ANCHOR_CHANNEL, refreshAnchor);
			window.cancelAnimationFrame(anchorFrame);
			window.removeEventListener(eventName, action);
			window.removeEventListener(PET_REACTION_CHANNEL, automaticReaction);
			window.clearInterval(poll);
			window.clearTimeout(startupTimer);
			window.clearTimeout(timer);
			window.clearTimeout(swap);
			for (const off of offs) void off.then((f) => f()).catch(() => {});
			// Rust owns the process lifetime and watches the saved opt-in. A WebView remount
			// must drop its listeners without shutting down the running companion.
		};
	}, [allowed]);
	return null;
}
