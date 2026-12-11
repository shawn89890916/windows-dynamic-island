import {
	ArrowDownToLineIcon,
	ArrowUpFromLineIcon,
	CircleCheckIcon,
	FileIcon,
	LaptopIcon,
	PlusIcon,
	RadioTowerIcon,
	XIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../../../components/ui/button";
import { command, isTauri, useTauriEvent } from "../../bridge";
import { useLocale } from "../../i18n";
import { useIsland } from "../../island";
import { setPluginActivity } from "../activity";
import { usePanelSummary } from "./usePanelSummary";

const ID = "com.island.island-drop";
const EVENT = "island-drop://state";
const BLUE = "#65B9FF";
const PHASES = {
	connecting: ["Connecting…", "正在连接…"],
	waiting: ["Waiting for approval", "等待对方确认"],
	verifying: ["Verify incoming connection", "核对接收连接"],
	request: ["Incoming transfer", "收到文件请求"],
	sending: ["Sending", "正在发送"],
	receiving: ["Receiving", "正在接收"],
	declined: ["Declined", "对方已拒绝"],
	canceled: ["Canceled", "已取消"],
	failed: ["Transfer failed", "传输失败"],
	complete: ["Transfer complete", "传输完成"],
} as const;
type FileInfo = { name: string; size: number };
type Device = { id: string; name: string; receive: boolean };
type Transfer = {
	id: number;
	incoming: boolean;
	device: string;
	peer: string;
	files: FileInfo[];
	total: number;
	bytes: number;
	speed: number;
	code?: string | null;
	confirmed: boolean;
	phase: keyof typeof PHASES;
	error?: string | null;
	saved: string[];
};
type Snapshot = {
	id: string;
	devices: Device[];
	staged: (FileInfo & { id: number })[];
	transfer?: Transfer | null;
	error?: string | null;
	downloadFolder: string;
	trusted: { id: string; name: string }[];
	history: {
		name: string;
		count: number;
		device: string;
		direction: "send" | "receive";
		state: keyof typeof PHASES;
		time: number;
	}[];
};

const active = (phase?: keyof typeof PHASES) =>
	phase === "connecting" ||
	phase === "waiting" ||
	phase === "verifying" ||
	phase === "request" ||
	phase === "sending" ||
	phase === "receiving";

function useDrop() {
	const [snapshot, setSnapshot] = useState<Snapshot>();
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);
	const seenEvent = useRef(false);
	useTauriEvent<Snapshot>(EVENT, (value) => {
		seenEvent.current = true;
		setSnapshot(value);
	});
	useEffect(() => {
		if (!isTauri) return;
		let current = true;
		void command<Snapshot>("island_drop_state")
			.then((value) => {
				if (current && !seenEvent.current) setSnapshot(value);
			})
			.catch((reason) => {
				if (current && !seenEvent.current) setError(String(reason));
			});
		const onDropError = (event: Event) => setError(String((event as CustomEvent).detail));
		window.addEventListener("island-drop:local-error", onDropError);
		return () => {
			current = false;
			window.removeEventListener("island-drop:local-error", onDropError);
		};
	}, []);
	async function run(name: string, args?: Record<string, unknown>) {
		setError("");
		setBusy(true);
		try {
			await command(name, args);
		} catch (reason) {
			setError(String(reason));
		} finally {
			setBusy(false);
		}
	}
	const action = (name: string, id?: number, peer?: string) =>
		void run("island_drop_action", { action: name, id, peer });
	return { snapshot, error: error || snapshot?.error, busy, run, action };
}

const percent = (row: Transfer) =>
	row.phase === "complete" ? 100 : row.total ? Math.min(100, Math.floor((row.bytes / row.total) * 100)) : 0;

