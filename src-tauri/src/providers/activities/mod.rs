//! Live activities: short-lived alerts and ongoing activities, pushed by any
//! local app through the HTTP API (`api.rs`) or by the system watchers
//! (volume, battery, Bluetooth headphones) and other providers (Windows
//! notifications, Ask Claude).
//!
//! An activity with an expiry is an *alert*: it takes over the island until it
//! runs out (the volume level, "headphones connected"…). One without an expiry
//! stays until it is removed (a download, a build…).

mod api;
pub(crate) mod battery;
mod ble_battery;
mod bluetooth;
mod brightness;
mod system_status;
mod volume;

use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::AppHandle;

use super::{now_ms, Provider};
use crate::hub::Hub;

pub const ID: &str = "activities";

pub const GREEN: &str = "#30D158";
pub const ORANGE: &str = "#FF9F0A";
pub const RED: &str = "#FF453A";
pub const BLUE: &str = "#0A84FF";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Style {
    /// Icon + title (+ subtitle and progress when expanded).
    #[default]
    Standard,
    /// Icon + level bar in the compact island (volume…).
    Level,
}

#[derive(Debug, Clone, PartialEq, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Activity {
    pub id: String,
    pub title: String,
    pub subtitle: Option<String>,
    /// Small label above the title, e.g. the app that sent a notification.
    pub caption: Option<String>,
    /// Icon name (see `src/modules/activities/glyphs.ts`) or a single character.
    pub icon: Option<String>,
    /// Picture shown instead of the icon (app logo), as a data URL.
    pub image: Option<String>,
    /// Accent color, `#RRGGBB`.
    pub color: Option<String>,
    /// 0..1
    pub progress: Option<f64>,
    /// Unix ms. `None` keeps the activity until it is removed.
    pub expires_at: Option<u64>,
    /// Higher wins. The system volume uses 100; API activities are clamped to 0..99.
    pub priority: i32,
    /// Opened when the activity is clicked (http(s) link, or an app for notifications).
    pub action: Option<String>,
    pub style: Style,
    /// Briefly expands the island when it first arrives.
    pub expand: bool,
    /// "api", "volume", "battery", "bluetooth", "notification", "ask"…
    pub source: String,
    /// Short pill badge next to the title (e.g. "橙色", "LIVE").
    pub badge: Option<String>,
    /// Prominent right-side readout (e.g. "19°", "85%").
    pub metric: Option<String>,
    /// Subtle trailing tag (e.g. ":5199", "上海 · 实时天气").
    pub tag: Option<String>,
    pub updated_at: u64,
}

