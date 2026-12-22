import {
	ActivityIcon,
	CommandIcon,
	InfoIcon,
	LayoutGridIcon,
	PaletteIcon,
	SettingsIcon,
	StoreIcon,
} from "lucide-react";
import { motion } from "motion/react";
import { type ReactNode, useEffect, useLayoutEffect, useRef } from "react";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router";
import { useTauriEvent } from "../core/bridge";
import { useSyncLocale, useT } from "../core/i18n";
import { useSettings } from "../core/settings";
import { NavItem, NavSection } from "./components/NavItem";
import { PluginSettingsNav, usePluginSettingsEntries } from "./components/PluginSettingsNav";
import { SettingsToastProvider } from "./components/SettingsToast";
import { TitleBar } from "./components/TitleBar";
import {
	consumeSettingsNavigation,
	discardSettingsNavigation,
	resolveSettingsRoute,
	SETTINGS_HOME_EVENT,
	SETTINGS_NAVIGATION_KEY,
} from "./navigation";
import { AboutPage } from "./pages/AboutPage";
import { AppearancePage } from "./pages/AppearancePage";
import { DiagnosticsPage } from "./pages/DiagnosticsPage";
import { GeneralPage } from "./pages/GeneralPage";
import { MarketplacePage } from "./pages/MarketplacePage";
import { ModulePage } from "./pages/ModulePage";
import { ModuleSizesPage } from "./pages/ModuleSizesPage";
import { ModulesPage, PluginOrderPage } from "./pages/ModulesPage";
import { PluginPage } from "./pages/PluginPage";
import { ShortcutsPage } from "./pages/ShortcutsPage";

/**
 * Settings window: frameless, with a sidebar in two groups — the app itself
 * (general, appearance) and the island's modules (one page listing them all,
 * each opening its own settings) — plus about. Pages are routes in a
 * `MemoryRouter`, since the window has no URL.
 */
export function SettingsApp({ initialRoute = "/" }: { initialRoute?: string } = {}) {
	const values = useSettings();
	useSyncLocale();

	return (
		<MemoryRouter initialEntries={[initialRoute]}>
			<SettingsContent values={values} />
		</MemoryRouter>
	);
}

