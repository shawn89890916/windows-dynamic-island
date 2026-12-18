export type Figure = "coo" | "ruian-wolf";
export type Pet = {
	place: "starting" | "island" | "desktop" | "offline";
	figure?: string;
	inkAspect?: number;
	portrait?: string;
	figuresV1?: boolean;
	nativeDock?: boolean;
	experienceV1?: boolean;
	hidden?: boolean;
	magnet?: boolean;
	standaloneOpen?: boolean;
	legacyHeld?: boolean;
	updateAvailable?: boolean;
	busy?: boolean;
	retry?: boolean;
};
export type Snapshot = {
	docked?: boolean;
	offline?: boolean;
	experienceV1?: boolean;
	hidden?: boolean;
	figure?: unknown;
	inkAspect?: unknown;
	portrait?: unknown;
	nativeDock?: boolean;
	magnet?: boolean;
	figuresV1?: boolean;
};
export const safePortrait = (value: unknown): value is string =>
	typeof value === "string" && value.length < 8600 && /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/=]+$/.test(value);
export const mergePet = (pet: Pet, data: Snapshot): Pet => {
	if (data.offline === true) return { place: "offline" };
	const place = typeof data.docked === "boolean" ? (data.docked ? "island" : "desktop") : pet.place;
	const figure = typeof data.figure === "string" && data.figure ? data.figure : pet.figure;
	return {
		...pet,
		legacyHeld: typeof data.docked === "boolean" ? undefined : pet.legacyHeld,
		place,
		figure,
		inkAspect:
			typeof data.inkAspect === "number" && data.inkAspect >= 1.18 && data.inkAspect <= 2.65
				? data.inkAspect
				: data.inkAspect === undefined && figure === pet.figure
					? pet.inkAspect
					: undefined,
		portrait: safePortrait(data.portrait) ? data.portrait : figure === pet.figure ? pet.portrait : undefined,
		nativeDock: data.nativeDock ?? pet.nativeDock,
		experienceV1: data.experienceV1 ?? pet.experienceV1,
		hidden: data.hidden ?? pet.hidden,
		magnet: data.magnet ?? pet.magnet,
		figuresV1: data.figuresV1 ?? pet.figuresV1,
		busy: place === pet.place && (data.hidden === undefined || data.hidden === (pet.hidden ?? false)) && pet.busy,
		retry: place === pet.place && (data.hidden === undefined || data.hidden === (pet.hidden ?? false)) && pet.retry,
	};
};