export function IslandDropBackground() {
	const { snapshot } = useDrop();
	const zh = useLocale().startsWith("zh");
	const row = snapshot?.transfer;
	const [finishedId, setFinishedId] = useState<number>();
	useEffect(() => {
		if (row?.phase !== "complete") return;
		const timer = window.setTimeout(() => setFinishedId(row.id), 4500);
		return () => window.clearTimeout(timer);
	}, [row?.id, row?.phase]);
	useEffect(() => {
		if (!row || (!active(row.phase) && !(row.phase === "complete" && row.id !== finishedId))) {
			setPluginActivity(ID, null);
			return;
		}
		const request = (row.phase === "request" || row.phase === "verifying") && Boolean(row.code);
		const complete = row.phase === "complete";
		setPluginActivity(ID, {
			active: true,
			priority: request ? 110 : 82,
			activityKey: request || complete ? `drop:${row.id}:${request ? "request" : "complete"}` : undefined,
			forceExpanded: request,
			standalonePanel: request,
			left: complete ? PHASES.complete[zh ? 1 : 0] : row.device,
			right: request ? PHASES.request[zh ? 1 : 0] : complete ? "" : `${percent(row)}%`,
			shortValue: `${percent(row)}%`,
			progress: request ? undefined : percent(row),
			accent: complete ? "#7BDFA5" : BLUE,
			icon: complete ? "CircleCheck" : row.incoming ? "ArrowDownToLine" : "ArrowUpFromLine",
		});
	}, [finishedId, row, zh]);
	useEffect(() => () => setPluginActivity(ID, null), []);
	return null;
}

function size(bytes: number) {
	if (bytes < 1024) return `${bytes} B`;
	for (const [index, unit] of ["KB", "MB", "GB", "TB"].entries()) {
		const value = bytes / 1024 ** (index + 1);
		if (value < 1024 || unit === "TB") return `${value.toFixed(value < 10 ? 1 : 0)} ${unit}`;
	}
	return `${bytes} B`;
}

function FileRow({ file, remove }: { file: FileInfo; remove?: () => void }) {
	return (
		<li className="flex min-w-0 items-center gap-2 py-0.5 text-xs">
			<FileIcon size={14} className="shrink-0 text-[#65B9FF]" aria-hidden />
			<span className="min-w-0 flex-1 truncate" title={file.name}>
				{file.name}
			</span>
			<span className="shrink-0 tabular-nums text-text-dim">{size(file.size)}</span>
			{remove && (
				<button
					type="button"
					aria-label={file.name}
					onClick={remove}
					className="grid size-6 shrink-0 place-items-center rounded-full hover:bg-white/10"
				>
					<XIcon size={13} />
				</button>
			)}
		</li>
	);
}

