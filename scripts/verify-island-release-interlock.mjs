import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";

const workflows = new URL("../.github/workflows/", import.meta.url);
const read = (name) => readFile(new URL(name, workflows), "utf8");
const generic = await read("release.yml");
const candidate = await read("island-0980-task-rotation-candidate.yml");

test("legacy direct publisher cannot race the approved sealed 0.9.80 and 0.9.81 tags or review branch", () => {
	assert.match(
		generic,
		/^ {4}tags: \["v\*", "!v0\.9\.74", "!v0\.9\.75", "!v0\.9\.76", "!v0\.9\.77", "!v0\.9\.78", "!v0\.9\.79", "!v0\.9\.80", "!v0\.9\.81", "!v0\.9\.82", "!v0\.9\.83", "!v0\.9\.84", "!v0\.9\.85"\]$/m,
	);
	assert.match(generic, /github\.ref_name != 'v0\.9\.80'/);
	assert.match(generic, /github\.ref_name != 'v0\.9\.81'/);
	assert.match(generic, /github\.ref_name != 'v0\.9\.82'/);
	assert.match(generic, /!startsWith\(github\.ref_name, 'review\/island-photo-parity-'\)/);
	assert.doesNotMatch(generic.split(/^concurrency:/m)[0], /branches:.*review\//);
});

test("all future direct releases stop before any tag or release mutation on manual dispatch", () => {
	const gate = generic.indexOf("Require sealed parity promotion for current and future releases");
	assert(gate > generic.indexOf("actions/checkout"));
	assert(gate < generic.indexOf('gh api "repos/'));
	assert(gate < generic.indexOf("tauri-apps/tauri-action"));
	assert.match(generic, /\[version\] \(\$parsed\.Groups\[1\]\.Value\) -ge \[version\] '0\.9\.74'/);
	assert.match(generic, /throw 'Use reviewed sealed Windows artifacts and standalone parity validation/);
});

test("guarded review jobs are read-only and no other workflow publishes on the 0.9.80 tag", async () => {
	assert.match(candidate, /branches: \[review\/island-task-rotation-0980\]/);
	assert.match(candidate, /^permissions:\r?\n {2}contents: read$/m);
	assert.match(candidate, /Verify parity with current public standalone Windows release/);
	assert.doesNotMatch(candidate, /contents: write|gh release (?:upload|create|edit)|^ {2}release:/m);

	for (const file of (await readdir(workflows)).filter((name) => name.endsWith(".yml") && name !== "release.yml")) {
		const source = await read(file);
		const triggers = source.match(/^on:\r?\n([\s\S]*?)(?=^\w[^\n]*:)/m)?.[1] ?? "";
		assert.doesNotMatch(triggers, /^ {2}(release|create|workflow_run):/m, file);
		assert.doesNotMatch(triggers, /^ {4}tags:.*(?:v\*|v0\.9\.80)/m, file);
	}
});

for (const [version, workflow] of [
	["0.9.80", "island-0980-task-rotation-candidate.yml"],
	["0.9.81", "island-0981-shortcuts-candidate.yml"],
	["0.9.85", "island-0985-adaptive-candidate.yml"],
	["0.9.84", "island-0984-adaptive-candidate.yml"],
	["0.9.83", "island-0983-adaptive-candidate.yml"],
	["0.9.82", "island-0982-adaptive-candidate.yml"],
]) {
	test(`${version} localized release notes match the exact in-app update highlights`, async () => {
		const notes = await readFile(new URL(`../docs/changelog/island-${version}.md`, import.meta.url), "utf8");
		const view = await readFile(new URL("../src/components/island/PostUpdateNotice.tsx", import.meta.url), "utf8");
		const block = view.split(`"${version}": {`)[1].split("\n\t},")[0];
		for (const [language, heading] of [
			["en", "English"],
			["zh", "中文"],
		]) {
			const { groups } = [...block.matchAll(/(?<key>en|zh):\s*\[(?<items>[^\]]*)\]/g)].find(
				({ groups }) => groups.key === language,
			);
			const items = [...groups.items.matchAll(/"(?:[^"\\]|\\.)*"/g)].map(([item]) => JSON.parse(item));
			const docs = notes
				.split(`## ${heading}`)[1]
				.split(/^## /m)[0]
				.split(/\r?\n/)
				.filter((line) => line.startsWith("- "))
				.map((line) => line.slice(2));
			assert.ok(docs.length >= 1);
			assert.deepEqual(items, docs);
		}
		const highlightCountRule = !["0.9.80", "0.9.81"].includes(version)
			? /assert\(expected\.length >= 1,/
			: /assert\.equal\(expected\.length,2,/;
		assert.match(await read(workflow), highlightCountRule);
	});
}
