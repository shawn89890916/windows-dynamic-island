const MIRROR = "https://island.navopath.com/plugins";
const RELEASE = "https://github.com/shawn89890916/windows-dynamic-island/releases/download/plugins/";
export const MIRROR_CATALOG = `${MIRROR}/catalog.json`;

export function mirroredPluginUrl(id: string, version: string, sha256: string, upstream: string): string | undefined {
	if (id.length > 120 || !/^[a-z][a-z0-9_-]*(\.[a-z0-9_-]+)+$/.test(id) || !/^[a-f\d]{64}$/i.test(sha256)) return;
	if (!/^[\d][\da-z.+-]{0,47}$/i.test(version)) return;
	const filename = `${id}.island-plugin.json`;
	if (upstream !== RELEASE + filename && upstream !== `${RELEASE}${id}-${version}.island-plugin.json`) return;
	return `${MIRROR}/packages/${sha256.toLowerCase()}/${filename}`;
}