export function IslandDropWidget({ settings }: { settings: Record<string, unknown> }) {
	const zh = useLocale().startsWith("zh");
	const copy = (en: string, cn: string) => (zh ? cn : en);
	const { keepOpen } = useIsland();
	const { snapshot, error, busy, run, action } = useDrop();
	const row = snapshot?.transfer;
	useEffect(() => {
		keepOpen(busy, "island-drop-picker");
		return () => keepOpen(false, "island-drop-picker");
	}, [busy, keepOpen]);
	const devices = snapshot?.devices ?? [];
	const receivers = devices.filter((device) => device.receive).length;
	const staged = snapshot?.staged ?? [];
	const hasLists = devices.length > 0 || staged.length > 0;
	const detailed = Boolean(row || hasLists);
	usePanelSummary("com.island.island-drop", !detailed && !error);
	const request = row?.phase === "request" || row?.phase === "verifying";
	const finished = row && !active(row.phase);
	return (
		<section
			className={`flex min-w-0 flex-col gap-2 px-2 py-1 text-sm ${detailed ? "h-full min-h-0" : ""}`}
			data-panel-fill={detailed ? "" : undefined}
		>
			<header className="flex min-w-0 shrink-0 items-center gap-2 font-semibold">
				{!row ? (
					<RadioTowerIcon size={18} color={BLUE} />
				) : row.phase === "complete" ? (
					<CircleCheckIcon size={18} className="text-emerald-300" />
				) : row.incoming ? (
					<ArrowDownToLineIcon size={18} color={BLUE} />
				) : (
					<ArrowUpFromLineIcon size={18} color={BLUE} />
				)}
				<span className="min-w-0 flex-1 truncate">{row ? PHASES[row.phase][zh ? 1 : 0] : "Island Drop (Beta)"}</span>
				{!row && (
					<span className="shrink-0 text-xs tabular-nums text-text-dim">
						{receivers} {copy("available", "台可接收")}
					</span>
				)}
			</header>
			{error && (
				<p role="alert" className="break-words text-xs text-red-300">
					{error}
				</p>
			)}
			{row ? (
				<>
					<p className="min-w-0 truncate text-text-dim" title={row.device}>
						{row.device}
						{row.phase !== "verifying" ? ` · ${size(row.total)}` : ""}
					</p>
					<ul className="min-h-0 min-w-0 flex-1 overflow-y-auto" data-scroll>
						{row.files.map((file, index) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: an offer is immutable and may contain identical names from different folders
							<FileRow key={index} file={file} />
						))}
					</ul>
					{row.code && (request || row.phase === "waiting") && (
						<p className="text-xs text-text-dim">
							{copy("Compare this code on both devices:", "请核对两台设备上的连接码：")}{" "}
							<strong className="font-mono tracking-wider text-[#65B9FF]">{row.code}</strong>
						</p>
					)}
					{(row.phase === "sending" || row.phase === "receiving") && (
						<>
							<progress
								className="h-1.5 w-full accent-[#65B9FF]"
								value={row.bytes}
								max={Math.max(row.total, 1)}
								aria-label={copy("Transfer progress", "传输进度")}
							/>
							<p className="text-xs tabular-nums text-text-dim">
								{percent(row)}% · {size(row.speed)}/s
								{row.speed > 0 ? ` · ~${Math.ceil((row.total - row.bytes) / row.speed)}s` : ""}
							</p>
						</>
					)}
					{row.error && (
						<p role="alert" className="break-words text-xs text-red-300">
							{row.error}
						</p>
					)}
					<div className="flex shrink-0 flex-wrap items-center gap-1.5">
						{request ? (
							<>
								{row.phase === "request" && (
									<Button onClick={() => action("accept", row.id)} disabled={busy || !row.code || row.confirmed}>
										{copy("Code matches · Accept", "连接码一致 · 接收")}
									</Button>
								)}
								<Button onClick={() => action("decline", row.id)} disabled={busy}>
									{copy("Decline", "拒绝")}
								</Button>
							</>
						) : finished ? (
							<>
								{row.phase === "complete" && row.incoming && (
									<>
										<Button onClick={() => action("openFile", row.id)}>
											{copy("Open first file", "打开第一个文件")}
										</Button>
										<Button onClick={() => action("openFolder", row.id)}>
											{copy("Open folder", "打开所在文件夹")}
										</Button>
									</>
								)}
								{row.phase === "complete" && !snapshot?.trusted.some((device) => device.id === row.peer) && (
									<Button onClick={() => action("trust", row.id)}>
										{copy("Trust verified device", "信任已核对的设备")}
									</Button>
								)}
								{row.phase !== "complete" && !row.incoming && staged.length > 0 && (
									<Button onClick={() => action("send", undefined, row.peer)}>{copy("Retry", "重试")}</Button>
								)}
								<Button onClick={() => action("dismiss", row.id)}>{copy("Done", "完成")}</Button>
							</>
						) : (
							<>
								{row.phase === "waiting" && !row.confirmed && (
									<Button disabled={!row.code || busy} onClick={() => action("verify", row.id)}>
										{copy("Code matches", "连接码一致")}
									</Button>
								)}
								<Button onClick={() => action("cancel", row.id)}>{copy("Cancel", "取消")}</Button>
							</>
						)}
					</div>
				</>
			) : (
				<>
					<div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-white/15 px-3 py-1.5">
						<span className="text-xs text-text-dim">{copy("Drop files onto the island", "将文件拖到灵动岛")}</span>
						<Button onClick={() => void run("island_drop_pick")} disabled={busy}>
							<PlusIcon size={14} /> {copy("Add files", "添加文件")}
						</Button>
					</div>
					<div className={`min-h-0 ${hasLists ? "grid flex-1 gap-2" : ""} ${staged.length ? "grid-cols-2" : ""}`}>
						{staged.length > 0 && (
							<div className="flex min-h-0 min-w-0 flex-col">
								<div className="flex items-center justify-between gap-2 text-xs text-text-dim">
									<span>
										{staged.length} · {size(staged.reduce((sum, file) => sum + file.size, 0))}
									</span>
									<Button onClick={() => action("clear")}>{copy("Clear files", "清除待发送文件")}</Button>
								</div>
								<ul className="min-h-0 flex-1 overflow-y-auto" data-scroll>
									{staged.map((file) => (
										<FileRow key={file.id} file={file} remove={() => action("remove", file.id)} />
									))}
								</ul>
							</div>
						)}
						<div className="flex min-h-0 min-w-0 flex-col gap-1">
							<h3 className="text-xs font-semibold">{copy("Nearby devices", "附近设备")}</h3>
							{devices.length ? (
								<div
									className="flex min-h-0 flex-1 flex-wrap content-start items-start gap-1 overflow-y-auto"
									data-scroll
								>
									{devices.map((device) => (
										<button
											type="button"
											key={device.id}
											disabled={busy || !device.receive || staged.length === 0}
											onClick={() => action("send", undefined, device.id)}
											title={`${device.name} · ${device.id.slice(0, 8)}`}
											className="flex w-20 flex-col items-center gap-0.5 rounded-xl py-1 text-xs hover:bg-white/8 disabled:opacity-55"
										>
											<span className="grid size-9 place-items-center rounded-full bg-[#65B9FF]/12 text-[#65B9FF]">
												<LaptopIcon size={18} />
											</span>
											<span className="w-full truncate">{device.name}</span>
											<span className="text-[10px] text-text-dim">
												{device.receive ? device.id.slice(0, 6) : copy("Receive off", "接收已关闭")}
											</span>
										</button>
									))}
								</div>
							) : (
								<p className="text-xs text-text-dim">
									{copy(
										"No devices can receive right now. Check discovery, Windows Firewall, and whether Wi-Fi isolates devices.",
										"暂无可接收的设备。请检查设备可见性、Windows 防火墙及 Wi-Fi 是否隔离设备。",
									)}
								</p>
							)}
						</div>
					</div>
					{settings.receiveFiles !== true && (
						<p className="text-xs text-text-dim">
							{copy(
								"Receiving is off. Enable it in Island Drop settings.",
								"接收已关闭，可在 Island Drop 设置中开启。",
							)}
						</p>
					)}
				</>
			)}
		</section>
	);
}

