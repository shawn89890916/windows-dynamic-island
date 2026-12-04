import { CheckIcon, CircleAlertIcon, XIcon } from "lucide-react";
import { type ComponentProps, createContext, useCallback, useContext, useEffect, useState } from "react";
import { IconButton, TextButton } from "../../components/ui/button";
import { useT } from "../../core/i18n";

type Toast = {
	message: string;
	error?: boolean;
	action?: { label: string; run: () => void };
};

const ToastContext = createContext<(toast: Toast) => void>(() => {});

export function useSettingsToast() {
	return useContext(ToastContext);
}

export function SettingsToastProvider({ children, ...root }: ComponentProps<"div">) {
	const t = useT();
	const [toast, show] = useState<Toast>();
	const notify = useCallback((next: Toast) => show(next), []);

	useEffect(() => {
		if (!toast || toast.action) return;
		const dismiss = window.setTimeout(() => show(undefined), toast.error ? 6500 : 4000);
		return () => window.clearTimeout(dismiss);
	}, [toast]);

	return (
		<ToastContext.Provider value={notify}>
			<div {...root}>
				{children}
				{toast && (
					<div className="fixed right-4 bottom-4 z-[60] flex max-w-[calc(100%_-_2rem)] items-center gap-2.5 rounded-xl border border-hairline bg-[var(--settings-main)] px-3 py-2 text-[13px] text-text shadow-xl">
						{toast.error ? (
							<CircleAlertIcon size={16} className="shrink-0 text-danger" />
						) : (
							<CheckIcon size={16} className="shrink-0 text-accent" />
						)}
						<span role={toast.error ? "alert" : "status"} className="max-w-85 wrap-anywhere">
							{toast.message}
						</span>
						{toast.action && (
							<TextButton
								onClick={() => {
									show(undefined);
									toast.action?.run();
								}}
							>
								{toast.action.label}
							</TextButton>
						)}
						<IconButton size="sm" aria-label={t("pluginSettings.dismiss")} onClick={() => show(undefined)}>
							<XIcon size={13} />
						</IconButton>
					</div>
				)}
			</div>
		</ToastContext.Provider>
	);
}
