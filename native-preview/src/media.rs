use island_native_core::NativeFrame;
use std::sync::{Arc, Mutex, Weak};
use windows::Foundation::TypedEventHandler;
use windows::Media::Control::{
    GlobalSystemMediaTransportControlsSession as Session,
    GlobalSystemMediaTransportControlsSessionManager as Manager,
    GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
};
use windows::Win32::System::WinRT::{RO_INIT_MULTITHREADED, RoInitialize, RoUninitialize};

pub struct Apartment;
impl Apartment {
    pub fn init() -> Option<Self> {
        unsafe { RoInitialize(RO_INIT_MULTITHREADED) }
            .ok()
            .map(|_| Self)
    }
}
impl Drop for Apartment {
    fn drop(&mut self) {
        unsafe {
            RoUninitialize();
        }
    }
}
pub const UPDATE: u32 = 0x8001;
#[link(name = "user32")]
unsafe extern "system" {
    fn PostMessageW(hwnd: isize, message: u32, w: usize, l: isize) -> i32;
}

struct Player {
    session: Session,
    playback: Option<i64>,
    metadata: Option<i64>,
}
impl Drop for Player {
    fn drop(&mut self) {
        if let Some(t) = self.playback {
            let _ = self.session.RemovePlaybackInfoChanged(t);
        }
        if let Some(t) = self.metadata {
            let _ = self.session.RemoveMediaPropertiesChanged(t);
        }
    }
}
struct Sources {
    manager: Manager,
    current: i64,
    list: Option<i64>,
    players: Vec<Player>,
}
impl Drop for Sources {
    fn drop(&mut self) {
        let _ = self.manager.RemoveCurrentSessionChanged(self.current);
        if let Some(t) = self.list {
            let _ = self.manager.RemoveSessionsChanged(t);
        }
    }
}
#[derive(Default)]
struct Inbox {
    hwnd: isize,
    busy: bool,
    dirty: bool,
    frame: Option<NativeFrame>,
}
type Mail = Arc<Mutex<Inbox>>;
pub struct Media {
    mail: Mail,
    sources: Arc<Mutex<Option<Sources>>>,
}
impl Media {
    pub fn start(hwnd: isize) -> Self {
        let this = Self {
            mail: Arc::new(Mutex::new(Inbox {
                hwnd,
                ..Default::default()
            })),
            sources: Default::default(),
        };
        this.refresh();
        this
    }
    pub fn refresh(&self) {
        request(&Arc::downgrade(&self.mail), &Arc::downgrade(&self.sources));
    }
    pub fn frame(&self) -> Option<NativeFrame> {
        self.mail.lock().ok()?.frame.clone()
    }
}
impl Drop for Media {
    fn drop(&mut self) {
        if let Ok(mut m) = self.mail.lock() {
            m.hwnd = 0;
        }
    }
}
type WeakInbox = Weak<Mutex<Inbox>>;
type WeakSources = Weak<Mutex<Option<Sources>>>;

// Event bursts collapse to one pending read. No callbacks hold COM sources alive.
fn request(mail: &WeakInbox, sources: &WeakSources) {
    let (Some(mail), Some(sources)) = (mail.upgrade(), sources.upgrade()) else {
        return;
    };
    {
        let Ok(mut m) = mail.lock() else { return };
        if m.hwnd == 0 {
            return;
        }
        if m.busy {
            m.dirty = true;
            return;
        }
        m.busy = true;
    }
    windows_threading::submit(move || {
        let initialized = unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.is_ok();
        loop {
            let frame = read(&mail, &sources);
            let Ok(mut m) = mail.lock() else { break };
            if m.hwnd == 0 {
                break;
            }
            if std::mem::take(&mut m.dirty) {
                continue;
            }
            m.busy = false;
            if m.frame != frame {
                m.frame = frame;
                unsafe {
                    PostMessageW(m.hwnd, UPDATE, 0, 0);
                }
            }
            break;
        }
        if initialized {
            unsafe {
                RoUninitialize();
            }
        }
    });
}
fn read(mail: &Mail, sources: &Arc<Mutex<Option<Sources>>>) -> Option<NativeFrame> {
    let mut guard = sources.lock().ok()?;
    let inbox = Arc::downgrade(mail);
    let weak = Arc::downgrade(sources);
    macro_rules! handler {
        () => {{
            let a = inbox.clone();
            let b = weak.clone();
            TypedEventHandler::new(move |_, _| {
                request(&a, &b);
                Ok(())
            })
        }};
    }
    if guard.is_none() {
        let manager = Manager::RequestAsync().ok()?.join().ok()?;
        let current = manager.CurrentSessionChanged(&handler!()).ok()?;
        let list = manager.SessionsChanged(&handler!()).ok();
        *guard = Some(Sources {
            manager,
            current,
            list,
            players: vec![],
        });
    }
    let source = guard.as_mut()?;
    let current = source.manager.GetCurrentSession().ok();
    let mut sessions: Vec<_> = source.manager.GetSessions().into_iter().flatten().collect();
    if let Some(s) = &current
        && !sessions.contains(s)
    {
        sessions.push(s.clone());
    }
    source.players.retain(|p| sessions.contains(&p.session));
    for s in &sessions {
        if !source.players.iter().any(|p| p.session == *s) {
            source.players.push(Player {
                session: s.clone(),
                playback: s.PlaybackInfoChanged(&handler!()).ok(),
                metadata: s.MediaPropertiesChanged(&handler!()).ok(),
            });
        }
    }
    let (music, true) = crate::session::select_track(
        current,
        || Ok::<_, ()>(sessions),
        |s, _| {
            if s.GetPlaybackInfo().ok()?.PlaybackStatus().ok()? != Status::Playing {
                return None;
            }
            let properties = s.TryGetMediaPropertiesAsync().ok()?.join().ok()?;
            let title = properties.Title().ok()?.to_string();
            if title.trim().is_empty() {
                return None;
            }
            let artist = properties.Artist().unwrap_or_default().to_string();
            Some((NativeFrame::playing(title, artist), true))
        },
    )
    .ok()??
    else {
        return None;
    };
    Some(music)
}
