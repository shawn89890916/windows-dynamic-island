//! Small, renderer-independent state contracts shared by the stable host and
//! the native renderer migration.
//!
//! This crate intentionally has no Tauri or window-system dependency. It is a
//! boundary for Provider state, not a second Provider runtime.

use std::collections::HashMap;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// A minimal render projection used by the current native compact proof.
///
/// The first projection supports live activity notifications and music. It is
/// intentionally explicit about its limited scope until parity tests cover
/// the full task router.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NativeFrame {
    #[serde(default = "default_title")]
    pub title: String,
    #[serde(default)]
    pub detail: String,
    #[serde(default = "default_accent")]
    pub accent_rgb: u32,
}

fn default_title() -> String {
    "Island for Windows".to_owned()
}

fn default_accent() -> u32 {
    0x00D6B7FF
}

impl Default for NativeFrame {
    fn default() -> Self {
        Self {
            title: default_title(),
            detail: "Native compact preview".to_owned(),
            accent_rgb: default_accent(),
        }
    }
}

impl NativeFrame {
    /// Project the compact proof's title and detail from existing Provider
    /// state schemas. Activities have priority because their payload is already
    /// sorted by the Provider. Playing media is the fallback.
    pub fn from_provider_values(providers: &HashMap<String, Value>) -> Self {
        if let Some(activity) = providers
            .get("activities")
            .and_then(|state| state.get("items"))
            .and_then(Value::as_array)
            .and_then(|items| items.first())
        {
            let title = activity
                .get("title")
                .and_then(Value::as_str)
                .filter(|value| !value.trim().is_empty());
            if let Some(title) = title {
                let detail = ["subtitle", "metric", "caption"]
                    .into_iter()
                    .find_map(|key| activity.get(key).and_then(Value::as_str))
                    .unwrap_or_default();
                let accent_rgb = activity
                    .get("color")
                    .and_then(Value::as_str)
                    .and_then(parse_rgb)
                    .unwrap_or_else(default_accent);
                return Self {
                    title: title.to_owned(),
                    detail: detail.to_owned(),
                    accent_rgb,
                };
            }
        }

        if let Some(music) = providers.get("music") {
            let playing = music
                .get("playing")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            let title = music
                .get("title")
                .and_then(Value::as_str)
                .filter(|value| !value.trim().is_empty());
            if playing {
                if let Some(title) = title {
                    let detail = music
                        .get("artist")
                        .and_then(Value::as_str)
                        .unwrap_or_default();
                    return Self {
                        title: title.to_owned(),
                        detail: detail.to_owned(),
                        accent_rgb: default_accent(),
                    };
                }
            }
        }

        Self::default()
    }
}

fn parse_rgb(value: &str) -> Option<u32> {
    let hex = value.strip_prefix('#')?;
    if hex.len() != 6 {
        return None;
    }
    u32::from_str_radix(hex, 16).ok()
}

#[derive(Debug, Clone, PartialEq)]
pub struct ProviderUpdate {
    pub id: String,
    pub data: Value,
    pub revision: u64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ProviderSnapshot {
    pub revision: u64,
    pub providers: HashMap<String, Value>,
}

#[derive(Default)]
struct State {
    revision: u64,
    providers: HashMap<String, Value>,
}

/// Deduplicated Provider state storage that does not own a Tauri application.
///
/// The existing Tauri Hub can wrap this store and publish its updates to the
/// WebView. A native host can consume the same snapshots without constructing
/// a WebView or depending on Tauri.
#[derive(Default)]
pub struct ProviderStateStore {
    state: Mutex<State>,
}

impl ProviderStateStore {
    /// Store a changed state and return the exact update for the host to emit.
    /// Equal values produce no update, preserving the current Hub behavior.
    pub fn publish(&self, id: &str, data: impl Serialize) -> Option<ProviderUpdate> {
        let value = serde_json::to_value(data).unwrap_or(Value::Null);
        let mut state = self.state.lock().expect("provider state mutex poisoned");
        if state.providers.get(id) == Some(&value) {
            return None;
        }

        state.revision = state.revision.wrapping_add(1);
        let revision = state.revision;
        state.providers.insert(id.to_owned(), value.clone());
        Some(ProviderUpdate {
            id: id.to_owned(),
            data: value,
            revision,
        })
    }

    pub fn snapshot(&self) -> ProviderSnapshot {
        let state = self.state.lock().expect("provider state mutex poisoned");
        ProviderSnapshot {
            revision: state.revision,
            providers: state.providers.clone(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{NativeFrame, ProviderStateStore};
    use serde_json::json;
    use std::collections::HashMap;

    #[test]
    fn native_frame_defaults_preserve_projected_preview_contract() {
        let frame: NativeFrame = serde_json::from_str("{\"title\":\"Music\"}").unwrap();
        assert_eq!(frame.title, "Music");
        assert!(frame.detail.is_empty());
        assert_eq!(frame.accent_rgb, 0x00D6B7FF);
    }

    #[test]
    fn provider_state_store_deduplicates_and_snapshots_revisions() {
        let store = ProviderStateStore::default();

        let first = store.publish("music", json!({ "playing": true })).unwrap();
        assert_eq!(first.revision, 1);
        assert_eq!(first.id, "music");
        assert_eq!(store.publish("music", json!({ "playing": true })), None);

        let second = store.publish("music", json!({ "playing": false })).unwrap();
        let snapshot = store.snapshot();
        assert_eq!(second.revision, 2);
        assert_eq!(snapshot.revision, 2);
        assert_eq!(snapshot.providers["music"]["playing"], false);
    }

    #[test]
    fn native_frame_projects_activity_then_playing_music_provider_data() {
        let activity = HashMap::from([(
            "activities".to_owned(),
            json!({
                "items": [{
                    "title": "Build finished",
                    "subtitle": "Preview package",
                    "color": "#30D158"
                }]
            }),
        )]);
        let frame = NativeFrame::from_provider_values(&activity);
        assert_eq!(frame.title, "Build finished");
        assert_eq!(frame.detail, "Preview package");
        assert_eq!(frame.accent_rgb, 0x30D158);

        let music = HashMap::from([(
            "music".to_owned(),
            json!({ "playing": true, "title": "Track", "artist": "Artist" }),
        )]);
        let frame = NativeFrame::from_provider_values(&music);
        assert_eq!(frame.title, "Track");
        assert_eq!(frame.detail, "Artist");
    }
}
