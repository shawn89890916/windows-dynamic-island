import { listen } from "@tauri-apps/api/event";
import { ArrowDownRight, ArrowUpLeft, Coffee, Moon, PawPrint, Settings2 } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { command } from "../bridge";
import { useT } from "../i18n";
import { createStore } from "../island";
import { type Figure, mergePet, type Pet, type Snapshot, safePortrait } from "./coopanionModel";

export const PET_ID = "com.island.coopanion";
export const PET_HASH = "e0001aba6375b9b5c8619fd10a1363d4b40eee3bc9280b3b124474a266cce669";

export const petState = createStore<Pet | null>(null);

const eventName = "island-coopanion-host";
const invoke = (action: string, data: unknown = {}) => command("coopanion_control", { action, data });
type Action = "dress" | "dock" | "release" | "retry" | "hydration.due" | "pet.sleep" | Figure;
export const requestPet = (detail: Action) => window.dispatchEvent(new CustomEvent(eventName, { detail }));
export const openPetSettings = () => {
	localStorage.setItem("settings_navigate", `/plugins/${PET_ID}`);
	void command("open_settings");
};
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
	const status = pet?.standaloneOpen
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
				) : canStart && place === "offline" ? (
					<button type="button" data-no-drag className={primary} onClick={() => requestPet("retry")}>
						{t("pluginSettings.petReconnect")}
					</button>
				) : (
					<button type="button" data-no-drag className={primary} onClick={openPetSettings}>
						{t("pluginSettings.petManage")}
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
		let askedStart = false,
			cancelled = false,
			connecting = false,
			timer = 0,
			swap = 0,
			geometry = "";
		const place = (pet: Pet | null) => {
			if (!cancelled) petState.set(pet);
		};
		const fail = () => place({ place: "offline" });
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
				(!hit.matches("[data-pet-native-target]") && hit.closest("[aria-hidden=true]"))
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
		const syncing = () => {
			const pet = petState.get();
			if (pet?.place !== "desktop" && !(pet?.nativeDock && pet.place === "island")) return;
			const islandRect = coords();
			if (!islandRect) return;
			const key = JSON.stringify(islandRect);
			if (key === geometry) return;
			geometry = key;
			void invoke("bounds", { islandRect }).catch(() => {
				geometry = "";
			});
		};
		const start = async (retry = false) => {
			if (cancelled || connecting) return;
			connecting = true;
			geometry = "";
			place({ place: "starting" });
			try {
				if (retry) await invoke("stop");
				if (!cancelled) {
					askedStart = true;
					await invoke("start");
				}
			} catch (error) {
				if (String(error).includes("standalone-running")) place({ place: "offline", standaloneOpen: true });
				else fail();
			} finally {
				connecting = false;
			}
		};
		const action = (e: Event) => {
			const name = (e as CustomEvent<Action>).detail;
			const pet = petState.get();
			if (cancelled || !pet) return;
			if (name === "retry" && pet.place === "offline") {
				void start(true);
				return;
			}
			if (pet.place !== "island" && pet.place !== "desktop") return;
			const retry = () => {
				const next = petState.get();
				if (next && next.place !== "offline") place({ ...next, busy: false, retry: true });
			};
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
				void (name === "dock" && pet.nativeDock ? invoke("bounds", { islandRect }).then(move) : move()).catch(retry);
			} else if ((name === "coo" || name === "ruian-wolf") && pet.figuresV1) {
				window.clearTimeout(swap);
				swap = window.setTimeout(() => {
					if (!cancelled) void invoke("figure", { figure: name }).catch(retry);
				}, 65);
			} else if (name === "hydration.due" || name === "pet.sleep") {
				void invoke("event", {
					source: "dynamic-island",
					event: name,
					motion: reduced() ? "low" : (profileMotion.current ?? "high"),
				}).catch(retry);
			}
		};
		const offs = [
			listen<Snapshot>("coopanion://state", ({ payload }) => {
				if (connecting && payload.offline) return;
				const before = petState.get() ?? { place: "starting" };
				place(mergePet(before, payload));
				if (before.place !== "desktop" && petState.get()?.place === "desktop") geometry = "";
				syncing();
			}),
			listen("coopanion://error", fail),
		];
		void Promise.all(offs)
			.then(() => start())
			.catch(fail);
		const poll = window.setInterval(syncing, 120);
		window.addEventListener(eventName, action);
		return () => {
			cancelled = true;
			petState.set(null);
			window.removeEventListener(eventName, action);
			window.clearInterval(poll);
			window.clearTimeout(timer);
			window.clearTimeout(swap);
			for (const off of offs) void off.then((f) => f()).catch(() => {});
			if (askedStart) void invoke("stop").catch(() => {});
		};
	}, [allowed]);
	return null;
}
