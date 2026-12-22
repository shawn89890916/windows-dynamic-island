//! Configurable global shortcuts for built-in modules and installed plugins.
//!
//! Built-in actions use defaults unless overridden. Module and enabled-plugin
//! shortcuts are reconciled from the persistent settings snapshot.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex};

use serde::Serialize;
use serde_json::{Map, Value};
use tauri::{Listener, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};

use super::Provider;
use crate::hub::Hub;
use crate::settings::{self, Settings};

pub const ID: &str = "shortcuts";

const MODULE_PREFIX: &str = "shortcut.module.";
const PLUGIN_PREFIX: &str = "shortcut.plugin.";
const INTELLIGENCE_ID: &str = "com.island.island-intelligence";
const INTELLIGENCE_ACTION: &str = "module:com.island.island-intelligence";
const INTELLIGENCE_DEFAULT: &str = "Alt+I";

fn intelligence_available(installed: Option<Value>, restricted: bool) -> bool {
	!restricted && installed.as_ref().and_then(Value::as_array).is_some_and(|items| {
		items.iter().any(|item| {
			item["manifest"]["id"] == INTELLIGENCE_ID
				&& item["enabled"] == true
				&& item["customSettings"]["enabled"] != false
		})
	})
}

pub fn can_open_module(settings: &Settings, id: &str) -> bool {
	id != INTELLIGENCE_ID
		|| intelligence_available(settings.get("plugins.installed"), settings.community_plugins_restricted())
}

struct Action {
	id: &'static str,
	default: &'static str,
	fallback: Option<&'static str>,
}

const BUILTIN_ACTIONS: [Action; 9] = [
	Action { id: "panelToggle", default: "", fallback: None },
	Action {
		id: "ask",
		default: "Ctrl+Alt+Space",
		fallback: Some("Ctrl+Shift+Space"),
	},
	Action {
		id: "find",
		default: "Ctrl+Alt+F",
		fallback: None,
	},
	Action {
		id: "visibilityToggle",
		default: "Ctrl+Alt+H",
		fallback: None,
	},
	Action {
		id: "macCompactToggle",
		default: "Ctrl+Alt+M",
		fallback: None,
	},
	Action {
		id: "avoidanceHold",
		default: "Ctrl+Alt+Shift+J",
		fallback: None,
	},
	Action {
		id: "revealIsland",
		default: "Ctrl+Alt+Shift+K",
		fallback: None,
	},
	Action {
		id: "previousTask",
		default: "Ctrl+Alt+Left",
		fallback: None,
	},
	Action {
		id: "nextTask",
		default: "Ctrl+Alt+Right",
		fallback: None,
	},
];

#[derive(Clone)]
struct RegisteredShortcut {
	id: String,
	keys: String,
	shortcut: Shortcut,
}

static REGISTERED: Mutex<Vec<RegisteredShortcut>> = Mutex::new(Vec::new());

pub enum ShortcutTarget {
	Module(String),
	Plugin(String, String),
	PanelToggle,
	VisibilityToggle,
	MacCompactToggle,
	AvoidanceHold,
	RevealIsland,
	TaskCycle(i8),
}

fn target_for_id(id: &str) -> Option<ShortcutTarget> {
	match id {
		"ask" | "find" => Some(ShortcutTarget::Module(id.to_string())),
		"panelToggle" => Some(ShortcutTarget::PanelToggle),
		"visibilityToggle" => Some(ShortcutTarget::VisibilityToggle),
		"macCompactToggle" => Some(ShortcutTarget::MacCompactToggle),
		"avoidanceHold" => Some(ShortcutTarget::AvoidanceHold),
		"revealIsland" => Some(ShortcutTarget::RevealIsland),
		"previousTask" => Some(ShortcutTarget::TaskCycle(-1)),
		"nextTask" => Some(ShortcutTarget::TaskCycle(1)),
		_ => {
			if let Some(plugin_action) = id.strip_prefix("plugin:") {
				let (plugin_id, action) = plugin_action.rsplit_once(':')?;
				Some(ShortcutTarget::Plugin(plugin_id.to_string(), action.to_string()))
			} else {
				id.strip_prefix("module:").map(|module_id| ShortcutTarget::Module(module_id.to_string()))
			}
		}
	}
}

pub fn event_for(shortcut: &Shortcut) -> Option<ShortcutTarget> {
	let registered = REGISTERED.lock().unwrap();
	let id = &registered.iter().find(|entry| &entry.shortcut == shortcut)?.id;
	target_for_id(id)
}

