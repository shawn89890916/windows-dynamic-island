//! Reads only the isolated native profile. Never modifies the installed app.
use crate::layout::Layout;
use island_native_core::{HorizontalAnchor, SizeDip};
use serde_json::Value;
use std::{io::Read, path::Path};

pub fn load(path: &Path) -> Result<Layout, String> {
    let file = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let mut bytes = Vec::new();
    const LIMIT: u64 = 8 * 1024 * 1024;
    file.take(LIMIT + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() as u64 > LIMIT {
        return Err("Native profile exceeds 8 MiB".into());
    }
    let v: Value = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
    if !v.is_object() {
        return Err("Expected a settings object".into());
    }
    Ok(layout(&v))
}

fn num(v: &Value, key: &str, default: f64) -> f64 {
    v[key].as_f64().filter(|v| v.is_finite()).unwrap_or(default)
}
fn expanded(v: &Value, id: &str, preferred: SizeDip) -> SizeDip {
    let win = num(v, "island.size.windows.expanded.widthPercent", 80.).max(1.);
    let dyn_width = num(v, "island.size.dynamic.expanded.widthPercent", 100.).max(1.);
    let scale = num(v, "island.size.windows.expanded.uniformPercent", 100.).clamp(75., 140.) / 100.;
    let legacy = if dyn_width != 100.
        && (v["appearance.style"] != "windows" || (win == 80. && scale == 1.))
    {
        560. * dyn_width / 100.
    } else if win != 80. || scale != 1. {
        560. * win * scale / 100.
    } else {
        600.
    };
    let configured = num(v, "island.size.expanded.widthPx", legacy)
        .round()
        .max(320.) as u32;
    let adaptive = v["island.adaptiveWidth"]
        .as_bool()
        .unwrap_or_else(|| v.as_object().is_some_and(|m| m.is_empty()));
    let custom = &v["island.expanded.moduleSizes"][id];
    let dimension = |key: &str, base: u32, min: u32| {
        let value = num(custom, key, 0.);
        if value > 0. {
            (value.round() as u32).max(min)
        } else {
            base
        }
    };
    let width = if adaptive {
        configured.min(preferred.width).max(320)
    } else {
        configured
    };
    SizeDip {
        width: dimension(
            "width",
            width,
            320.max((preferred.width as f64 * 0.625).round() as u32),
        ),
        height: dimension(
            "height",
            preferred.height,
            144.max(preferred.height.div_ceil(2)),
        ),
    }
}
fn layout(v: &Value) -> Layout {
    let dynamic = v["appearance.style"] != "windows";
    let style = if dynamic { "dynamic" } else { "windows" };
    let percent = |axis: &str, default| {
        num(
            v,
            &format!("island.size.{style}.collapsed.{axis}Percent"),
            num(v, &format!("island.{axis}Percent"), default),
        )
        .max(1.)
            / 100.
    };
    let top = num(v, "island.topMargin", if dynamic { 0. } else { -4. });
    let offset = if dynamic {
        num(v, "island.notchTopMargin", top).clamp(0., 240.)
    } else {
        (8. + top).clamp(0., 248.)
    };
    let pos = &v["island.windows.position"];
    let horizontal = num(
        v,
        "island.horizontalOffset",
        if v["island.returnToCenter"] == false {
            num(v, "island.offset", 0.)
        } else {
            0.
        },
    );
    let shift = if dynamic || pos.is_null() {
        horizontal
    } else {
        pos.as_f64().unwrap_or(0.)
    };
    let anchor = match (dynamic, pos.as_str()) {
        (false, Some("left")) => HorizontalAnchor::Left,
        (false, Some("right")) => HorizontalAnchor::Right,
        _ => HorizontalAnchor::Center,
    };
    Layout {
        notch: dynamic && offset == 0.,
        offset: Some(offset.round() as u32),
        anchor: Some(anchor),
        shift: shift.clamp(-4000., 4000.).round() as i32,
        width: Some(
            (265. * percent("width", if dynamic { 100. } else { 60. }))
                .round()
                .clamp(1., 65535.) as u32,
        ),
        height: Some(if dynamic {
            (38. * percent("height", 100.)).round().clamp(1., 65535.) as u32
        } else {
            27
        }),
        panel_size: Some(expanded(
            v,
            "music",
            SizeDip {
                width: 520,
                height: 256,
            },
        )),
        monitor: v["module.monitor.enabled"] != false && v["monitor.showBubble"] == true,
        avoidance: v["island.avoidance.enabled"] == true,
        delay: Some(
            num(v, "island.avoidance.restoreDelay", 500.)
                .round()
                .clamp(200., 1500.) as u32,
        ),
        disable_music: v["module.music.enabled"] == false,
        ..Default::default()
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn shared_keys_and_legacy_sizes() {
        let v = json!({"appearance.style":"windows","island.topMargin":8,"island.windows.position":"right","island.heightPercent":180,"island.widthPercent":120,"island.avoidance.enabled":true,"island.avoidance.restoreDelay":770,"monitor.showBubble":true,"module.monitor.enabled":false});
        let p = layout(&v);
        assert_eq!(
            (p.width, p.height, p.offset),
            (Some(318), Some(27), Some(16))
        );
        assert_eq!(p.anchor, Some(HorizontalAnchor::Right));
        assert!(!p.monitor && p.avoidance);
        assert_eq!(p.delay, Some(770));
        let p = layout(
            &json!({"island.size.dynamic.collapsed.heightPercent":150,"island.widthPercent":80}),
        );
        assert!(p.notch);
        assert_eq!(p.height, Some(57));
        assert_eq!(p.width, Some(212));
    }
    #[test]
    fn module_dimensions_are_independent() {
        let mut v = json!({"island.adaptiveWidth":true,"island.size.expanded.widthPx":480,"island.expanded.moduleSizes":{"music":{"height":183},"clock":{"width":420}}});
        assert_eq!(
            layout(&v).panel_size,
            Some(SizeDip {
                width: 480,
                height: 183
            })
        );
        v["island.expanded.moduleSizes"]["music"] = json!({"width":310});
        assert_eq!(
            layout(&v).panel_size,
            Some(SizeDip {
                width: 325,
                height: 256
            })
        );
        assert_eq!(
            expanded(
                &v,
                "clock",
                SizeDip {
                    width: 560,
                    height: 300
                }
            ),
            SizeDip {
                width: 420,
                height: 300
            }
        );
    }
}
