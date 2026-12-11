import { describe, expect, test } from "bun:test";
import {
	fitPrompterPages,
	markdownToPlainText,
	predominantReadingUnit,
	sentenceDurationMs,
	splitPrompterParagraphs,
	splitPrompterText,
	wrapIndex,
} from "./islandPrompterCore";

test("paginates a long sentence without changing the text or splitting emoji", () => {
	const sentence = "开场👨‍👩‍👧‍👦继续说到最后一行。";
	const pages = fitPrompterPages(
		sentence,
		(page) => Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(page)).length <= 3,
	);
	expect(pages[0]).toBe("开场👨‍👩‍👧‍👦");
	expect(pages.join("")).toBe(sentence);
	expect(fitPrompterPages("短句。", () => true)).toEqual(["短句。"]);
});

describe("Island Prompter text helpers", () => {
	test("converts common Markdown to editable plain text", () => {
		expect(markdownToPlainText("# Intro\n\n**Hello** [world](https://example.com)\n- next")).toBe(
			"Intro\n\nHello world\nnext",
		);
	});

	test("splits Chinese, English and mixed sentences without losing punctuation", () => {
		expect(splitPrompterText("你好！ How are you? 我很好。Next line")).toEqual([
			"你好！",
			"How are you?",
			"我很好。",
			"Next line",
		]);
	});

	test("keeps paragraphs distinct for manual navigation", () => {
		expect(splitPrompterParagraphs("第一段\n\nSecond paragraph\ncontinued")).toEqual([
			"第一段",
			"Second paragraph\ncontinued",
		]);
	});

	test("chooses CPM or WPM based on script and bounds reading durations", () => {
		expect(predominantReadingUnit("你好，世界")).toBe("cpm");
		expect(predominantReadingUnit("Hello there.")).toBe("wpm");
		expect(sentenceDurationMs("Hello there.", 120, "auto")).toBe(1000);
		expect(sentenceDurationMs("你好世界。", 120, "auto")).toBe(2500);
	});

	test("clamps saved positions when scripts change", () => {
		expect(wrapIndex(8, 3)).toBe(2);
		expect(wrapIndex(-2, 3)).toBe(0);
		expect(wrapIndex(8, 0)).toBe(0);
	});
});