#[derive(Default)]
pub struct ShortcutsProvider {
	tx: Mutex<Option<Sender<()>>>,
	paused: AtomicBool,
}

impl ShortcutsProvider {
	fn wake(&self) {
		if let Some(tx) = self.tx.lock().unwrap().as_ref() {
			let _ = tx.send(());
		}
	}
}

impl Provider for ShortcutsProvider {
	fn id(&self) -> &'static str {
		ID
	}

	fn start(self: Arc<Self>, hub: Arc<Hub>) {
		let (tx, rx) = mpsc::channel();
		let on_settings = tx.clone();
		hub.app().listen(settings::CHANGED_EVENT, move |_| {
			let _ = on_settings.send(());
		});
		let _ = tx.send(());
		*self.tx.lock().unwrap() = Some(tx);

		let this = self.clone();
		std::thread::spawn(move || {
			while rx.recv().is_ok() {
				sync(&hub, this.paused.load(Ordering::SeqCst));
			}
		});
	}

	fn action(&self, action: &str, _payload: Value) -> Result<Value, String> {
		match action {
			"pause" => self.paused.store(true, Ordering::SeqCst),
			"resume" => self.paused.store(false, Ordering::SeqCst),
			_ => return Err(format!("shortcuts: unknown action '{action}'")),
		}
		self.wake();
		Ok(Value::Null)
	}
}

#[derive(Debug, Clone, PartialEq, Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct Status {
	keys: Option<String>,
	taken: Option<String>,
	invalid: bool,
}

struct DesiredShortcut {
	id: String,
	default: Option<String>,
	fallback: Option<String>,
	chosen: Option<String>,
	reserved_default: bool,
}

