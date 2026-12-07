import type { PluginPackage } from "./types";

export function parsePluginPackage(content: string): PluginPackage {
	if (content.length > 8 * 1024 * 1024) throw Error("插件包超过大小限制");
	const pkg = JSON.parse(content) as PluginPackage;
	if (
		pkg.formatVersion !== 1 ||
		(pkg.manifest?.sdkVersion !== 1 && pkg.manifest?.sdkVersion !== 2) ||
		!pkg.manifest?.id ||
		!pkg.manifest?.version ||
		!pkg.code ||
		pkg.code.length > 4 * 1024 * 1024 ||
		(pkg.css?.length ?? 0) > 2 * 1024 * 1024
	)
		throw Error("需要包含可执行代码的 .island-plugin.json 插件包，仅有清单不能安装");
	return pkg;
}
