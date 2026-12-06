//! Passive BLE advertisement listener for TWS split-battery telemetry
//! (AirPods / Beats via Apple Continuity manufacturer data, Company ID 0x004C).

use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use windows::Devices::Bluetooth::Advertisement::{
    BluetoothLEAdvertisementReceivedEventArgs, BluetoothLEAdvertisementWatcher, BluetoothLEScanningMode,
};
use windows::Foundation::TypedEventHandler;
use windows::Storage::Streams::DataReader;

const APPLE_COMPANY_ID: u16 = 0x004C;
const CONTINUITY_PROXIMITY_PAIRING: u8 = 0x07;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TwsBattery {
    pub model: &'static str,
    pub left: Option<u8>,
    pub right: Option<u8>,
    pub case: Option<u8>,
    pub left_charging: bool,
    pub right_charging: bool,
    pub case_charging: bool,
}

impl TwsBattery {
    /// Representative percentage for the circular battery gauge.
    pub fn summary_pct(&self) -> Option<u8> {
        match (self.left, self.right) {
            (Some(l), Some(r)) => Some(l.min(r)),
            (Some(l), None) => Some(l),
            (None, Some(r)) => Some(r),
            (None, None) => self.case,
        }
    }

    pub fn any_charging(&self) -> bool {
        self.left_charging || self.right_charging || self.case_charging
    }
}

/// Shared cache updated passively by the BLE advertisement watcher.
#[derive(Clone, Default)]
pub struct BleBatteryCache {
    inner: Arc<Mutex<Option<(TwsBattery, Instant)>>>,
    _watcher: Option<Arc<WatcherGuard>>,
}

struct WatcherGuard(BluetoothLEAdvertisementWatcher);

impl Drop for WatcherGuard {
    fn drop(&mut self) {
        let _ = self.0.Stop();
    }
}

impl BleBatteryCache {
    pub fn latest(&self, max_age: Duration) -> Option<TwsBattery> {
        let guard = self.inner.lock().ok()?;
        let (tws, ts) = guard.as_ref()?;
        (ts.elapsed() <= max_age).then(|| tws.clone())
    }
}

/// Starts a passive BLE watcher. Silently degrades when no Bluetooth adapter is present.
pub fn start_watcher() -> BleBatteryCache {
    let inner = Arc::new(Mutex::new(None));
    let cache = BleBatteryCache { inner: inner.clone(), _watcher: None };

    let Ok(watcher) = BluetoothLEAdvertisementWatcher::new() else {
        return cache;
    };
    if watcher.SetScanningMode(BluetoothLEScanningMode::Passive).is_err() {
        return cache;
    }

    let target = inner.clone();
    let handler = TypedEventHandler::<BluetoothLEAdvertisementWatcher, BluetoothLEAdvertisementReceivedEventArgs>::new(
        move |_sender, args| {
            let Some(args) = args.as_ref() else { return Ok(()) };
            let Ok(adv) = args.Advertisement() else { return Ok(()) };
            let Ok(list) = adv.ManufacturerData() else { return Ok(()) };
            let Ok(count) = list.Size() else { return Ok(()) };
            for i in 0..count {
                let Ok(item) = list.GetAt(i) else { continue };
                if item.CompanyId().ok() != Some(APPLE_COMPANY_ID) {
                    continue;
                }
                let Ok(buf) = item.Data() else { continue };
                let Ok(len) = buf.Length() else { continue };
                if len < 16 {
                    continue;
                }
                let Ok(reader) = DataReader::FromBuffer(&buf) else { continue };
                let mut bytes = vec![0u8; len as usize];
                if reader.ReadBytes(&mut bytes).is_err() {
                    continue;
                }
                if let Some(tws) = parse_apple_continuity_battery(&bytes) {
                    if let Ok(mut guard) = target.lock() {
                        *guard = Some((tws, Instant::now()));
                    }
                    break;
                }
            }
            Ok(())
        },
    );

    if watcher.Received(&handler).is_err() || watcher.Start().is_err() {
        log::debug!("ble_battery: passive watcher unavailable");
        return cache;
    }

    BleBatteryCache {
        inner,
        _watcher: Some(Arc::new(WatcherGuard(watcher))),
    }
}

