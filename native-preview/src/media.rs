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
    timeline: Option<i64>,
    metadata: Option<i64>,
}
impl Drop for Player {
    fn drop(&mut self) {
        if let Some(t) = self.timeline {
            let _ = self.session.RemoveTimelinePropertiesChanged(t);
        }
        if let Some(t) = self.playback {
            let _ = self.session.RemovePlaybackInfoChanged(t);
        }
        if let Some(t) = self.metadata {
            let _ = self.session.RemoveMediaPropertiesChanged(t);
        }
    }
}
struct Sources {
    cached: Option<Track>,
    clock: crate::timeline::TimelineClock,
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
#[derive(Clone, Debug, PartialEq)]
pub struct Track {
    pub frame: NativeFrame,
    pub cover: Option<Arc<crate::cover::Cover>>,
    pub playing: bool,
    pub progress: Option<Progress>,
    pub enabled: [bool; 3],
    session: Session,
}
#[derive(Clone, Debug, PartialEq)]
pub struct Progress {
    pub duration: u64,
    pub seek: bool,
    position: u64,
    at: std::time::Instant,
}
impl Progress {
    pub fn current(&self, playing: bool) -> u64 {
        self.position
            .saturating_add(if playing {
                self.at.elapsed().as_millis() as u64
            } else {
                0
            })
            .min(self.duration)
    }
}
impl Track {
    pub fn same_item(&self, other: &Self) -> bool {
        self.frame == other.frame && self.session == other.session
    }
    pub fn seek(&self, fraction: f64) {
        let Some(p) = self.progress.as_ref().filter(|p| p.seek) else {
            return;
        };
        let ticks = ((p.duration as f64) * fraction.clamp(0., 1.) * 10000.) as i64;
        let session = self.session.clone();
        windows_threading::submit(move || {
            let _apt = Apartment::init();
            let _ = session
                .TryChangePlaybackPositionAsync(ticks)
                .and_then(|op| op.join());
        });
    }

