export interface MemoItem {
	id: string;
	text: string;
	done: boolean;
}

export type MemoMarkdownToken =
	| { kind: "text"; value: string }
	| { kind: "bold"; value: string }
	| { kind: "italic"; value: string }
	| { kind: "code"; value: string }
	| { kind: "tag"; value: string }
	| { kind: "link"; label: string; url: string };

const SAFE_URL_RE = /^https?:\/\//i;
const TOKEN_RE =
	/(\*\*[^*\n]+?\*\*|`[^`\n]+?`|\[[^\]\n]+?\]\([^)\s]+?\)|\*[^*\n]+?\*|(?:^|\s)#[A-Za-z0-9_\u4e00-\u9fff-]+)/g;

export function parseMemoMarkdownTokens(input: string): MemoMarkdownToken[] {
	const tokens: MemoMarkdownToken[] = [];
	let lastIndex = 0;

	for (const match of input.matchAll(TOKEN_RE)) {
		const raw = match[0];
		const idx = match.index ?? 0;
		let start = idx;
		let segment = raw;

		if (/^\s#/.test(raw)) {
			const wsLen = raw.length - raw.trimStart().length;
			start += wsLen;
			segment = raw.slice(wsLen);
		}

		if (start > lastIndex) {
			tokens.push({ kind: "text", value: input.slice(lastIndex, start) });
		}

		if (segment.startsWith("**") && segment.endsWith("**") && segment.length > 4) {
			tokens.push({ kind: "bold", value: segment.slice(2, -2) });
		} else if (segment.startsWith("`") && segment.endsWith("`") && segment.length > 2) {
			tokens.push({ kind: "code", value: segment.slice(1, -1) });
		} else if (segment.startsWith("*")) {
			tokens.push({ kind: "italic", value: segment.slice(1, -1) });
		} else if (segment.startsWith("#")) {
			tokens.push({ kind: "tag", value: segment });
		} else if (segment.startsWith("[")) {
			const linkMatch = segment.match(/^\[([^\]\n]+)\]\(([^)\s]+)\)$/);
			if (linkMatch && SAFE_URL_RE.test(linkMatch[2])) {
				tokens.push({ kind: "link", label: linkMatch[1], url: linkMatch[2] });
			} else {
				tokens.push({ kind: "text", value: linkMatch ? linkMatch[1] : segment });
			}
		} else {
			tokens.push({ kind: "text", value: segment });
		}

		lastIndex = idx + raw.length;
	}

	if (lastIndex < input.length) {
		tokens.push({ kind: "text", value: input.slice(lastIndex) });
	}
	return tokens;
}

export function formatMemosAsMarkdown(memos: MemoItem[]): string {
	return memos.map((item) => `- [${item.done ? "x" : " "}] ${item.text}`).join("\n");
}