impl Activity {
    pub fn alert(id: impl Into<String>, source: &str, duration: Duration) -> Self {
        Self {
            id: id.into(),
            source: source.to_string(),
            expires_at: Some(now_ms() + duration.as_millis() as u64),
            priority: 50,
            ..Default::default()
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct ActivitiesState {
    /// Highest priority first.
    items: Vec<Activity>,
    /// Port of the local API, when it is listening.
    api_port: Option<u16>,
    /// False on desktops: the battery alerts setting is hidden.
    has_battery: bool,
}

struct Inner {
    hub: Arc<Hub>,
    items: Mutex<HashMap<String, Activity>>,
    api_port: Mutex<Option<u16>>,
}

/// Handle to the shared activity list, usable from any provider.
#[derive(Clone)]
pub struct Activities(Arc<Inner>);

static HANDLE: OnceLock<Activities> = OnceLock::new();

/// The running activity list (`None` before the provider started).
pub fn handle() -> Option<Activities> {
    HANDLE.get().cloned()
}

impl Activities {
    pub fn app(&self) -> &AppHandle {
        self.0.hub.app()
    }

    pub fn hub(&self) -> &Arc<Hub> {
        &self.0.hub
    }

    /// Adds or replaces an activity (same id = update).
    pub fn upsert(&self, mut activity: Activity) {
        activity.updated_at = now_ms();
        self.0.items.lock().unwrap().insert(activity.id.clone(), activity);
        self.publish();
    }

    pub fn remove(&self, id: &str) -> bool {
        let removed = self.0.items.lock().unwrap().remove(id).is_some();
        if removed {
            self.publish();
        }
        removed
    }

    /// Activities except the ones from `hidden_source` (private notifications).
    pub fn snapshot_without(&self, hidden_source: &str) -> Vec<Activity> {
        sorted(&self.0.items.lock().unwrap())
            .into_iter()
            .filter(|a| a.source != hidden_source)
            .collect()
    }

    fn get(&self, id: &str) -> Option<Activity> {
        self.0.items.lock().unwrap().get(id).cloned()
    }

    fn set_api_port(&self, port: Option<u16>) {
        *self.0.api_port.lock().unwrap() = port;
        self.publish();
    }

    fn publish(&self) {
        let state = ActivitiesState {
            items: sorted(&self.0.items.lock().unwrap()),
            api_port: *self.0.api_port.lock().unwrap(),
            has_battery: battery::present(),
        };
        self.0.hub.publish(ID, &state);
    }

    /// Drops expired alerts.
    fn expire(&self) {
        let now = now_ms();
        let removed = {
            let mut items = self.0.items.lock().unwrap();
            let before = items.len();
            items.retain(|_, a| a.expires_at.is_none_or(|t| t > now));
            items.len() != before
        };
        if removed {
            self.publish();
        }
    }
}

fn sorted(items: &HashMap<String, Activity>) -> Vec<Activity> {
    let mut list: Vec<Activity> = items.values().cloned().collect();
    list.sort_by(|a, b| {
        b.priority
            .cmp(&a.priority)
            .then(b.updated_at.cmp(&a.updated_at))
            .then(a.id.cmp(&b.id))
    });
    list
}

#[derive(Default)]
pub struct ActivitiesProvider;

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct PluginAlertPayload {
    id: String,
    title: String,
    subtitle: Option<String>,
    caption: Option<String>,
    icon: Option<String>,
    color: Option<String>,
    badge: Option<String>,
    metric: Option<String>,
    tag: Option<String>,
    progress: Option<f64>,
    duration_secs: Option<f64>,
    priority: Option<i32>,
    expand: Option<bool>,
    action: Option<String>,
}

fn build_plugin_alert(payload: PluginAlertPayload) -> Result<Activity, String> {
    let id = payload.id.trim();
    let Some(suffix) = id.strip_prefix("plugin.") else {
        return Err("plugin alert id must start with 'plugin.'".into());
    };
    if suffix.is_empty() || id.chars().count() > 80 {
        return Err("invalid plugin alert id".into());
    }
    let title = api::truncate(Some(payload.title), 120).ok_or("plugin alert title is required")?;
    let duration_secs = payload
        .duration_secs
        .filter(|d| d.is_finite())
        .unwrap_or(6.0)
        .clamp(2.0, 30.0);
    let progress = payload.progress.filter(|p| p.is_finite()).map(|p| p.clamp(0.0, 1.0));
    let priority = payload.priority.unwrap_or(55).clamp(0, 85);
    let color = payload.color.filter(|c| api::is_hex_color(c));
    let action = payload
        .action
        .map(|a| a.trim().to_string())
        .filter(|a| a.starts_with("https://") || a.starts_with("http://"));

    Ok(Activity {
        id: id.to_string(),
        title,
        subtitle: api::truncate(payload.subtitle, 300),
        caption: api::truncate(payload.caption, 60),
        icon: api::truncate(payload.icon, 32),
        image: None,
        color,
        progress,
        expires_at: Some(now_ms() + (duration_secs * 1000.0) as u64),
        priority,
        action,
        style: Style::Standard,
        expand: payload.expand.unwrap_or(true),
        source: "plugin".into(),
        badge: api::truncate(payload.badge, 24),
        metric: api::truncate(payload.metric, 20),
        tag: api::truncate(payload.tag, 40),
        updated_at: 0,
    })
}

impl Provider for ActivitiesProvider {
    fn id(&self) -> &'static str {
        ID
    }

    fn start(self: Arc<Self>, hub: Arc<Hub>) {
        let activities = Activities(Arc::new(Inner {
            hub,
            items: Mutex::default(),
            api_port: Mutex::default(),
        }));
        let _ = HANDLE.set(activities.clone());
        activities.publish();

        let expiry = activities.clone();
        std::thread::spawn(move || loop {
            std::thread::sleep(Duration::from_millis(200));
            expiry.expire();
        });

        let server = activities.clone();
        std::thread::spawn(move || api::serve(server));

        let watcher = activities.clone();
        std::thread::spawn(move || volume::watch(watcher));
        let watcher = activities.clone();
        std::thread::spawn(move || brightness::watch(watcher));
        let watcher = activities.clone();
        std::thread::spawn(move || system_status::watch_input(watcher));
        let watcher = activities.clone();
        std::thread::spawn(move || system_status::watch_caps_lock(watcher));
        let watcher = activities.clone();
        std::thread::spawn(move || system_status::watch_network(watcher));
        let watcher = activities.clone();
        std::thread::spawn(move || battery::watch(watcher));
        std::thread::spawn(move || bluetooth::watch(activities));
    }

    fn action(&self, action: &str, payload: Value) -> Result<Value, String> {
        let activities = handle().ok_or("activities not started")?;
        match action {
            "remove" => {
                let id = payload.as_str().unwrap_or_default();
                activities.remove(id);
            }
            // Click on an activity: open its link or app.
            "open" => {
                let id = payload.as_str().unwrap_or_default();
                if let Some(target) = activities.get(id).and_then(|a| a.action) {
                    crate::settings::open_url(&target);
                }
            }
            "upsertPluginAlert" => {
                let req: PluginAlertPayload =
                    serde_json::from_value(payload).map_err(|e| format!("invalid plugin alert: {e}"))?;
                let activity = build_plugin_alert(req)?;
                activities.upsert(activity);
            }
            _ => return Err(format!("{ID}: unknown action '{action}'")),
        }
        Ok(Value::Null)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_invalid_plugin_alert_id_and_empty_title() {
        assert!(build_plugin_alert(PluginAlertPayload {
            id: "volume".into(),
            title: "Hijack".into(),
            ..Default::default()
        })
        .is_err());

        assert!(build_plugin_alert(PluginAlertPayload {
            id: "plugin.".into(),
            title: "Empty".into(),
            ..Default::default()
        })
        .is_err());

        assert!(build_plugin_alert(PluginAlertPayload {
            id: format!("plugin.{}", "a".repeat(80)),
            title: "Too long".into(),
            ..Default::default()
        })
        .is_err());

        assert!(build_plugin_alert(PluginAlertPayload {
            id: "plugin.weather".into(),
            title: "   ".into(),
            ..Default::default()
        })
        .is_err());
    }

    #[test]
    fn clamps_priority_duration_progress_and_filters_unsafe_actions() {
        let a = build_plugin_alert(PluginAlertPayload {
            id: "plugin.weather.severe".into(),
            title: "暴雨预警".into(),
            subtitle: Some("体感 17°".into()),
            caption: Some("实时天气".into()),
            icon: Some("warning".into()),
            color: Some("#FF9F0A".into()),
            badge: Some("橙色".into()),
            metric: Some("19°".into()),
            tag: Some("上海 · 实时天气".into()),
            progress: Some(1.4),
            duration_secs: Some(120.0),
            priority: Some(100),
            expand: Some(true),
            action: Some("file:///C:/Windows/calc.exe".into()),
        })
        .unwrap();

        assert_eq!(a.source, "plugin");
        assert_eq!(a.priority, 85);
        assert_eq!(a.progress, Some(1.0));
        assert!(a.action.is_none());
        assert_eq!(a.badge.as_deref(), Some("橙色"));
        assert_eq!(a.metric.as_deref(), Some("19°"));
        assert_eq!(a.tag.as_deref(), Some("上海 · 实时天气"));
        let expires_in_ms = a.expires_at.unwrap().saturating_sub(now_ms());
        assert!(expires_in_ms <= 30_000 && expires_in_ms >= 29_000);

        let b = build_plugin_alert(PluginAlertPayload {
            id: "plugin.crypto.btc".into(),
            title: "BTC".into(),
            color: Some("not-a-hex".into()),
            duration_secs: Some(0.1),
            priority: Some(-10),
            action: Some("https://www.binance.com".into()),
            ..Default::default()
        })
        .unwrap();
        assert!(b.color.is_none());
        assert_eq!(b.priority, 0);
        assert_eq!(b.action.as_deref(), Some("https://www.binance.com"));
        let min_expires_ms = b.expires_at.unwrap().saturating_sub(now_ms());
        assert!(min_expires_ms <= 2_100 && min_expires_ms >= 1_800);
    }
}