export function IslandDropConfigure({
	settings,
	onChange,
}: {
	settings: Record<string, unknown>;
	onChange: (key: string, value: unknown) => void;
}) {
	const locale = useLocale();
	const zh = locale.startsWith("zh");
	const copy = (en: string, cn: string) => (zh ? cn : en);
	const { snapshot, error, busy, run, action } = useDrop();
	const name = String(settings.deviceName || "");
	const [draft, setDraft] = useState(name);
	useEffect(() => setDraft(name), [name]);
	return (
		<div className="grid gap-3 text-sm">
			<p className="text-text-dim">
				{copy(
					"To receive your first file, allow receiving and choose local network visibility. Compare the connection code before accepting.",
					"首次接收时，请开启接收并选择对局域网可见。接收前请核对两台设备的连接码。",
				)}
			</p>
			{error && (
				<p role="alert" className="break-words text-red-400">
					{error}
				</p>
			)}
			<label className="flex flex-wrap items-center justify-between gap-2">
				{copy("Device Name", "设备名称")}
				<input
					className="min-w-0 rounded-lg bg-card px-3 py-1.5"
					maxLength={48}
					value={draft}
					placeholder="Windows PC"
					onChange={(event) => setDraft(event.target.value)}
					onBlur={() => {
						if (draft.trim() !== name) onChange("deviceName", draft.trim());
					}}
				/>
			</label>
			<label className="flex items-center justify-between gap-2">
				{copy("Device Visibility", "设备可见性")}
				<select
					className="min-w-0 rounded-lg bg-card px-2 py-1.5"
					value={String(settings.visibility || "hidden")}
					onChange={(event) => onChange("visibility", event.target.value)}
				>
					<option value="everyone">{copy("Everyone on Local Network", "局域网所有设备")}</option>
					<option value="trusted">{copy("Trusted Devices Only", "仅信任的设备")}</option>
					<option value="hidden">{copy("Hidden", "隐藏")}</option>
				</select>
			</label>
			{(
				[
					["receiveFiles", "Receive Files", "允许接收文件", false],
					["completionSound", "Completion Sound", "传输完成音效", false],
					["defaultDrag", "Use Island Drop for file drops", "默认使用 Island Drop 接收拖入的文件", true],
				] as const
			).map(([key, en, cn, fallback]) => (
				<label className="flex items-center justify-between gap-2" key={key}>
					{copy(en, cn)}
					<input
						type="checkbox"
						checked={Boolean(settings[key] ?? fallback)}
						onChange={(event) => onChange(key, event.target.checked)}
					/>
				</label>
			))}
			<div className="flex min-w-0 flex-wrap items-center gap-2">
				<span className="min-w-0 flex-1 break-all" title={snapshot?.downloadFolder}>
					{snapshot?.downloadFolder || copy("Downloads", "下载文件夹")}
				</span>
				<Button disabled={busy} onClick={() => void run("island_drop_download_folder")}>
					{copy("Choose download folder", "选择保存位置")}
				</Button>
			</div>
			<h3 className="font-semibold">{copy("Trusted Devices", "信任的设备")}</h3>
			{snapshot?.trusted.length ? (
				<ul>
					{snapshot.trusted.map((device) => (
						<li key={device.id} className="flex items-center justify-between gap-2 py-1">
							<span className="truncate">
								{device.name} · {device.id.slice(0, 8)}
							</span>
							<Button onClick={() => action("forget", undefined, device.id)}>{copy("Remove", "移除")}</Button>
						</li>
					))}
				</ul>
			) : (
				<p className="text-text-dim">
					{copy(
						"After verifying the code and completing a transfer, each device can choose to trust the other.",
						"核对连接码并完成一次传输后，两端都可以选择信任对方。",
					)}
				</p>
			)}
			<div className="flex items-center justify-between gap-2">
				<h3 className="font-semibold">{copy("Transfer History", "传输记录")}</h3>
				<Button disabled={!snapshot?.history.length} onClick={() => action("clearHistory")}>
					{copy("Clear history", "清除记录")}
				</Button>
			</div>
			<ul className="grid gap-1 text-xs text-text-dim">
				{snapshot?.history.map((entry) => (
					<li key={`${entry.time}:${entry.name}`} className="flex flex-wrap items-center gap-1.5">
						<span>{entry.direction === "send" ? "↑" : "↓"}</span>
						<span className="max-w-full truncate" title={entry.name}>
							{entry.name}
						</span>
						{entry.count > 1 && <span>+{entry.count - 1}</span>}
						<span>
							{entry.device} · {PHASES[entry.state]?.[zh ? 1 : 0]} · {new Date(entry.time).toLocaleString(locale)}
						</span>
					</li>
				))}
			</ul>
		</div>
	);
}