function SettingsContent({ values }: { values: Record<string, unknown> }) {
	const t = useT();
	const { pathname, search } = useLocation();
	const navigate = useNavigate();
	const content = useRef<HTMLElement>(null);
	const pluginSettingsEntries = usePluginSettingsEntries(values);
	const activePluginSettingsPath = pluginSettingsEntries.find((entry) => entry.to === pathname)?.to;

	useLayoutEffect(() => {
		if (content.current && content.current.dataset.route !== pathname) {
			content.current.scrollTop = 0;
			content.current.dataset.route = pathname;
		}
	}, [pathname]);

	// A second launch should reopen Settings at its home page, not a stale plugin route.
	useTauriEvent(SETTINGS_HOME_EVENT, () => {
		try {
			discardSettingsNavigation();
		} catch {
			// Still reset the active page if storage is unavailable.
		}
		navigate(resolveSettingsRoute(pathname, null, true));
	});

	// Listen for remote navigate events (e.g. from island widget clicking "配置")
	useEffect(() => {
		const checkNavigate = (event?: StorageEvent) => {
			if (event && event.key !== SETTINGS_NAVIGATION_KEY) return;
			try {
				const target = consumeSettingsNavigation();
				if (target) navigate(resolveSettingsRoute(pathname, target));
			} catch {}
		};
		checkNavigate();
		window.addEventListener("storage", checkNavigate);
		return () => window.removeEventListener("storage", checkNavigate);
	}, [navigate, pathname]);

	const isCommunityOrder = pathname === "/modules/order" && new URLSearchParams(search).get("from") === "community";
	const isMarketplaceActive =
		isCommunityOrder ||
		pathname === "/community-plugins" ||
		pathname === "/marketplace" ||
		pathname.startsWith("/marketplace/") ||
		(pathname.startsWith("/plugins/") && !activePluginSettingsPath);

	return (
		<SettingsToastProvider className="settings-shell flex h-full min-h-0 min-w-0 flex-col" data-settings>
			<TitleBar />
			<div className="flex min-h-0 flex-1">
				<nav
					aria-label={t("island.settings")}
					className="settings-sidebar flex min-h-0 w-53 flex-none flex-col gap-0.5 overflow-y-auto px-2.5 pt-2 pb-4"
				>
					<NavSection label={t("settings.section.app")} />
					<NavItem to="/" icon={<SettingsIcon size={15} />} label={t("settings.general")} />
					<NavItem to="/appearance" icon={<PaletteIcon size={15} />} label={t("appearance.title")} />
					<NavItem to="/shortcuts" icon={<CommandIcon size={14} />} label={t("shortcuts.title")} />
					<NavItem to="/diagnostics" icon={<ActivityIcon size={14} />} label={t("diagnostics.title")} />
					<NavSection label={t("settings.section.island")} />
					{/* Stays highlighted on each module's own page too. */}
					<NavItem
						to="/modules"
						active={
							!isCommunityOrder &&
							!activePluginSettingsPath &&
							(pathname === "/modules" || pathname.startsWith("/modules/"))
						}
						icon={<LayoutGridIcon size={14} />}
						label={t("pluginSettings.core")}
					/>
					<NavItem
						to="/community-plugins"
						active={isMarketplaceActive}
						icon={<StoreIcon size={14} />}
						label={t("pluginSettings.community")}
					/>
					<PluginSettingsNav entries={pluginSettingsEntries} activePath={activePluginSettingsPath} />
					<div className="flex-1" />
					<NavItem to="/about" icon={<InfoIcon size={15} />} label={t("settings.about.title")} />
				</nav>
				<main
					ref={content}
					className="settings-content min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto rounded-tl-xl shadow-[inset_1px_1px_0_var(--hairline)] [&::-webkit-scrollbar]:w-2.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:border-3 [&::-webkit-scrollbar-thumb]:border-solid [&::-webkit-scrollbar-thumb]:border-transparent [&::-webkit-scrollbar-thumb]:bg-white/12 [&::-webkit-scrollbar-thumb]:bg-clip-padding"
				>
					<Page>
						<Routes>
							<Route index element={<GeneralPage values={values} />} />
							<Route path="appearance/sizes" element={<ModuleSizesPage values={values} />} />
							<Route path="appearance" element={<AppearancePage values={values} />} />
							<Route path="modules" element={<ModulesPage values={values} />} />
							<Route path="modules/:id" element={<ModulePage values={values} />} />
							<Route path="plugins/:id" element={<PluginPage values={values} />} />
							<Route path="community-plugins" element={<MarketplacePage manage />} />
							<Route path="marketplace/:detailId?" element={<MarketplacePage />} />
							<Route path="modules/order" element={<PluginOrderPage values={values} />} />
							<Route path="shortcuts" element={<ShortcutsPage values={values} />} />
							<Route path="diagnostics" element={<DiagnosticsPage values={values} />} />
							<Route path="about" element={<AboutPage values={values} />} />
						</Routes>
					</Page>
				</main>
			</div>
		</SettingsToastProvider>
	);
}

/** Fades each page in when the route changes. */
function Page({ children }: { children: ReactNode }) {
	const { pathname, search } = useLocation();
	const modernMarket = pathname.startsWith("/marketplace") && new URLSearchParams(search).get("layout") !== "classic";
	return (
		<motion.div
			key={pathname}
			className={
				modernMarket
					? "mx-auto flex min-h-full w-full min-w-0 max-w-240 flex-col gap-3.5 px-5 pt-7 pb-10 sm:px-9 select-text"
					: "mx-auto flex min-h-full w-full min-w-0 max-w-170 flex-col gap-3.5 px-9 pt-7 pb-10 select-text"
			}
			initial={{ opacity: 0, y: 6 }}
			animate={{ opacity: 1, y: 0 }}
			transition={{ duration: 0.18, ease: "easeOut" }}
		>
			{children}
		</motion.div>
	);
}
