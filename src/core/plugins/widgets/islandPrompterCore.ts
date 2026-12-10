export type PrompterMode = "auto" | "manual";

export function markdownToPlainText(source: string): string {
	return source
		.replace(/```[\s\S]*?```/g, (block) => block.replace(/^```[^\n]*\n?|\n?```$/g, ""))
		.replace(/`([^`]+)`/g, "$1")
		.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
		.replace(/^\s{0,3}#{1,6}\s+/gm, "")
		.replace(/^\s*>\s?/gm, "")
		.replace(/^\s*[-*+]\s+/gm, "")
		.replace(/^\s*\d+[.)]\s+/gm, "")
		.replace(/[*_~]{1,3}([^*_~]+)[*_~]{1,3}/g, "$1")
		.replace(/\r\n?/g, "\n")
		.replace(/[\t ]+\n/g, "\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

export function splitPrompterText(text: string): string[] {
	const normalized = text.replace(/\r\n?/g, "\n").trim();
	if (!normalized) return [];
	const segmenter =
		typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "sentence" }) : null;
	const chunks = segmenter
		? Array.from(segmenter.segment(normalized), (part) => part.segment.trim()).filter(Boolean)
		: (normalized.match(/[^.!?。！？\n]+(?:[.!?。！？]+[”’"')\]]*)?|\n+/gu)?.map((part) => part.trim()) ?? [
				normalized,
			]);
	return chunks.filter(Boolean);
}

export function splitPrompterParagraphs(text: string): string[] {
	return text
		.replace(/\r\n?/g, "\n")
		.split(/\n\s*\n/u)
		.map((paragraph) => paragraph.trim())
		.filter(Boolean);
}

export function predominantReadingUnit(text: string): "cpm" | "wpm" {
	const cjk = (text.match(/[\u3400-\u9fff\uf900-\ufaff]/gu) ?? []).length;
	const latinWords = (text.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/gu) ?? []).length;
	return cjk >= latinWords ? "cpm" : "wpm";
}

export function sentenceDurationMs(sentence: string, speed: number, mode: PrompterMode): number {
	const safeSpeed = Math.max(20, Math.min(1000, Number.isFinite(speed) ? speed : 180));
	const amount =
		mode === "auto" && predominantReadingUnit(sentence) === "cpm"
			? Array.from(sentence.replace(/\s/gu, "")).length
			: (sentence.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/gu) ?? [sentence]).length;
	return Math.max(850, Math.round((amount / safeSpeed) * 60_000));
}

export function wrapIndex(index: number, length: number): number {
	return length <= 0 ? 0 : Math.max(0, Math.min(length - 1, Math.trunc(index)));
}
