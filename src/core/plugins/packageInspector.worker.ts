import { parsePluginPackage } from "./packageInspection";
import type { PluginPackage } from "./types";

interface RequestMessage {
	content: string;
	includePackage: boolean;
}

interface ResponseMessage {
	manifest?: PluginPackage["manifest"];
	pluginPackage?: PluginPackage;
	error?: string;
}

self.onmessage = (event: MessageEvent<RequestMessage>) => {
	try {
		const pkg = parsePluginPackage(event.data.content);
		const response: ResponseMessage = { manifest: pkg.manifest };
		if (event.data.includePackage) response.pluginPackage = pkg;
		self.postMessage(response);
	} catch (error) {
		self.postMessage({ error: error instanceof Error ? error.message : String(error) } satisfies ResponseMessage);
	}
};
