//! Windows notifications (WhatsApp, Teams, Outlook, Discord…) mirrored into
//! the island: each new toast arrives as an alert, and the module keeps a
//! short history. Dismissing one in the Notification Center drops it here too.
//!
//! Windows only lets apps with *package identity* read notifications, so the
//! island registers a sparse package for itself (`package.rs`) on request.
//! Polls instead of relying on `NotificationChanged`, which is unreliable for
//! unpackaged senders.

mod package;

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use base64::Engine;
use serde::Serialize;
use serde_json::Value;
use tauri::Manager;
use windows::Foundation::Size;
use windows::Storage::Streams::{DataReader, RandomAccessStreamReference};
use windows::UI::Notifications::Management::{UserNotificationListener, UserNotificationListenerAccessStatus};
use windows::UI::Notifications::{KnownNotificationBindings, NotificationKinds, UserNotification};

use super::activities::{self, Activity, BLUE};
use super::{now_ms, scan_interval, Provider};
use crate::hub::Hub;

pub const ID: &str = "notifications";
const ENABLED_KEY: &str = "module.notifications.enabled";
const IM_DND_KEY: &str = "module.notifications.imDnd";
const WECHAT_GREEN: &str = "#07C160";
const QQ_BLUE: &str = "#12B7F5";
const POLL: Duration = Duration::from_secs(1);
const IM_PROCESS_POLL: Duration = Duration::from_secs(5);
/// After sleep/resume many can arrive at once; only surface the newest few.
const MAX_BURST: usize = 3;
const MAX_HISTORY: usize = 20;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ImBrand {
    WeChat,
    Qq,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ImRunning {
    pub wechat: bool,
    pub qq: bool,
}

fn classify_im_app(app: &str, aumid: &str) -> Option<ImBrand> {
    let app_l = app.trim().to_lowercase();
    let aumid_l = aumid.trim().to_lowercase();
    if app_l.contains("wechat")
        || app_l.contains("weixin")
        || app.contains("微信")
        || aumid_l.contains("wechat")
        || aumid_l.contains("weixin")
    {
        return Some(ImBrand::WeChat);
    }
    if app_l == "qq"
        || app_l == "tim"
        || app_l == "tim.exe"
        || app_l.contains("tencent qq")
        || app_l.contains("qqnt")
        || app.contains("腾讯qq")
        || app.contains("腾讯 qq")
        || aumid_l.contains("tencent.qq")
        || aumid_l.contains("tencent.tim")
        || aumid_l.contains("qqnt")
        || app_l.split(|c: char| !c.is_alphanumeric()).any(|tok| tok == "qq")
    {
        return Some(ImBrand::Qq);
    }
    None
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum Access {
    /// Not registered yet: the island has no package identity.
    #[default]
    NoIdentity,
    /// Blocked in Windows Settings → Privacy → Notifications.
    Denied,
    Allowed,
    Unavailable,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    pub id: u32,
    pub app: String,
    pub aumid: String,
    pub logo: Option<String>,
    pub title: String,
    pub body: Option<String>,
    pub received_at: u64,
    pub read: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct State {
    access: Access,
    items: Vec<Item>,
    /// Last error of the "enable" action (Developer Mode off, …).
    error: Option<String>,
    im_running: ImRunning,
}

struct Ctx {
    hub: Arc<Hub>,
    state: Mutex<State>,
}

impl Ctx {
    fn publish(&self) {
        let state = self.state.lock().unwrap().clone();
        self.hub.publish(ID, &state);
    }
}

#[derive(Default)]
pub struct NotificationsProvider {
    ctx: Mutex<Option<Arc<Ctx>>>,
}

impl Provider for NotificationsProvider {
    fn id(&self) -> &'static str {
        ID
    }

    fn start(self: Arc<Self>, hub: Arc<Hub>) {
        let ctx = Arc::new(Ctx { hub, state: Mutex::default() });
        *self.ctx.lock().unwrap() = Some(ctx.clone());
        ctx.publish();
        let proc_ctx = ctx.clone();
        std::thread::spawn(move || watch_im_processes(proc_ctx));
        std::thread::spawn(move || {
            package::refresh_assets();
            package::refresh_registration(ctx.hub.app());
            run(ctx)
        });
    }

    fn action(&self, action: &str, payload: Value) -> Result<Value, String> {
        let ctx = self.ctx.lock().unwrap().clone().ok_or("notifications not started")?;
        match action {
            "open" => {
                let id = payload.as_u64().unwrap_or_default() as u32;
                let item = {
                    let mut state = ctx.state.lock().unwrap();
                    let item = state.items.iter().find(|i| i.id == id).cloned();
                    state.items.retain(|i| i.id != id);
                    item
                };
                if let Some(item) = item {
                    open_app(&item.aumid);
                    if let Some(a) = activities::handle() {
                        a.remove(&activity_id(id));
                    }
                }
            }
            "markRead" => {
                for item in &mut ctx.state.lock().unwrap().items {
                    item.read = true;
                }
            }
            "markImRead" => {
                for item in &mut ctx.state.lock().unwrap().items {
                    if classify_im_app(&item.app, &item.aumid).is_some() {
                        item.read = true;
                    }
                }
            }
            "clear" => ctx.state.lock().unwrap().items.clear(),
            "clearIm" => {
                let removed_ids: Vec<u32> = {
                    let mut state = ctx.state.lock().unwrap();
                    let ids: Vec<u32> = state
                        .items
                        .iter()
                        .filter(|i| classify_im_app(&i.app, &i.aumid).is_some())
                        .map(|i| i.id)
                        .collect();
                    state
                        .items
                        .retain(|i| classify_im_app(&i.app, &i.aumid).is_none());
                    ids
                };
                if let Some(a) = activities::handle() {
                    for id in removed_ids {
                        a.remove(&activity_id(id));
                    }
                }
            }
            // Register the sparse package, then relaunch to pick up the identity.
            "enable" => match package::register(ctx.hub.app()) {
                Ok(()) => {
                    ctx.hub.app().restart();
                }
                Err(e) => {
                    log::warn!("notifications: package registration failed: {e}");
                    ctx.state.lock().unwrap().error = Some(e.clone());
                    ctx.publish();
                    return Err(e);
                }
            },
            "openPrivacy" => crate::settings::open_url("ms-settings:privacy-notifications"),
            "openDeveloper" => crate::settings::open_url("ms-settings:developers"),
            _ => return Err(format!("{ID}: unknown action '{action}'")),
        }
        ctx.publish();
        Ok(Value::Null)
    }
}

fn run(ctx: Arc<Ctx>) {
    let access = request_access();
    ctx.state.lock().unwrap().access = access;
    ctx.publish();
    if access != Access::Allowed {
        return;
    }
    let Ok(listener) = UserNotificationListener::Current() else { return };

    // Don't replay what is already sitting in the Notification Center.
    let mut known: HashSet<u32> = toasts(&listener).unwrap_or_default().iter().filter_map(|n| n.Id().ok()).collect();
    let mut logos: HashMap<String, Option<String>> = HashMap::new();

    loop {
        std::thread::sleep(scan_interval(ctx.hub.app(), POLL));
        if !enabled(&ctx) {
            continue;
        }
        let Ok(current) = toasts(&listener) else { continue };
        let present: HashSet<u32> = current.iter().filter_map(|n| n.Id().ok()).collect();

        let mut arrived: Vec<&UserNotification> =
            current.iter().filter(|n| n.Id().is_ok_and(|id| !known.contains(&id))).collect();
        arrived.sort_by_key(|n| n.CreationTime().map(|t| t.UniversalTime).unwrap_or(0));
        let skip = arrived.len().saturating_sub(MAX_BURST);
        for n in &arrived {
            if let Ok(id) = n.Id() {
                known.insert(id);
            }
        }
        for n in arrived.into_iter().skip(skip) {
            if let Some(item) = read_item(n, &mut logos) {
                show(&ctx, item);
            }
        }

        // Dismissed in the Notification Center (or by the app): drop it here too.
        let gone: Vec<u32> = known.iter().copied().filter(|id| !present.contains(id)).collect();
        if !gone.is_empty() {
            for id in &gone {
                known.remove(id);
                if let Some(a) = activities::handle() {
                    a.remove(&activity_id(*id));
                }
            }
            ctx.state.lock().unwrap().items.retain(|i| !gone.contains(&i.id));
            ctx.publish();
        }
    }
}

fn enabled(ctx: &Ctx) -> bool {
    ctx.hub
        .app()
        .state::<crate::settings::Settings>()
        .get(ENABLED_KEY)
        .and_then(|v| v.as_bool())
        .unwrap_or(true)
}

fn im_dnd_enabled(ctx: &Ctx) -> bool {
    ctx.hub
        .app()
        .state::<crate::settings::Settings>()
        .get(IM_DND_KEY)
        .and_then(|v| v.as_bool())
        .unwrap_or(false)
}

fn watch_im_processes(ctx: Arc<Ctx>) {
    loop {
        let next = ImRunning {
            wechat: crate::providers::process::find_exe("wechat").is_some()
                || crate::providers::process::find_exe("weixin").is_some(),
            qq: crate::providers::process::find_exe("qq").is_some()
                || crate::providers::process::find_exe("qqnt").is_some()
                || crate::providers::process::find_exe("tim").is_some(),
        };
        let changed = {
            let mut state = ctx.state.lock().unwrap();
            if state.im_running != next {
                state.im_running = next;
                true
            } else {
                false
            }
        };
        if changed {
            ctx.publish();
        }
        std::thread::sleep(scan_interval(ctx.hub.app(), IM_PROCESS_POLL));
    }
}

fn request_access() -> Access {
    if !package::has_identity() {
        return Access::NoIdentity;
    }
    let status = UserNotificationListener::Current().and_then(|l| l.RequestAccessAsync()?.join());
    match status {
        Ok(s) if s == UserNotificationListenerAccessStatus::Allowed => Access::Allowed,
        Ok(_) => Access::Denied,
        Err(e) => {
            log::warn!("notifications: {e}");
            Access::Unavailable
        }
    }
}

fn toasts(listener: &UserNotificationListener) -> windows::core::Result<Vec<UserNotification>> {
    let list = listener.GetNotificationsAsync(NotificationKinds::Toast)?.join()?;
    (0..list.Size()?).map(|i| list.GetAt(i)).collect()
}

fn read_item(n: &UserNotification, logos: &mut HashMap<String, Option<String>>) -> Option<Item> {
    let id = n.Id().ok()?;
    // Some Win32 senders expose no AppInfo; show the text anyway.
    let (app, aumid, logo) = match n.AppInfo() {
        Ok(info) => {
            let aumid = info.AppUserModelId().map(|s| s.to_string()).unwrap_or_default();
            let display = info.DisplayInfo().ok();
            let app = display
                .as_ref()
                .and_then(|d| d.DisplayName().ok())
                .map(|s| s.to_string())
                .unwrap_or_default();
            let logo = logos
                .entry(app.clone())
                .or_insert_with(|| {
                    display
                        .and_then(|d| d.GetLogo(Size { Width: 64.0, Height: 64.0 }).ok())
                        .and_then(|r| read_image(&r))
                })
                .clone();
            (app, aumid, logo)
        }
        Err(_) => (String::new(), String::new(), None),
    };
    // The package keeps its old display name until it is re-registered.
    if ["Island for Windows", "Dynamic Island"].iter().any(|own| app.eq_ignore_ascii_case(own)) {
        return None;
    }

    let texts: Vec<String> = n
        .Notification()
        .and_then(|n| n.Visual())
        .and_then(|v| v.GetBinding(&KnownNotificationBindings::ToastGeneric()?))
        .and_then(|b| b.GetTextElements())
        .map(|list| {
            (0..list.Size().unwrap_or(0))
                .filter_map(|i| list.GetAt(i).ok()?.Text().ok().map(|t| t.to_string()))
                .filter(|t| !t.trim().is_empty())
                .collect()
        })
        .unwrap_or_default();
    if texts.is_empty() && app.is_empty() {
        return None;
    }
    let title = texts.first().cloned().unwrap_or_else(|| app.clone());
    let body = (texts.len() > 1).then(|| texts[1..].join(" · "));
    Some(Item { id, app, aumid, logo, title, body, received_at: now_ms(), read: false })
}

fn build_notification_activity(item: &Item) -> Activity {
    let brand = classify_im_app(&item.app, &item.aumid);
    let mut alert = Activity::alert(activity_id(item.id), "notification", Duration::from_secs(6));
    alert.caption = match brand {
        Some(ImBrand::WeChat) => Some("微信".into()),
        Some(ImBrand::Qq) => Some("QQ".into()),
        None => (!item.app.is_empty()).then(|| item.app.clone()),
    };
    alert.badge = match brand {
        Some(ImBrand::WeChat) => Some("微信".into()),
        Some(ImBrand::Qq) => Some("QQ".into()),
        None => None,
    };
    alert.title = item.title.clone();
    alert.subtitle = item.body.clone();
    alert.image = item.logo.clone();
    alert.icon = Some(if brand.is_some() { "chat" } else { "bell" }.into());
    alert.color = Some(match brand {
        Some(ImBrand::WeChat) => WECHAT_GREEN,
        Some(ImBrand::Qq) => QQ_BLUE,
        None => BLUE,
    }
    .into());
    alert.priority = 60;
    alert.expand = true;
    // Clicking the alert opens the app that sent it.
    alert.action = (!item.aumid.is_empty()).then(|| format!("shell:AppsFolder\\{}", item.aumid));
    alert
}

fn should_suppress_popup(brand: Option<ImBrand>, im_dnd: bool) -> bool {
    brand.is_some() && im_dnd
}

fn show(ctx: &Ctx, item: Item) {
    let brand = classify_im_app(&item.app, &item.aumid);
    {
        let mut state = ctx.state.lock().unwrap();
        state.items.insert(0, item.clone());
        state.items.truncate(MAX_HISTORY);
    }
    ctx.publish();

    if should_suppress_popup(brand, im_dnd_enabled(ctx)) {
        return;
    }
    let Some(activities) = activities::handle() else { return };
    activities.upsert(build_notification_activity(&item));
}

fn activity_id(id: u32) -> String {
    format!("notification.{id}")
}

/// Brings the sending app (WhatsApp, Teams…) to the front.
fn open_app(aumid: &str) {
    if aumid.is_empty() {
        return;
    }
    crate::settings::open_url(&format!("shell:AppsFolder\\{aumid}"));
}

fn read_image(reference: &RandomAccessStreamReference) -> Option<String> {
    let stream = reference.OpenReadAsync().ok()?.join().ok()?;
    let size = stream.Size().ok()? as u32;
    if size == 0 || size > 2 * 1024 * 1024 {
        return None;
    }
    let mime = stream.ContentType().map(|s| s.to_string()).unwrap_or_default();
    let reader = DataReader::CreateDataReader(&stream.GetInputStreamAt(0).ok()?).ok()?;
    reader.LoadAsync(size).ok()?.join().ok()?;
    let mut buf = vec![0u8; size as usize];
    reader.ReadBytes(&mut buf).ok()?;
    let mime = if mime.is_empty() { "image/png".to_string() } else { mime };
    Some(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(&buf)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_wechat_and_qq_without_false_positives() {
        assert_eq!(classify_im_app("微信", ""), Some(ImBrand::WeChat));
        assert_eq!(classify_im_app("WeChat", ""), Some(ImBrand::WeChat));
        assert_eq!(classify_im_app("", "Tencent.Weixin_123"), Some(ImBrand::WeChat));

        assert_eq!(classify_im_app("QQ", ""), Some(ImBrand::Qq));
        assert_eq!(classify_im_app("TIM", ""), Some(ImBrand::Qq));
        assert_eq!(classify_im_app("QQNT 9.9", ""), Some(ImBrand::Qq));
        assert_eq!(classify_im_app("", "com.tencent.qq"), Some(ImBrand::Qq));

        assert_eq!(classify_im_app("Timer", ""), None);
        assert_eq!(classify_im_app("Runtime", ""), None);
        assert_eq!(classify_im_app("Steam", ""), None);
        assert_eq!(classify_im_app("Slack", "com.tinyspeck.slackmacgap"), None);
    }

    #[test]
    fn builds_branded_im_activity_and_respects_dnd() {
        let wechat_item = Item {
            id: 42,
            app: "微信".into(),
            aumid: "Tencent.WeChat".into(),
            logo: None,
            title: "林晓".into(),
            body: Some("晚饭一起吗？".into()),
            received_at: 1000,
            read: false,
        };
        let activity = build_notification_activity(&wechat_item);
        assert_eq!(activity.color.as_deref(), Some(WECHAT_GREEN));
        assert_eq!(activity.badge.as_deref(), Some("微信"));
        assert_eq!(activity.caption.as_deref(), Some("微信"));
        assert_eq!(activity.icon.as_deref(), Some("chat"));

        let qq_item = Item {
            id: 43,
            app: "QQ".into(),
            aumid: "Tencent.QQ".into(),
            logo: None,
            title: "项目群".into(),
            body: Some("发版了".into()),
            received_at: 2000,
            read: false,
        };
        let qq_activity = build_notification_activity(&qq_item);
        assert_eq!(qq_activity.color.as_deref(), Some(QQ_BLUE));
        assert_eq!(qq_activity.badge.as_deref(), Some("QQ"));

        assert!(should_suppress_popup(Some(ImBrand::WeChat), true));
        assert!(!should_suppress_popup(Some(ImBrand::WeChat), false));
        assert!(!should_suppress_popup(None, true));
    }
}
