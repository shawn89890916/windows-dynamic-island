#[cfg(feature = "coopanion")]
mod coopanion;
mod autostart;
mod avoidance;
mod blur;
mod capture_privacy;
mod display;
mod diagnostics;
mod file_picker;
pub mod download_cleanup;
mod file_drop;
mod hub;
mod i18n;
mod island_intelligence;
mod island_drop;
mod navopath;
mod uniscout;
mod sports;
mod pip;
mod portable;
mod plugins;
mod providers;
mod screen;
mod settings;
mod setup_detect;
mod sound;
mod status_ring;
mod store;
mod tray;
mod update_notice;
mod updater;
mod vpn;
mod window;

use std::sync::Arc;

use tauri::{AppHandle, Emitter, Manager, WindowEvent};
use tauri_plugin_global_shortcut::ShortcutState;

use hub::Hub;
use providers::Providers;

pub use providers::claude::statusline::BRIDGE_FLAG as STATUSLINE_BRIDGE_FLAG;
pub use providers::claude::statusline::run_bridge as run_statusline_bridge;

#[tauri::command]
async fn coopanion_control(
    app: tauri::AppHandle,
    action: String,
    data: serde_json::Value,
) -> Result<serde_json::Value, String> {
    #[cfg(feature = "coopanion")]
    { coopanion::coopanion_control(app, action, data).await }
    #[cfg(not(feature = "coopanion"))]
    { let _ = (app, action, data); Err("This build does not include the optional Coopanion companion".into()) }
}
#[tauri::command]
async fn coopanion_provision(app: tauri::AppHandle, window: tauri::WebviewWindow, action: String) -> Result<String, String> {
    #[cfg(feature = "coopanion")]
    { coopanion::provision::request(app, window, action).await }
    #[cfg(not(feature = "coopanion"))]
    { let _ = (app, window, action); Err("unavailable".into()) }
}
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(feature = "coopanion")]
    let builder = builder.plugin(coopanion::plugin());
    builder
        // Must be registered first. Relaunching opens settings at its home page.
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            let _ = settings::open_home(app);
        }))
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    // See `providers/shortcuts.rs`.
                    if let Some(target) = providers::shortcuts::event_for(shortcut) {
                        match target {
                            providers::shortcuts::ShortcutTarget::AvoidanceHold => {
                                avoidance::hold(app, event.state() == ShortcutState::Pressed);
                            }
                            _ if event.state() != ShortcutState::Pressed => {}
                            providers::shortcuts::ShortcutTarget::Module(id) => open_module(app, &id),
                            providers::shortcuts::ShortcutTarget::PanelToggle => { let _ = app.emit("island://toggle-panel", ()); }
                            providers::shortcuts::ShortcutTarget::VisibilityToggle => tray::toggle_hidden(app),
                            providers::shortcuts::ShortcutTarget::MacCompactToggle => {
                                let _ = app.emit("island://toggle-mac-compact-visibility", ());
                            }
                            providers::shortcuts::ShortcutTarget::RevealIsland => avoidance::reveal(app),
                            providers::shortcuts::ShortcutTarget::TaskCycle(direction) => {
                                let _ = app.emit("island://cycle-task", direction);
                            }
                            providers::shortcuts::ShortcutTarget::Plugin(plugin_id, action) => {
                                let _ = app.emit("plugin-shortcut", serde_json::json!({ "pluginId": plugin_id, "action": action }));
                            }
                        }
                    }
                })
                .build(),
        )
        .manage(status_ring::TaskbarRing::default())
        .manage(island_intelligence::Requests::default())
        .manage(island_drop::DropHost::default())
        .manage(island_intelligence::EffectWindows::default())
        .manage(window::HitState::default())
        .manage(window::DragState::default())
        .manage(avoidance::AvoidanceState::default())
        .manage(i18n::Locale::default())
        .setup(|app| {
            let handle = app.handle().clone();
            download_cleanup::remove_legacy_tracker();
            app.manage(settings::Settings::load(&handle));
            app.manage(diagnostics::Diagnostics::new(&handle));
            diagnostics::record(&handle, "info", "application", "Application started.");
            diagnostics::start_sampler(handle.clone());
            blur::setup(&handle)?;

            let hub = Arc::new(Hub::new(handle.clone()));
            let providers = providers::registry();
            for provider in &providers {
                provider.clone().start(hub.clone());
            }
            app.manage(hub);
            app.manage(Providers(providers));

            if let Some(win) = app.get_webview_window(window::ISLAND_LABEL) {
                window::make_overlay(&win);
                let diagnostic_handle = handle.clone();
                win.on_window_event(move |event| match event {
                    WindowEvent::Moved(position) => diagnostics::record_throttled(
                        &diagnostic_handle,
                        "island-moved",
                        std::time::Duration::from_secs(3),
                        "info",
                        "window",
                        &format!("Island native position changed to {}, {}.", position.x, position.y),
                    ),
                    WindowEvent::Resized(size) => diagnostics::record_throttled(
                        &diagnostic_handle,
                        "island-resized",
                        std::time::Duration::from_secs(3),
                        "info",
                        "window",
                        &format!("Island native size changed to {} × {} physical pixels.", size.width, size.height),
                    ),
                    WindowEvent::ScaleFactorChanged { scale_factor, .. } => diagnostics::record_throttled(
                        &diagnostic_handle,
                        "island-dpi",
                        std::time::Duration::from_secs(3),
                        "info",
                        "display",
                        &format!("Island DPI scale changed to {:.2}.", scale_factor),
                    ),
                    WindowEvent::Focused(focused) => diagnostics::record_throttled(
                        &diagnostic_handle,
                        if *focused { "island-focused" } else { "island-blurred" },
                        std::time::Duration::from_millis(300),
                        "info",
                        "window-focus",
                        if *focused { "Island window received focus." } else { "Island window lost focus." },
                    ),
                    WindowEvent::Destroyed => diagnostics::record(&diagnostic_handle, "info", "window", "Island window destroyed."),
                    _ => {}
                });
                display::place(&win)?;
                win.set_ignore_cursor_events(true)?;
                win.show()?;
                file_drop::hook(&handle, &win);
            }
            window::spawn_hit_test(handle.clone());
            display::spawn_placement(handle.clone());
            status_ring::spawn(handle.clone());

            tray::setup(&handle)?;
            tray::enable_autostart_on_first_run(&handle);
            plugins::host_upgrade::start(handle.clone());
            updater::spawn(handle.clone());
            island_drop::sync(&handle);
            #[cfg(feature = "coopanion")]
            settings::open_pet_setup_if_requested(&handle);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            coopanion_control,
            coopanion_provision,
            providers::get_snapshot,
            plugins::weather_position,
            status_ring::status_ring_read,
            status_ring::status_ring_read_all,
            status_ring::status_ring_set_taskbar,
            status_ring::status_ring_set_taskbar_all,
            status_ring::status_ring_taskbar,
            status_ring::status_ring_open_island,
            providers::provider_action,
            window::set_hit_rects,
            avoidance::set_avoidance_context,
            window::set_dragging,
            window::is_fullscreen_active,
            window::focus_island,
            window::restore_focus,
            display::list_monitors,
            display::island_taskbar_center,
            diagnostics::diagnostics_snapshot,
            diagnostics::diagnostics_logs,
            diagnostics::diagnostics_clear_logs,
            diagnostics::diagnostics_set_page_open,
            diagnostics::diagnostics_island_state,
            diagnostics::diagnostics_frontend_error,
            diagnostics::diagnostics_upload_event,
            settings::plugin_reject_host_update,
            settings::get_settings,
            settings::set_setting,
            settings::open_settings,
            settings::restart_with_plugin_mode,
            settings::get_autostart,
            settings::set_autostart,
            settings::open_repo,
            settings::open_external,
            settings::open_in_folder,
            settings::everything_query,
            blur::set_blur_rect,
            navopath::navopath_mcp_request,
            uniscout::uniscout_courses,
            sports::sports_data,
            vpn::vpn_request,
            setup_detect::detect_vpn_controller,
            setup_detect::detect_obsidian_vaults,
            setup_detect::detect_everything_port,
            capture_privacy::capture_privacy,
            plugins::plugin_catalog,
            plugins::plugin_download,
            plugins::plugin_import,
            file_picker::pick_file,
            island_drop::island_drop_state,
            island_drop::island_drop_pick,
            island_drop::island_drop_download_folder,
            island_drop::island_drop_action,
            plugins::plugin_load,
            plugins::plugin_remove,
            plugins::plugin_rollback,
            plugins::plugin_save_settings,
            plugins::plugin_resolve_settings,
            plugins::plugin_steam_friends,
            island_intelligence::island_intelligence_chat,
            island_intelligence::island_intelligence_cancel,
            island_intelligence::island_intelligence_models,
            island_intelligence::island_intelligence_test_connection,
            island_intelligence::island_intelligence_transcribe,
            island_intelligence::island_intelligence_speak,
            island_intelligence::island_intelligence_set_audio_capture,
            island_intelligence::island_intelligence_show_effect,
            island_intelligence::island_intelligence_stop_effect,
            update_notice::take_update_notice,
            updater::check_update,
            updater::ready_update,
            updater::install_update,
            i18n::set_locale,
            pip::open_pip,
            pip::close_pip,
            pip::is_pip_open,
            pip::pip_snap,
            pip::pip_resize,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

fn open_module(app: &AppHandle, id: &str) {
	if tray::is_hidden(app) || !providers::shortcuts::can_open_module(&app.state::<settings::Settings>(), id) {
		return;
	}
	if let Some(win) = app.get_webview_window(window::ISLAND_LABEL) {
		window::allow_activation();
		let _ = win.set_focus();
	}
	let _ = app.emit("island://toggle-module", id);
}