    pub fn command(&self, index: usize) {
        if !self.enabled.get(index).copied().unwrap_or(false) {
            return;
        }
        let session = self.session.clone();
        windows_threading::submit(move || {
            let _apartment = Apartment::init();
            let operation = match index {
                0 => session.TrySkipPreviousAsync(),
                1 => session.TryTogglePlayPauseAsync(),
                _ => session.TrySkipNextAsync(),
            };
            let _ = operation.and_then(|op| op.join());
        });
    }
}
#[derive(Default)]
struct Inbox {
    hwnd: isize,
    busy: bool,
    dirty: bool,
    metadata_changed: bool,
    expanded: bool,
    frame: Option<Track>,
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
    pub fn expand(&self, expanded: bool) {
        if let Ok(mut m) = self.mail.lock() {
            m.expanded = expanded;
        }
        self.refresh();
    }
    pub fn refresh(&self) {
        request(&Arc::downgrade(&self.mail), &Arc::downgrade(&self.sources));
    }
    pub fn track(&self) -> Option<Track> {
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
fn read(mail: &Mail, sources: &Arc<Mutex<Option<Sources>>>) -> Option<Track> {
    let (expanded, invalidate) = {
        let mut m = mail.lock().ok()?;
        (m.expanded, std::mem::take(&mut m.metadata_changed))
    };
    let mut guard = sources.lock().ok()?;
    let inbox = Arc::downgrade(mail);
    let weak = Arc::downgrade(sources);
    macro_rules! handler {
        () => {
            handler!(false)
        };
        ($invalidate:expr) => {{
            let a = inbox.clone();
            let b = weak.clone();
            TypedEventHandler::new(move |_, _| {
                if $invalidate
                    && let Some(mail) = a.upgrade()
                    && let Ok(mut m) = mail.lock()
                {
                    m.metadata_changed = true;
                }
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
            cached: None,
            clock: Default::default(),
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
    if sessions.is_empty() {
        source.clock.reset();
        source.cached = None;
    }
    for s in &sessions {
        if !source.players.iter().any(|p| p.session == *s) {
            source.players.push(Player {
                session: s.clone(),
                timeline: None,
                playback: s.PlaybackInfoChanged(&handler!()).ok(),
                metadata: s.MediaPropertiesChanged(&handler!(true)).ok(),
            });
        }
    }
    for p in &mut source.players {
        if !expanded && let Some(token) = p.timeline.take() {
            let _ = p.session.RemoveTimelinePropertiesChanged(token);
        }
    }
    let cached = source.cached.take().filter(|t| {
        !invalidate
            && source
                .players
                .iter()
                .any(|p| p.session == t.session && p.metadata.is_some())
    });
    let (mut music, _) = crate::session::select_track(
        current,
        || Ok::<_, ()>(sessions),
        |s, only_playing| {
            let info = s.GetPlaybackInfo().ok()?;
            let playing = info.PlaybackStatus().ok()? == Status::Playing;
            if only_playing && !playing {
                return None;
            }
            let (frame, cover) = if let Some(c) = cached.as_ref().filter(|t| t.session == *s) {
                (c.frame.clone(), c.cover.clone())
            } else {
                let properties = s.TryGetMediaPropertiesAsync().ok()?.join().ok()?;
                let title = properties.Title().ok()?.to_string();
                if title.trim().is_empty() {
                    return None;
                }
                let artist = properties.Artist().unwrap_or_default().to_string();
                let cover = properties
                    .Thumbnail()
                    .ok()
                    .and_then(crate::cover::load)
                    .map(Arc::new);
                (NativeFrame::playing(title, artist), cover)
            };
            let controls = info.Controls().ok()?;
            let enabled = [
                controls.IsPreviousEnabled().unwrap_or(false),
                controls.IsPlayPauseToggleEnabled().unwrap_or(false),
                controls.IsNextEnabled().unwrap_or(false),
            ];
            Some((
                Track {
                    frame,
                    cover,
                    playing,
                    progress: None,
                    enabled,
                    session: s.clone(),
                },
                playing,
            ))
        },
    )
    .ok()??;
    if expanded {
        for p in &mut source.players {
            if p.session == music.session {
                if p.timeline.is_none() {
                    p.timeline = p.session.TimelinePropertiesChanged(&handler!()).ok();
                }
            } else if let Some(token) = p.timeline.take() {
                let _ = p.session.RemoveTimelinePropertiesChanged(token);
            }
        }
        music.progress = progress(&music, &mut source.clock);
    }
    source.cached = Some(music.clone());
    Some(music)
}
fn progress(track: &Track, clock: &mut crate::timeline::TimelineClock) -> Option<Progress> {
    let line = track.session.GetTimelineProperties().ok()?;
    let duration = line
        .EndTime()
        .ok()?
        .Duration
        .saturating_sub(line.StartTime().ok()?.Duration)
        .max(0) as u64
        / 10000;
    if duration == 0 {
        return None;
    }
    let raw = line.Position().ok()?.Duration.max(0) as u64 / 10000;
    let updated = line
        .LastUpdatedTime()
        .ok()?
        .UniversalTime
        .saturating_sub(116444736000000000)
        / 10000;
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .ok()?
        .as_millis() as u64;
    let key = format!(
        "{}|{}|{}|{duration}",
        track.session.SourceAppUserModelId().ok()?,
        track.frame.title,
        track.frame.detail
    );
    let position = clock.position(key, raw, updated, track.playing, now);
    let seek = track
        .session
        .GetPlaybackInfo()
        .and_then(|i| i.Controls())
        .and_then(|c| c.IsPlaybackPositionEnabled())
        .unwrap_or(false);
    Some(Progress {
        duration,
        position,
        seek,
        at: std::time::Instant::now(),
    })
}

#[cfg(test)]
mod desktop_tests {
    use super::*;
    use std::time::{Duration, Instant};
    use windows::Foundation::TimeSpan;
    use windows::Media::{
        MediaPlaybackStatus, MediaPlaybackType, Playback::MediaPlayer,
        SystemMediaTransportControlsTimelineProperties,
    };
    // Register metadata and controls only. Never load, play or manipulate user media.
    #[test]
    #[ignore = "Requires an interactive Windows desktop without another active player"]
    fn native_session_lifecycle() -> windows::core::Result<()> {
        let _apt = Apartment::init();
        let manager = Manager::RequestAsync()?.join()?;
        assert_eq!(
            manager.GetSessions()?.Size()?,
            0,
            "desktop already has a player"
        );
        let player = MediaPlayer::new()?;
        player.CommandManager()?.SetIsEnabled(false)?;
        let controls = player.SystemMediaTransportControls()?;
        controls.SetIsEnabled(true)?;
        controls.SetIsPlayEnabled(true)?;
        controls.SetIsPauseEnabled(true)?;
        controls.SetIsNextEnabled(true)?;
        let (send, recv) = std::sync::mpsc::channel();
        let listener = controls.ButtonPressed(&TypedEventHandler::<
            windows::Media::SystemMediaTransportControls,
            windows::Media::SystemMediaTransportControlsButtonPressedEventArgs,
        >::new(move |_, args| {
            let _ = send.send(args.ok()?.Button()?);
            Ok(())
        }))?;
        let update = controls.DisplayUpdater()?;
        update.SetType(MediaPlaybackType::Music)?;
        let name = format!("Island native test {}", std::process::id());
        update.MusicProperties()?.SetTitle(&name.clone().into())?;
        update.SetThumbnail(&crate::cover::sample()?)?;
        update.Update()?;
        let timeline = SystemMediaTransportControlsTimelineProperties::new()?;
        timeline.SetEndTime(TimeSpan {
            Duration: 1200000000,
        })?;
        timeline.SetMaxSeekTime(TimeSpan {
            Duration: 1200000000,
        })?;
        timeline.SetPosition(TimeSpan {
            Duration: 300000000,
        })?;
        controls.UpdateTimelineProperties(&timeline)?;
        controls.SetPlaybackStatus(MediaPlaybackStatus::Playing)?;
        // A message-only window receives the same update posts as the native host.
        use windows::Win32::UI::WindowsAndMessaging::*;
        let hwnd = unsafe {
            CreateWindowExW(
                Default::default(),
                windows::core::w!("STATIC"),
                None,
                Default::default(),
                0,
                0,
                0,
                0,
                Some(HWND_MESSAGE),
                None,
                None,
                None,
            )?
        };
        let media = Media::start(hwnd.0 as isize);
        media.expand(true);
        let wait = |playing: bool| {
            let start = Instant::now();
            while start.elapsed() < Duration::from_secs(5) {
                if let Some(t) = media.track()
                    && t.frame.title == name
                    && t.playing == playing
                    && t.progress.is_some()
                {
                    return t;
                }
                std::thread::sleep(Duration::from_millis(50));
            }
            panic!("No matching SMTC state change");
        };
        let t = wait(true);
        assert_eq!(t.progress.as_ref().unwrap().duration, 120000);
        assert!(t.cover.is_some());
        t.command(2);
        assert_eq!(
            recv.recv_timeout(Duration::from_secs(3)).unwrap(),
            windows::Media::SystemMediaTransportControlsButton::Next
        );
        controls.RemoveButtonPressed(listener)?;
        controls.SetPlaybackStatus(MediaPlaybackStatus::Paused)?;
        let paused = wait(false);
        assert!(paused.same_item(&t));
        assert!(Arc::ptr_eq(
            t.cover.as_ref().unwrap(),
            paused.cover.as_ref().unwrap()
        ));
        let progress = paused.progress.unwrap();
        assert_eq!(progress.current(false), 30000);
        let next_name = format!("{name} next");
        update
            .MusicProperties()?
            .SetTitle(&next_name.clone().into())?;
        update.Update()?;
        let deadline = Instant::now() + Duration::from_secs(5);
        loop {
            if let Some(next) = media.track()
                && next.frame.title == next_name
            {
                assert!(!next.same_item(&t));
                assert!(!Arc::ptr_eq(
                    t.cover.as_ref().unwrap(),
                    next.cover.as_ref().unwrap()
                ));
                break;
            }
            assert!(
                Instant::now() < deadline,
                "stale metadata after track change"
            );
            std::thread::sleep(Duration::from_millis(50));
        }
        media.expand(false);
        drop(media);
        controls.SetPlaybackStatus(MediaPlaybackStatus::Stopped)?;
        controls.SetIsEnabled(false)?;
        player.Close()?;
        unsafe {
            DestroyWindow(hwnd)?;
        }
        Ok(())
    }
}