fn plugin_shortcuts(installed: &Value, settings: &Map<String, Value>) -> Vec<DesiredShortcut> {
	let Some(plugins) = installed.as_array() else { return Vec::new() };
	let mut actions = Vec::new();
	for plugin in plugins {
		if plugin.get("enabled").and_then(Value::as_bool) != Some(true) { continue; }
		let Some(plugin_id) = plugin.pointer("/manifest/id").and_then(Value::as_str).filter(|id| id.len() <= 128 && !id.is_empty()) else { continue; };
		let Some(shortcuts) = plugin.pointer("/manifest/shortcuts").and_then(Value::as_array) else { continue; };
		for shortcut in shortcuts.iter().take(32) {
			let Some(action) = shortcut.get("id").and_then(Value::as_str).filter(|id| !id.is_empty() && id.len() <= 40 && id.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')) else { continue; };
			if let Some(setting) = shortcut.get("activeWhen").and_then(Value::as_str)
				&& (setting.is_empty()
					|| plugin.get("customSettings").and_then(|settings| settings.get(setting)).and_then(Value::as_bool) != Some(true))
			{
				continue;
			}
			let default = shortcut.get("default").and_then(Value::as_str).filter(|keys| keys.len() <= 64).map(str::to_string);
			let id = format!("plugin:{plugin_id}:{action}");
			let chosen = settings.get(&format!("{PLUGIN_PREFIX}{plugin_id}.{action}")).and_then(Value::as_str).map(str::to_string);
			actions.push(DesiredShortcut { id, default, fallback: None, chosen, reserved_default: false });
		}
	}
	actions
}

fn module_available(id: &str, installed: &Value, restricted: bool) -> bool {
	match id {
		"music" | "ai-agents" | "clipboard" | "notifications" | "activities" | "shelf" | "github" | "hydration" | "monitor" | "clock" => true,
		_ => !restricted && installed.as_array().is_some_and(|plugins| plugins.iter().any(|plugin| plugin["manifest"]["id"] == id && plugin["enabled"] == true)),
	}
}

fn desired_shortcuts(settings: &Settings) -> Vec<DesiredShortcut> {
	let snapshot = settings.snapshot();
	let installed = snapshot.get("plugins.installed").unwrap_or(&Value::Null);
	let restricted = settings.community_plugins_restricted();
	let enabled = |id: &str| snapshot.get(&format!("module.{id}.enabled")).and_then(Value::as_bool).unwrap_or(id != "hydration");
	let mut actions = BUILTIN_ACTIONS
		.iter()
		.filter(|action| match action.id {
			"ask" | "find" => enabled(action.id),
			"macCompactToggle" => !restricted && installed.as_array().is_some_and(|plugins| plugins.iter().any(|plugin| plugin["enabled"] == true && plugin["packageSha256"].as_str().is_some_and(|hash| !hash.is_empty()) && plugin["manifest"]["appearance"] == "mac-compact")),
			_ => true,
		})
		.map(|action| DesiredShortcut {
			reserved_default: false,
			id: action.id.to_string(),
			default: Some(action.default.to_string()),
			fallback: action.fallback.map(str::to_string),
			chosen: settings
				.get(&format!("shortcut.{}", action.id))
				.and_then(|value| value.as_str().map(str::to_string)),
		})
		.collect::<Vec<_>>();

	for (key, value) in &snapshot {
		let Some(module_id) = key.strip_prefix(MODULE_PREFIX).filter(|id| !id.is_empty()) else {
			continue;
		};
		if module_id == INTELLIGENCE_ID || !enabled(module_id) || !module_available(module_id, installed, restricted) {
			continue;
		}
		actions.push(DesiredShortcut {
			reserved_default: false,
			id: format!("module:{module_id}"),
			default: None,
			fallback: None,
			chosen: value.as_str().map(str::to_string),
		});
	}
	if !restricted {
		actions.extend(plugin_shortcuts(installed, &snapshot));
	}
	// Register the new default after existing settings. Never take an
	// explicitly assigned Alt+I from another action.
	let available = can_open_module(settings, INTELLIGENCE_ID);
	let default = INTELLIGENCE_DEFAULT.parse::<Shortcut>().ok();
	let reserved = default.is_some_and(|default| actions.iter().any(|action| {
		action.chosen.as_deref().and_then(|keys| keys.parse::<Shortcut>().ok()) == Some(default)
	}));
	actions.push(DesiredShortcut {
		id: INTELLIGENCE_ACTION.into(),
		reserved_default: available && reserved,
		default: (available && !reserved).then(|| INTELLIGENCE_DEFAULT.into()),
		fallback: None,
		chosen: if available {
			settings.get(&format!("{MODULE_PREFIX}{INTELLIGENCE_ID}"))
				.and_then(|value| value.as_str().map(str::to_string))
		} else {
			None
		},
	});
	actions
}

fn sync(hub: &Hub, paused: bool) {
	let app = hub.app();
	let settings = app.state::<Settings>();
	let global = app.global_shortcut();
	let avoidance_enabled = settings.get("island.avoidance.enabled").and_then(|v| v.as_bool()).unwrap_or(false);
	let mut previous = REGISTERED.lock().unwrap().clone();
	let actions = desired_shortcuts(&settings);
	// Release the old default before registering a change that may use it.
	if let Some(action) = actions.last() {
		let selected = action.chosen.as_ref().or(action.default.as_ref());
		previous.retain(|entry| {
			if entry.id != INTELLIGENCE_ACTION || selected == Some(&entry.keys) {
				return true;
			}
			let _ = global.unregister(entry.shortcut);
			false
		});
	}
	let mut registered = Vec::new();
	let mut state = Map::new();
	let desired_ids = actions.iter().map(|action| action.id.as_str()).collect::<std::collections::HashSet<_>>();
	for entry in previous.iter().filter(|entry| !desired_ids.contains(entry.id.as_str())) {
		let _ = global.unregister(entry.shortcut);
	}

	for action in actions {
		let uses_default = action.chosen.is_none();
		let mut candidates = match action.chosen {
			Some(keys) => vec![keys],
			None => action
				.default
				.into_iter()
				.chain(action.fallback)
				.collect::<Vec<_>>(),
		};
		candidates.retain(|keys| !keys.trim().is_empty());
		if paused || (!avoidance_enabled && matches!(action.id.as_str(), "avoidanceHold" | "revealIsland")) {
			candidates.clear();
		}

		let mut status = Status::default();
		if uses_default && action.reserved_default {
			status.taken = Some(INTELLIGENCE_DEFAULT.into());
		}
		let existing = previous.iter().find(|entry| entry.id == action.id);
		if let Some(entry) = existing.filter(|entry| candidates.contains(&entry.keys)) {
			status.keys = Some(entry.keys.clone());
			registered.push(entry.clone());
		} else {
			if action.id == "avoidanceHold" {
				crate::avoidance::hold(app, false);
			}
			if let Some(entry) = existing {
				let _ = global.unregister(entry.shortcut);
			}
			for keys in &candidates {
				let parsed = keys.parse::<Shortcut>().ok();
				status.invalid = parsed.is_none();
				match parsed.filter(|shortcut| global.register(*shortcut).is_ok()) {
					Some(shortcut) => {
						status.keys = Some(keys.clone());
						registered.push(RegisteredShortcut {
							id: action.id.clone(),
							keys: keys.clone(),
							shortcut,
						});
						break;
					}
					None => {
						log::warn!("{} shortcut unavailable: {keys}", action.id);
						status.taken.get_or_insert_with(|| keys.clone());
					}
				}
			}
		}
		if status.keys.is_some() && uses_default {
			status.taken = None;
		}
		state.insert(action.id, serde_json::to_value(status).unwrap_or_default());
	}
	*REGISTERED.lock().unwrap() = registered;
	if !paused {
		hub.publish(ID, Value::Object(state));
	}
}

#[cfg(test)]
mod tests {
	use super::{ShortcutTarget, module_available, plugin_shortcuts, target_for_id};
	use serde_json::{Map, Value, json};

	#[test]
	fn registers_only_shortcuts_declared_by_enabled_plugins() {
		let installed = json!([
			{"enabled": true, "manifest": {"id": "com.example.prompter", "shortcuts": [{"id": "next-sentence", "default": "Ctrl+Alt+Right"}]}},
			{"enabled": false, "manifest": {"id": "com.example.disabled", "shortcuts": [{"id": "start", "default": "Ctrl+Alt+S"}]}}
		]);
		let actions = plugin_shortcuts(&installed, &Map::new());
		assert_eq!(actions.len(), 1);
		assert_eq!(actions[0].id, "plugin:com.example.prompter:next-sentence");
		assert_eq!(actions[0].default.as_deref(), Some("Ctrl+Alt+Right"));
	}

	#[test]
	fn registers_activity_scoped_shortcuts_only_while_plugin_task_is_active() {
		let installed = json!([
			{"enabled": true, "customSettings": {"sessionActive": false}, "manifest": {"id": "com.example.prompter", "shortcuts": [{"id": "next", "default": "Ctrl+Alt+Right", "activeWhen": "sessionActive"}]}},
			{"enabled": true, "customSettings": {"sessionActive": true}, "manifest": {"id": "com.example.active", "shortcuts": [{"id": "next", "default": "Ctrl+Alt+Left", "activeWhen": "sessionActive"}]}}
		]);
		let actions = plugin_shortcuts(&installed, &Map::new());
		assert_eq!(actions.len(), 1);
		assert_eq!(actions[0].id, "plugin:com.example.active:next");
	}

	#[test]
	fn uses_user_override_and_rejects_invalid_action_names() {
		let installed = json!([{"enabled": true, "manifest": {"id": "com.example.prompter", "shortcuts": [
			{"id": "next", "default": "Ctrl+Alt+Right"}, {"id": "bad action", "default": "Ctrl+Alt+B"}
		]}}]);
		let mut settings = Map::new();
		settings.insert("shortcut.plugin.com.example.prompter.next".into(), Value::String("Ctrl+Shift+Right".into()));
		let actions = plugin_shortcuts(&installed, &settings);
		assert_eq!(actions.len(), 1);
		assert_eq!(actions[0].chosen.as_deref(), Some("Ctrl+Shift+Right"));
	}

	#[test]
	fn plugin_shortcut_targets_retain_both_plugin_and_action() {
		assert!(matches!(target_for_id("panelToggle"), Some(ShortcutTarget::PanelToggle)));
		assert!(matches!(target_for_id("plugin:com.example.prompter:next"), Some(ShortcutTarget::Plugin(plugin, action)) if plugin == "com.example.prompter" && action == "next"));
	}

	#[test]
	fn module_shortcuts_require_a_available_enabled_module() {
		let installed = json!([
			{"enabled": true, "manifest": {"id": "com.example.enabled"}},
			{"enabled": false, "manifest": {"id": "com.example.disabled"}}
		]);
		assert!(module_available("music", &Value::Null, true));
		assert!(module_available("com.example.enabled", &installed, false));
		assert!(!module_available("com.example.enabled", &installed, true));
		assert!(!module_available("com.example.disabled", &installed, false));
		assert!(!module_available("com.example.removed", &installed, false));
	}

	#[test]
	fn task_cycle_shortcuts_map_to_the_expected_direction() {
		assert!(matches!(target_for_id("nextTask"), Some(ShortcutTarget::TaskCycle(1))));
		assert!(matches!(target_for_id("previousTask"), Some(ShortcutTarget::TaskCycle(-1))));
		assert!("Ctrl+Alt+Right".parse::<tauri_plugin_global_shortcut::Shortcut>().is_ok());
		assert!("Ctrl+Alt+Left".parse::<tauri_plugin_global_shortcut::Shortcut>().is_ok());
	}
}
