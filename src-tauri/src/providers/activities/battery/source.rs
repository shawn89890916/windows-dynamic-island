//! Shared Windows battery sample. The host owns scheduling and presentation.
use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};

fn sample() -> Option<SYSTEM_POWER_STATUS> {
    let mut status = SYSTEM_POWER_STATUS::default();
    unsafe { GetSystemPowerStatus(&mut status).ok()? };
    Some(status)
}

pub fn present() -> bool {
    // Preserve the settings fallback when the power service is unavailable.
    sample().is_none_or(|status| status.BatteryFlag & 128 == 0)
}

pub(crate) fn read() -> Option<(bool, u8)> {
    decode(sample()?)
}

fn decode(status: SYSTEM_POWER_STATUS) -> Option<(bool, u8)> {
    if status.BatteryFlag & 128 != 0 || status.BatteryLifePercent > 100 {
        return None;
    }
    Some((status.ACLineStatus == 1, status.BatteryLifePercent))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn absent_and_unknown_are_distinct_from_empty() {
        let status = |flags, percent, ac| SYSTEM_POWER_STATUS {
            BatteryFlag: flags,
            BatteryLifePercent: percent,
            ACLineStatus: ac,
            ..Default::default()
        };
        assert_eq!(decode(status(128, 50, 1)), None);
        assert_eq!(decode(status(0, 255, 0)), None);
        assert_eq!(decode(status(0, 0, 0)), Some((false, 0)));
        assert_eq!(decode(status(0, 100, 1)), Some((true, 100)));
    }
}
