//! Small, renderer-independent state contracts shared by the stable host and
//! the native renderer migration.
//!
//! This crate intentionally has no Tauri or window-system dependency. It is a
//! boundary for Provider state, not a second Provider runtime.

pub mod animation;
pub mod avoidance;

use std::collections::HashMap;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, SyncSender, TryRecvError, TrySendError};
use std::sync::{Arc, Mutex, Weak};
use std::time::Duration;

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
    pub fn playing(title: String, detail: String) -> Self {
        Self {
            title,
            detail,
            accent_rgb: default_accent(),
        }
    }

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
            if playing && let Some(title) = title {
                let detail = music
                    .get("artist")
                    .and_then(Value::as_str)
                    .unwrap_or_default();
                return Self::playing(title.to_owned(), detail.to_owned());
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

/// Physical-pixel monitor bounds used by the native window host.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DisplayBounds {
    pub left: i32,
    pub top: i32,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SizeDip {
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IslandWindowMode {
    Floating,
    AttachedNotch,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HorizontalAnchor {
    Left,
    Center,
    Right,
}

/// Native-window rectangle in physical screen pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct NativeWindowPlacement {
    pub left: i32,
    pub top: i32,
    pub width: u32,
    pub height: u32,
}

/// Calculate a top-island window rectangle from logical dimensions and a
/// monitor's physical bounds. Attached Notch mode is always horizontally
/// centered. Floating mode supports the three saved horizontal anchors.
///
/// Invalid/empty monitor bounds return `None`. Requested sizes are clamped to
/// the monitor so a small display cannot produce an out-of-bounds window.
pub fn place_island_window(
    display: DisplayBounds,
    size: SizeDip,
    dpi: u32,
    mode: IslandWindowMode,
    anchor: HorizontalAnchor,
    top_offset_dip: u32,
    safe_margin_dip: u32,
) -> Option<NativeWindowPlacement> {
    if display.width == 0 || display.height == 0 || size.width == 0 || size.height == 0 || dpi == 0
    {
        return None;
    }

    let requested_width = dip_to_px(size.width, dpi).max(1).min(display.width);
    let height = dip_to_px(size.height, dpi).max(1).min(display.height);
    let safe_margin = if mode == IslandWindowMode::Floating {
        dip_to_px(safe_margin_dip, dpi).min(display.width / 2)
    } else {
        0
    };
    let available_width = display.width.saturating_sub(safe_margin.saturating_mul(2));
    let width = requested_width.min(available_width).max(1);

    let left_offset = match (mode, anchor) {
        (IslandWindowMode::AttachedNotch, _)
        | (IslandWindowMode::Floating, HorizontalAnchor::Center) => (display.width - width) / 2,
        (IslandWindowMode::Floating, HorizontalAnchor::Left) => safe_margin,
        (IslandWindowMode::Floating, HorizontalAnchor::Right) => display
            .width
            .saturating_sub(safe_margin)
            .saturating_sub(width),
    };
    let top_offset = dip_to_px(top_offset_dip, dpi).min(display.height.saturating_sub(height));

    Some(NativeWindowPlacement {
        left: clamp_i64_to_i32(i64::from(display.left) + i64::from(left_offset)),
        top: clamp_i64_to_i32(i64::from(display.top) + i64::from(top_offset)),
        width,
        height,
    })
}

fn dip_to_px(value: u32, dpi: u32) -> u32 {
    ((u64::from(value) * u64::from(dpi) + 48) / 96).min(u64::from(u32::MAX)) as u32
}

fn clamp_i64_to_i32(value: i64) -> i32 {
    value.clamp(i64::from(i32::MIN), i64::from(i32::MAX)) as i32
}

#[derive(Default)]
struct State {
    revision: u64,
    providers: HashMap<String, Value>,
    next_subscriber_id: u64,
    subscribers: Vec<Subscriber>,
}

struct Subscriber {
    id: u64,
    sender: SyncSender<()>,
}

/// Deduplicated Provider state storage that does not own a Tauri application.
///
/// The existing Tauri Hub can wrap this store and publish its updates to the
/// WebView. A native host can consume the same snapshots without constructing
/// a WebView or depending on Tauri.
#[derive(Default)]
pub struct ProviderStateStore {
    state: Arc<Mutex<State>>,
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
        state
            .subscribers
            .retain(|subscriber| match subscriber.sender.try_send(()) {
                Ok(()) | Err(TrySendError::Full(())) => true,
                Err(TrySendError::Disconnected(())) => false,
            });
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

    /// Subscribe to changes without creating an unbounded event queue.
    ///
    /// Notifications are coalesced in a one-slot channel. A consumer should
    /// call [`Self::snapshot`] after each wake, which always returns the latest
    /// state and revision. A notification is also queued immediately so a new
    /// native renderer can paint its initial state without a separate poll.
    pub fn subscribe(&self) -> ProviderSubscription {
        let (sender, receiver) = mpsc::sync_channel(1);
        let mut state = self.state.lock().expect("provider state mutex poisoned");
        // Queue an initial wake so the consumer can paint one coherent initial
        // snapshot. Any publish racing after this point is covered by the same
        // wake, since the snapshot is always read after notification.
        let _ = sender.try_send(());
        let id = state.next_subscriber_id;
        state.next_subscriber_id = state.next_subscriber_id.wrapping_add(1);
        state.subscribers.push(Subscriber { id, sender });
        ProviderSubscription {
            receiver,
            state: Arc::downgrade(&self.state),
            id,
        }
    }
}

/// Bounded wake-up handle for a [`ProviderStateStore`] consumer.
///
/// The signal contains no state payload by design. Consumers take one coherent
/// snapshot from the store after waking, so bursts of provider updates collapse
/// to the latest revision instead of accumulating stale render work.
pub struct ProviderSubscription {
    receiver: Receiver<()>,
    state: Weak<Mutex<State>>,
    id: u64,
}

impl ProviderSubscription {
    pub fn wait(&self) -> Result<(), RecvTimeoutError> {
        self.receiver
            .recv()
            .map_err(|_| RecvTimeoutError::Disconnected)
    }

    pub fn wait_timeout(&self, timeout: Duration) -> Result<(), RecvTimeoutError> {
        self.receiver.recv_timeout(timeout)
    }

    pub fn try_wait(&self) -> Result<(), TryRecvError> {
        self.receiver.try_recv()
    }
}

impl Drop for ProviderSubscription {
    fn drop(&mut self) {
        let Some(state) = self.state.upgrade() else {
            return;
        };
        if let Ok(mut state) = state.lock() {
            state
                .subscribers
                .retain(|subscriber| subscriber.id != self.id);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{
        DisplayBounds, HorizontalAnchor, IslandWindowMode, NativeFrame, ProviderStateStore,
        SizeDip, place_island_window,
    };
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

    #[test]
    fn provider_subscriptions_coalesce_bursts_and_read_the_latest_snapshot() {
        let store = ProviderStateStore::default();
        let subscription = store.subscribe();

        // A new consumer receives an initial wake so it can render the current
        // empty snapshot once without starting a timer or polling loop.
        subscription.try_wait().unwrap();
        assert!(store.snapshot().providers.is_empty());

        store.publish("music", json!({ "title": "first" }));
        store.publish("music", json!({ "title": "second" }));
        store.publish("music", json!({ "title": "latest" }));

        // The one-slot signal does not grow with a burst of provider changes.
        subscription.try_wait().unwrap();
        assert!(subscription.try_wait().is_err());
        let snapshot = store.snapshot();
        assert_eq!(snapshot.revision, 3);
        assert_eq!(snapshot.providers["music"]["title"], "latest");
    }

    #[test]
    fn provider_subscriptions_disconnect_without_affecting_publishers() {
        let store = ProviderStateStore::default();
        let subscription = store.subscribe();
        assert_eq!(store.state.lock().unwrap().subscribers.len(), 1);
        drop(subscription);
        assert!(store.state.lock().unwrap().subscribers.is_empty());

        let update = store.publish("activities", json!({ "count": 1 })).unwrap();
        assert_eq!(update.revision, 1);
        assert_eq!(store.snapshot().providers["activities"]["count"], 1);
    }

    #[test]
    fn floating_window_anchors_respect_monitor_origin_margin_and_dpi() {
        let display = DisplayBounds {
            left: -1920,
            top: -120,
            width: 1920,
            height: 1080,
        };
        let size = SizeDip {
            width: 520,
            height: 64,
        };

        for (dpi, numerator, denominator) in [
            (96, 1, 1),
            (120, 5, 4),
            (144, 3, 2),
            (168, 7, 4),
            (192, 2, 1),
        ] {
            let width = size.width * numerator / denominator;
            let height = size.height * numerator / denominator;
            let margin = 12 * numerator / denominator;
            let left = place_island_window(
                display,
                size,
                dpi,
                IslandWindowMode::Floating,
                HorizontalAnchor::Left,
                12,
                12,
            )
            .unwrap();
            let center = place_island_window(
                display,
                size,
                dpi,
                IslandWindowMode::Floating,
                HorizontalAnchor::Center,
                12,
                12,
            )
            .unwrap();
            let right = place_island_window(
                display,
                size,
                dpi,
                IslandWindowMode::Floating,
                HorizontalAnchor::Right,
                12,
                12,
            )
            .unwrap();

            assert_eq!(left.width, width);
            assert_eq!(left.left, display.left + margin as i32);
            assert_eq!(
                center.left,
                display.left + (display.width - width) as i32 / 2
            );
            assert_eq!(
                right.left,
                display.left + display.width as i32 - margin as i32 - width as i32
            );
            assert_eq!(left.top, display.top + margin as i32);
            assert_eq!(left.height, height);
        }
    }

    #[test]
    fn notch_placement_is_centered_top_attached_and_size_clamped() {
        let display = DisplayBounds {
            left: 1920,
            top: -200,
            width: 1280,
            height: 720,
        };
        let notch = place_island_window(
            display,
            SizeDip {
                width: 1600,
                height: 900,
            },
            120,
            IslandWindowMode::AttachedNotch,
            HorizontalAnchor::Right,
            0,
            24,
        )
        .unwrap();

        assert_eq!(notch.width, display.width);
        assert_eq!(notch.height, display.height);
        assert_eq!(notch.left, display.left);
        assert_eq!(notch.top, display.top);
    }

    #[test]
    fn placement_rejects_empty_dimensions() {
        let placement = place_island_window(
            DisplayBounds {
                left: 0,
                top: 0,
                width: 0,
                height: 1080,
            },
            SizeDip {
                width: 520,
                height: 64,
            },
            96,
            IslandWindowMode::Floating,
            HorizontalAnchor::Center,
            12,
            12,
        );

        assert_eq!(placement, None);
    }
}
