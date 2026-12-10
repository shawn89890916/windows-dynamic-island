import { command, isTauri } from "./bridge";

type PickerKind = "plugin" | "schedule" | "image" | "sound" | "text";
type NativeFile = { name: string; mime: string; size: number; base64: string };

/** A single upload/import picker shared by settings and plugin widgets. */
export async function pickLocalFile(kind: PickerKind, accept: string, maxBytes: number): Promise<File | undefined> {
	if (!isTauri) return pickInBrowser(accept);
	const picked = await command<NativeFile | null>("pick_file", { kind, maxBytes });
	if (!picked) return;
	const binary = atob(picked.base64);
	const bytes = new Uint8Array(binary.length);
	for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
	const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
	return new File([buffer], picked.name, { type: picked.mime });
}

export function logFileOperation(
	source: "plugin-import" | "schedule-import" | "schedule-avatar" | "ai-image" | "prompter-import",
	event: "started" | "completed" | "cancelled" | "failed",
) {
	if (isTauri) void command("diagnostics_upload_event", { source, event }).catch(() => {});
}

function pickInBrowser(accept: string): Promise<File | undefined> {
	return new Promise((resolve, reject) => {
		const input = document.createElement("input");
		input.type = "file";
		input.accept = accept;
		input.tabIndex = -1;
		input.style.position = "fixed";
		input.style.opacity = "0";
		input.style.pointerEvents = "none";
		document.body.append(input);
		let settled = false;
		const cleanup = (file?: File) => {
			if (settled) return;
			settled = true;
			input.remove();
			window.removeEventListener("focus", onFocus);
			file ? resolve(file) : resolve(undefined);
		};
		const onFocus = () => window.setTimeout(() => cleanup(input.files?.[0]), 0);
		input.addEventListener("change", () => cleanup(input.files?.[0]), { once: true });
		input.addEventListener("cancel", () => cleanup(), { once: true });
		window.addEventListener("focus", onFocus, { once: true });
		try {
			input.click();
		} catch (error) {
			settled = true;
			input.remove();
			window.removeEventListener("focus", onFocus);
			reject(error);
		}
	});
}
