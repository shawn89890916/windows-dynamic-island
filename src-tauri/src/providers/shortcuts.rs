//! Configurable global shortcuts for built-in modules and installed plugins.
//!
//! Built-in actions use defaults unless overridden. Module shortcuts are
//! opt-in settings stored under `shortcut.module.<module-id>`.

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

const BUILTIN_ACTIONS: [Action; 6] = [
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
	VisibilityToggle,
	MacCompactToggle,
	AvoidanceHold,
	RevealIsland,
}

pub fn event_for(shortcut: &Shortcut) -> Option<ShortcutTarget> {
	let registered = REGISTERED.lock().unwrap();
	let id = &registered.iter().find(|entry| &entry.shortcut == shortcut)?.id;
	match id.as_str() {
		"ask" | "find" => Some(ShortcutTarget::Module(id.clone())),
		"visibilityToggle" => Some(ShortcutTarget::VisibilityToggle),
		"macCompactToggle" => Some(ShortcutTarget::MacCompactToggle),
		"avoidanceHold" => Some(ShortcutTarget::AvoidanceHold),
		"revealIsland" => Some(ShortcutTarget::RevealIsland),
		_ => id.strip_prefix("module:").map(|module_id| ShortcutTarget::Module(module_id.to_string())),
	}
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
}

struct DesiredShortcut {
	id: String,
	default: Option<String>,
	fallback: Option<String>,
	chosen: Option<String>,
	reserved_default: bool,
}

fn desired_shortcuts(settings: &Settings) -> Vec<DesiredShortcut> {
	let mut actions = BUILTIN_ACTIONS
		.iter()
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

	for (key, value) in settings.snapshot() {
		let Some(module_id) = key.strip_prefix(MODULE_PREFIX).filter(|id| !id.is_empty()) else {
			continue;
		};
		if module_id == INTELLIGENCE_ID {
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
				match keys.parse::<Shortcut>().ok().filter(|shortcut| global.register(*shortcut).is_ok()) {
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
