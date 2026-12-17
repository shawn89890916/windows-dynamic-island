import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const exe = process.env.ISLAND_QA_EXE;
const mode = process.argv[2];
assert.equal(process.env.GITHUB_ACTIONS, "true");
assert.ok(exe && ["fresh", "again", "predecessor", "restricted", "invalid", "disabled"].includes(mode));
const debug = "http://127.0.0.1:48357";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(fn, desc, timeoutMs = 75_000) {
	for (const end = Date.now() + timeoutMs; Date.now() < end; ) {
		try {
			const value = await fn();
			if (value) return value;
		} catch {}
		await sleep(350);
	}
	throw Error(`Timed out: ${desc}`);
}
async function connect(page) {
	const ws = new WebSocket(page.webSocketDebuggerUrl);
	await new Promise((resolve, reject) => {
		ws.onopen = resolve;
		ws.onerror = reject;
	});
	let seq = 0;
	const pending = new Map();
	ws.onmessage = ({ data }) => {
		const message = JSON.parse(data);
		pending.get(message.id)?.(message);
		pending.delete(message.id);
	};
	return {
		close: () => ws.close(),
		evalCode: (expression) =>
			new Promise((resolve, reject) => {
				const id = ++seq;
				pending.set(id, (response) => {
					if (response.error || response.result?.exceptionDetails) reject(Error("WebView evaluation failed"));
					else resolve(response.result.result.value);
				});
				ws.send(
					JSON.stringify({
						id,
						method: "Runtime.evaluate",
						params: { expression, awaitPromise: true, returnByValue: true, userGesture: true },
					}),
				);
			}),
	};
}
async function getView(label) {
	for (const page of await (await fetch(`${debug}/json/list`)).json()) {
		if (page.type !== "page") continue;
		const view = await connect(page);
		if (await view.evalCode(`window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label === ${JSON.stringify(label)}`))
			return view;
		view.close();
	}
}
const invoke = (view, command, args = {}) =>
	view.evalCode(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(command)}, ${JSON.stringify(args)})`);

const child = spawn(exe, [], {
	windowsHide: true,
	stdio: "ignore",
	env: {
		...process.env,
		WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-address=127.0.0.1 --remote-debugging-port=48357",
	},
});
try {
	const view = await waitFor(() => getView("island"), "installed signed Island");
	try {
		if (mode === "disabled") {
			await sleep(5000);
			const pet = (await invoke(view, "get_settings"))["plugins.installed"][0];
			assert.equal(pet.enabled, false);
			assert.equal(pet.customSettings.allowSidecar, false);
			assert.equal(await view.evalCode('Boolean(document.querySelector("[data-pet-native-target]"))'), false);
		} else if (mode === "invalid") {
			const setup = await waitFor(() => getView("settings"), "failed Pet install");
			try {
				await waitFor(
					() => setup.evalCode('document.querySelector("[role=alert]")?.innerText.includes("Existing files")'),
					"invalid runtime kept",
				);
				assert.deepEqual((await invoke(view, "get_settings"))["plugins.installed"], []);
			} finally {
				setup.close();
			}
		} else if (mode === "restricted") {
			const setup = await waitFor(() => getView("settings"), "restricted Pet window");
			try {
				await waitFor(
					() => setup.evalCode('document.querySelector("[role=alert]")?.innerText.includes("restricted")'),
					"restricted mode respected",
				);
				assert.deepEqual((await invoke(view, "get_settings"))["plugins.installed"], []);
			} finally {
				setup.close();
			}
		} else {
			await waitFor(
				async () => {
					const p = (await invoke(view, "get_settings"))["plugins.installed"]?.find(
						(p) => p.manifest.id === "com.island.coopanion",
					);
					return (
						p?.enabled &&
						p.customSettings.allowSidecar === true &&
						p.packageSha256 === "e0001aba6375b9b5c8619fd10a1363d4b40eee3bc9280b3b124474a266cce669"
					);
				},
				"automatic trusted plugin installation without settings clicks",
				300000,
			);
			const upgraded = process.env.ISLAND_QA_LXK_UPGRADE === "true" && mode === "again";
			const expectedFigure = upgraded ? "coo" : mode === "again" ? "lxk" : "ruian-wolf";
			if (upgraded) {
				const activeOldPet = async () => {
					const state = await invoke(view, "coopanion_control", { action: "state", data: {} });
					return state?.nativeDock && !state.hidden && state.figure === expectedFigure;
				};
				try {
					await waitFor(activeOldPet, "old authorized native pet starts automatically", 25000);
				} catch (error) {
					if (process.env.ISLAND_QA_LOCK_ROLLBACK !== "true") throw error;
					const state = await invoke(view, "coopanion_control", { action: "state", data: {} }).catch(() => null);
					console.log("Fault fixture before reconnect", {
						figure: state?.figure,
						hidden: state?.hidden,
						native: state?.nativeDock,
					});
					const action = await view.evalCode(`(() => {
						const button=[...document.querySelectorAll("button")].find(e=>/^(Reconnect|重新连接)$/.test(e.textContent.trim())&&!e.disabled);
						if(button){button.click();return "Reconnect button";}
						window.dispatchEvent(new CustomEvent("island-coopanion-host", {detail:"retry"}));
						return "Reconnect handler";
					})()`);
					console.log("Fault fixture requested the application's normal", action);
					await waitFor(activeOldPet, "previous Coo reconnects through the supported action");
				}
				await waitFor(
					() =>
						execFileSync("powershell.exe", ["-NoProfile", "-File", "scripts/verify-pet-hwnd.ps1"], {
							encoding: "utf8",
							windowsHide: true,
						}).trim(),
					"exactly one visible native Coo before fault injection",
				);
				console.log("Previous Coo skin and its unique native window are active before inserting file lock");
				await invoke(view, "open_settings");
				const settings = await waitFor(() => getView("settings"), "ordinary update opens real settings window");
				try {
					assert.equal(await invoke(settings, "coopanion_provision", { action: "status" }), "update");
					await settings.evalCode(
						'localStorage.setItem("settings_navigate","/plugins/com.island.coopanion");window.dispatchEvent(new StorageEvent("storage",{key:"settings_navigate"}));true',
					);
					const offer =
						'[...document.querySelectorAll("button")].find(e=>/^(Update desktop pet|更新桌宠)$/.test(e.textContent.trim())&&!e.disabled)';
					await waitFor(() => settings.evalCode(`Boolean(${offer})`), "localized desktop pet runtime update button");
					const lockTest = process.env.ISLAND_QA_LOCK_ROLLBACK === "true";
					if (lockTest) {
						const base = join(process.env.LOCALAPPDATA, "com.heyyczer.dynamicisland", "coopanion");
						const target = join(base, "portable", "Coopanion.exe");
						const userMarker = join(base, "profile", "island-qa-existing-profile.txt");
						const markerText = "existing profile safe";
						await writeFile(userMarker, markerText);
						// Borrow a read handle with no FILE_SHARE_DELETE. This does not
						// modify the original Pet executable, ACL, app profile or process.
						const lockCommand =
							'$f=[IO.File]::Open($env:ISLAND_QA_LOCK_TARGET,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::ReadWrite); try{ [Console]::WriteLine("LOCKED"); [Console]::In.ReadLine() | Out-Null } finally { $f.Dispose() }';
						const lock = spawn("powershell.exe", ["-NoProfile", "-Command", lockCommand], {
							env: { ...process.env, ISLAND_QA_LOCK_TARGET: target },
							windowsHide: true,
							stdio: ["pipe", "pipe", "ignore"],
						});
						try {
							let ready = false;
							lock.stdout.on("data", (data) => {
								if (String(data).includes("LOCKED")) ready = true;
							});
							await waitFor(() => ready, "read-only Windows non-delete lock", 10000);
							await settings
								.evalCode(`(() => {
								const api = window.__TAURI_INTERNALS__;
								const desc = Object.getOwnPropertyDescriptor(api,"invoke");
								window.__qaUpdateIPC = [];
								if (!desc?.writable && !desc?.configurable) return "immutable";
								const original = api.invoke.bind(api);
								Object.defineProperty(api,"invoke",{...desc,value:(name,args,...rest)=>{
									const result=original(name,args,...rest);
									if(name==="coopanion_provision" && args.action==="update"){
										const entry={call:performance.now()};
										window.__qaUpdateIPC.push(entry);
										result.then(
											value=>{entry.result=/^(updated|present|installed)$/.test(String(value))?value:"other-success";},
											error=>{const value=String(error);entry.result=/^(checksum|busy|disk|disk-space|existing-invalid|pet-files-in-use|unsupported-local|network|unavailable)$/.test(value)?value:"other-error";},
										);
									}
									return result;
								}});
								return "observed, not modified";
							})()`)
								.then((result) => console.log("Disposable update IPC observation", result));
							await settings.evalCode(`(() => {
								window.__qaPetLockedNotice = false;
								const observer = new MutationObserver(() => {
									if (/couldn.t replace the desktop pet files|暂时无法替换桌宠文件/i.test(document.body.innerText)) window.__qaPetLockedNotice = true;
								});
								observer.observe(document.body,{subtree:true,childList:true,characterData:true});
								${offer}.click();
								return true;
							})()`);
							await waitFor(
								() => settings.evalCode("window.__qaPetLockedNotice"),
								"truthful file-in-use notice for actual pinned tree",
								75000,
							);
							assert.equal(
								await invoke(settings, "coopanion_provision", { action: "status" }),
								"update",
								"original verified tree, not partial update",
							);
							assert.equal(await readFile(userMarker, "utf8"), markerText, "existing profile sibling survives");
							assert.equal(existsSync(join(base, "portable.previous")), false, "original path not retired");
							console.log(
								"Confirmed the real locked update left the full original pinned installation and profile unchanged",
							);
						} finally {
							lock.stdin.end("\n");
							await waitFor(() => lock.exitCode !== null, "release disposable read-only Windows lock", 10000);
							assert.equal(lock.exitCode, 0, "lock-holding process completed and relinquished its file handle");
						}
						const probe = `$p=$env:ISLAND_QA_LOCK_TARGET; $managed=@(Get-CimInstance Win32_Process -Filter "Name='Coopanion.exe'" | Where-Object { $_.ExecutablePath -eq $p -and $_.CommandLine -match "--pet-host" }); if ($managed.Count) { throw "Managed pet is still open" }; $f=[IO.File]::Open($p,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::None); $f.Dispose(); Write-Output "UNLOCKED"`;
						await waitFor(
							() =>
								execFileSync("powershell.exe", ["-NoProfile", "-Command", probe], {
									env: { ...process.env, ISLAND_QA_LOCK_TARGET: target },
									windowsHide: true,
									encoding: "utf8",
									timeout: 6000,
									stdio: ["ignore", "pipe", "pipe"],
								}).trim() === "UNLOCKED",
							"actual existing runtime file is unlocked and managed process exited before same-session retry",
							16000,
						);
						console.log("Exclusive read probe passed; no process holds the previous Pet binary before retry");
						await settings.evalCode(`(() => {
							const seen=window.__qaRetrySignals=new Set();
							const observer=new MutationObserver(()=>{
								const text=document.body.innerText;
								if(/Updating desktop pet|正在更新桌宠/i.test(text)) seen.add("activity");
								if(/Desktop pet updated|桌宠已更新/i.test(text)) seen.add("success");
								if(/couldn.t replace the desktop pet files|暂时无法替换桌宠文件/i.test(text)) seen.add("lock");
								if(/couldn.t be installed or updated|安装或更新失败/i.test(text)) seen.add("other-failure");
							});
							observer.observe(document.body,{subtree:true,childList:true,characterData:true});
							return true;
						})()`);
						await waitFor(() => settings.evalCode(`Boolean(${offer})`), "real retry still offered after failure");
					}
					await settings.evalCode(`${offer}.click();true`);
					await waitFor(
						async () => (await invoke(settings, "coopanion_provision", { action: "status" })) === "present",
						"verified LXK asset update through real settings",
						lockTest ? 65000 : 210000,
					).catch(async (error) => {
						if (lockTest) {
							const observed = await settings
								.evalCode("({retry:Array.from(window.__qaRetrySignals??[]),calls:window.__qaUpdateIPC??[]})")
								.catch(() => ({ available: false }));
							console.log("Same native Settings session, observed retry:", observed);
						}
						throw error;
					});
					await waitFor(async () => {
						const state = await invoke(view, "coopanion_control", { action: "state", data: {} });
						return state?.nativeDock && !state.hidden && state.figure === expectedFigure;
					}, "settings update restarts the prior authorized pet with its existing figure");
					console.log("Verified real settings update installed LXK and restarted original selection", expectedFigure);
					await settings.evalCode(
						'setTimeout(()=>document.querySelector(".settings-titlebar button:last-child").click(),100);true',
					);
				} finally {
					settings.close();
				}
				await waitFor(async () => {
					const open = await getView("settings");
					open?.close();
					return !open;
				}, "close the real settings after update");
			}
			await waitFor(async () => {
				const state = await invoke(view, "coopanion_control", { action: "state", data: {} });
				if (!state?.nativeDock || state.hidden || state.figure !== expectedFigure) return false;
				console.log("Verified native Starry Wolf", mode, state.figure);
				return true;
			}, "automatic native pet with expected current figure").catch(async (e) => {
				const state = await invoke(view, "coopanion_control", { action: "state", data: {} });
				console.log("Actual native state", state?.figure, state?.nativeDock, state?.hidden);
				throw e;
			});
			await waitFor(
				() =>
					execFileSync("powershell.exe", ["-NoProfile", "-File", "scripts/verify-pet-hwnd.ps1"], {
						encoding: "utf8",
						windowsHide: true,
					}).trim(),
				"automatic native pet window",
			);
			console.log("Verified native pet HWND before any clicks", mode);
			await sleep(3000);
			const inspect = () =>
				view.evalCode(
					'({target:!!document.querySelector("[data-pet-native-target]"),surface:document.querySelector("[data-island-surface]")?.getBoundingClientRect().toJSON(),hit:!!document.querySelector("[data-pet-native-target] button"),hidden:document.hidden})',
				);
			console.log("Pet UI", mode, await inspect());
			await waitFor(async () => (await inspect()).target, "automatic drop target", 25000);
			assert.ok((await inspect()).hit, "automatic desktop pet can return to the island");
			await view.evalCode('document.querySelector("[data-pet-native-target] button").click();true');
			await waitFor(async () => {
				const target = await view.evalCode('Boolean(document.querySelector("[data-pet-native-target]"))');
				const state = await invoke(view, "coopanion_control", { action: "state", data: {} });
				return target && state?.docked && !state.hidden;
			}, "live native companion target");
			assert.equal((await getView("settings"))?.close, undefined, "no settings page left open");
			const { verifyLxk } = await import("./verify-pet-lxk.mjs");
			await verifyLxk({ view, invoke, waitFor, mode });
			if (mode === "predecessor" && process.env.ISLAND_QA_LOCK_ROLLBACK === "true") await sleep(6500);
			await invoke(view, "coopanion_control", { action: "stop", data: {} });
		}
		assert.equal(
			await readFile(join(process.env.APPDATA, "com.heyyczer.dynamicisland", "pet-setup.pending")).then(
				() => true,
				() => false,
			),
			false,
		);
		console.log("Pet edition Windows acceptance passed:", mode);
	} finally {
		view.close();
	}
} finally {
	if (child.pid && child.exitCode === null)
		try {
			execFileSync(join(process.env.SystemRoot, "System32", "taskkill.exe"), ["/PID", String(child.pid), "/T", "/F"], {
				stdio: "ignore",
			});
		} catch {}
}