/// Parses Apple Continuity Proximity Pairing (0x07) manufacturer payload.
pub fn parse_apple_continuity_battery(data: &[u8]) -> Option<TwsBattery> {
    if data.len() < 16 || data[0] != CONTINUITY_PROXIMITY_PAIRING {
        return None;
    }
    let payload_len = data[1] as usize;
    if payload_len < 14 || payload_len + 2 > data.len() {
        return None;
    }

    let model_id = u16::from_be_bytes([data[3], data[4]]);
    let model = match model_id {
        0x0220 => "AirPods",
        0x0F20 => "AirPods 2",
        0x1320 => "AirPods 3",
        0x1920 | 0x1B20 => "AirPods 4",
        0x0E20 => "AirPods Pro",
        0x1420 | 0x2420 => "AirPods Pro 2",
        0x0A20 => "AirPods Max",
        0x0B20 => "Powerbeats Pro",
        0x1220 => "Beats Fit Pro",
        0x1120 => "Beats Studio Buds",
        _ => "AirPods",
    };

    // Bit 5 indicates left/right bud orientation in bytes 6 and 7.
    let flipped = (data[5] & 0x20) == 0;
    let nibble_to_pct = |n: u8| -> Option<u8> { (n <= 10).then(|| (n * 10).min(100)) };

    let pod_a = nibble_to_pct((data[6] >> 4) & 0x0F);
    let pod_b = nibble_to_pct(data[6] & 0x0F);
    let case = nibble_to_pct(data[7] & 0x0F);
    let charge = (data[7] >> 4) & 0x0F;

    let (left, right, left_charging, right_charging) = if flipped {
        (pod_b, pod_a, (charge & 0x02) != 0, (charge & 0x01) != 0)
    } else {
        (pod_a, pod_b, (charge & 0x01) != 0, (charge & 0x02) != 0)
    };
    let case_charging = (charge & 0x04) != 0;

    if left.is_none() && right.is_none() && case.is_none() {
        return None;
    }

    Some(TwsBattery {
        model,
        left,
        right,
        case,
        left_charging,
        right_charging,
        case_charging,
    })
}

/// Formats localized split battery subtitle (e.g. "左 80% · 右 90% · 充电盒 60%").
pub fn format_tws_subtitle(tws: &TwsBattery, left_label: &str, right_label: &str, case_label: &str) -> Option<String> {
    let mut parts = Vec::with_capacity(3);
    let push = |out: &mut Vec<String>, label: &str, pct: Option<u8>, charging: bool| {
        if let Some(p) = pct {
            let bolt = if charging { "⚡" } else { "" };
            out.push(format!("{label} {p}%{bolt}"));
        }
    };
    push(&mut parts, left_label, tws.left, tws.left_charging);
    push(&mut parts, right_label, tws.right, tws.right_charging);
    push(&mut parts, case_label, tws.case, tws.case_charging);
    (!parts.is_empty()).then(|| parts.join(" · "))
}

pub fn looks_like_apple_audio(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.contains("airpods") || lower.contains("beats") || lower.contains("apple")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn packet(model_hi: u8, model_lo: u8, status: u8, pods: u8, case_charge: u8) -> Vec<u8> {
        let mut v = vec![0x07, 0x19, 0x01, model_hi, model_lo, status, pods, case_charge];
        v.resize(27, 0);
        v
    }

    #[test]
    fn parses_airpods_pro_normal_and_flipped() {
        // Normal (bit 5 set): pod_a=left=80% (8), pod_b=right=90% (9), case=60% (6), right+case charging (0b110 = 6)
        let normal = packet(0x14, 0x20, 0x20, 0x89, 0x66);
        let tws = parse_apple_continuity_battery(&normal).unwrap();
        assert_eq!(tws.model, "AirPods Pro 2");
        assert_eq!(tws.left, Some(80));
        assert_eq!(tws.right, Some(90));
        assert_eq!(tws.case, Some(60));
        assert!(!tws.left_charging);
        assert!(tws.right_charging);
        assert!(tws.case_charging);
        assert_eq!(tws.summary_pct(), Some(80));
        assert!(tws.any_charging());

        // Flipped (bit 5 clear): pod_b -> left=90%, pod_a -> right=80%
        let flipped = packet(0x0E, 0x20, 0x00, 0x89, 0x16);
        let tws_f = parse_apple_continuity_battery(&flipped).unwrap();
        assert_eq!(tws_f.model, "AirPods Pro");
        assert_eq!(tws_f.left, Some(90));
        assert_eq!(tws_f.right, Some(80));
        assert!(!tws_f.left_charging);
        assert!(tws_f.right_charging);
    }

    #[test]
    fn handles_missing_bud_and_rejects_invalid_packets() {
        // pod_a=100% (10=0xA), pod_b=missing (0xF), case=missing (0xF)
        let single = packet(0x02, 0x20, 0x20, 0xAF, 0x0F);
        let tws = parse_apple_continuity_battery(&single).unwrap();
        assert_eq!(tws.left, Some(100));
        assert_eq!(tws.right, None);
        assert_eq!(tws.case, None);
        assert_eq!(tws.summary_pct(), Some(100));

        // All invalid nibbles -> None
        assert!(parse_apple_continuity_battery(&packet(0x02, 0x20, 0x20, 0xFF, 0x0F)).is_none());
        // Short or wrong header -> None
        assert!(parse_apple_continuity_battery(&[0x07, 0x19, 0x01]).is_none());
        assert!(parse_apple_continuity_battery(&[0x10; 18]).is_none());
    }

    #[test]
    fn formats_split_subtitle() {
        let tws = TwsBattery {
            model: "AirPods Pro 2",
            left: Some(80),
            right: Some(90),
            case: Some(60),
            left_charging: false,
            right_charging: true,
            case_charging: false,
        };
        assert_eq!(
            format_tws_subtitle(&tws, "左", "右", "充电盒").as_deref(),
            Some("左 80% · 右 90%⚡ · 充电盒 60%")
        );
    }
}
