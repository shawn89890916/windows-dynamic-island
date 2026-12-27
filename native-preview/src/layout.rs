use island_native_core::{
    DisplayBounds, HorizontalAnchor, IslandWindowMode, NativeWindowPlacement, SizeDip,
    place_island_window,
};
use windows::Win32::Foundation::POINT;
use windows::Win32::Graphics::Gdi::{
    GetMonitorInfoW, MONITOR_DEFAULTTOPRIMARY, MONITORINFO, MonitorFromPoint,
};
use windows::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};

#[derive(Clone, Copy, Default)]
pub struct Layout {
    pub notch: bool,
    pub expanded: bool,
    pub monitor: bool,
    pub avoidance: bool,
    pub origin: (i32, i32),
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub offset: Option<u32>,
    pub anchor: Option<HorizontalAnchor>,
}
impl Layout {
    pub fn apply(&mut self, arg: &str) -> Result<(), ()> {
        match arg {
            "--system-monitor" => self.monitor = true,
            "--avoidance" => self.avoidance = true,
            "--notch" => self.notch = true,
            "--left" => self.anchor = Some(HorizontalAnchor::Left),
            "--right" => self.anchor = Some(HorizontalAnchor::Right),
            _ => {
                let (k, v) = arg.split_once('=').ok_or(())?;
                let num = || v.parse::<u32>().map_err(|_| ());
                match k {
                    "--width" => self.width = Some(num()?.clamp(64, 4096)),
                    "--height" => self.height = Some(num()?.clamp(16, 256)),
                    "--offset" => self.offset = Some(num()?),
                    "--monitor" => {
                        let (x, y) = v.split_once(',').ok_or(())?;
                        self.origin = (x.parse().map_err(|_| ())?, y.parse().map_err(|_| ())?);
                    }
                    _ => return Err(()),
                }
            }
        }
        Ok(())
    }
    pub fn resolve(self) -> Option<(NativeWindowPlacement, u32)> {
        let mut info = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        let mut x = 0;
        let mut y = 0;
        unsafe {
            let monitor = MonitorFromPoint(
                POINT {
                    x: self.origin.0,
                    y: self.origin.1,
                },
                MONITOR_DEFAULTTOPRIMARY,
            );
            if !GetMonitorInfoW(monitor, &mut info).as_bool() {
                return None;
            }
            GetDpiForMonitor(monitor, MDT_EFFECTIVE_DPI, &mut x, &mut y).ok()?;
        }
        let r = info.rcMonitor;
        let bounds = DisplayBounds {
            left: r.left,
            top: r.top,
            width: (r.right - r.left).try_into().ok()?,
            height: (r.bottom - r.top).try_into().ok()?,
        };
        self.place(bounds, x).map(|p| (p, x))
    }
    fn place(self, bounds: DisplayBounds, dpi: u32) -> Option<NativeWindowPlacement> {
        let height = if self.expanded {
            256
        } else {
            self.height.unwrap_or(if self.notch { 38 } else { 27 })
        };
        let ears = if self.notch {
            if self.expanded {
                28
            } else {
                2 * ((height * 10 + 19) / 38)
            }
        } else {
            0
        };
        place_island_window(
            bounds,
            SizeDip {
                width: (if self.expanded {
                    520
                } else {
                    self.width.unwrap_or(265)
                }) + ears,
                height,
            },
            dpi,
            if self.notch {
                IslandWindowMode::AttachedNotch
            } else {
                IslandWindowMode::Floating
            },
            self.anchor.unwrap_or(HorizontalAnchor::Center),
            if self.notch {
                0
            } else {
                self.offset.unwrap_or(8)
            },
            12,
        )
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn scaled_secondary_monitor() {
        let display = DisplayBounds {
            left: -2560,
            top: -300,
            width: 2560,
            height: 1440,
        };
        for dpi in [96, 120, 144, 168, 192] {
            let mut l = Layout::default();
            for arg in [
                "--monitor=-1250,-100",
                "--right",
                "--width=300",
                "--height=38",
                "--offset=16",
            ] {
                l.apply(arg).unwrap();
            }
            let p = l.place(display, dpi).unwrap();
            assert_eq!(p.left + p.width as i32, -(12 * dpi as i32 / 96));
            assert_eq!(p.top, -300 + 16 * dpi as i32 / 96);
            l.apply("--notch").unwrap();
            let p = l.place(display, dpi).unwrap();
            assert_eq!(p.top, -300);
            assert_eq!(p.width, 320 * dpi / 96);
            assert_eq!(p.left + p.width as i32 / 2, -1280);
        }
    }
}
