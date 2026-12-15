export const NAVOPATH_ENDPOINT = "https://connect.navopath.com/mcp";
export const LEGACY_NAVOPATH_ENDPOINT = "https://navopath-mcp.shawn89890916.workers.dev/mcp";

export function isReadOnlyNavoPathEndpoint(endpoint: string): boolean {
	try {
		const url = new URL(endpoint);
		return (
			url.protocol === "https:" &&
			!url.port &&
			(url.hostname === "connect.navopath.com" || url.hostname === "navopath-connect.shawn89890916.workers.dev")
		);
	} catch {
		return false;
	}
}

/** Keep stored endpoint-token pairs intact; never retry credentials at another host. */
export function resolveNavoPathConnection(plugin: Record<string, unknown> = {}, legacy: Record<string, unknown> = {}) {
	const usePlugin = Object.hasOwn(plugin, "token");
	const token = String((usePlugin ? plugin.token : legacy["calendar.navopath.token"]) || "").trim();
	const endpoint = String((usePlugin ? plugin.mcpEndpoint : legacy["calendar.navopath.endpoint"]) || "").trim();
	return {
		endpoint: endpoint || (token ? LEGACY_NAVOPATH_ENDPOINT : NAVOPATH_ENDPOINT),
		token,
		source: usePlugin ? "plugin" : "legacy",
	};
}
