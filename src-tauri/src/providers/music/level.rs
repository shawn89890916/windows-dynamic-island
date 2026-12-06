//! Live output level and 5-band FFT spectrum for the visualizer.
//!
//! Players don't always render to the default device (Spotify, for one, can
//! pick its own), and the endpoint meter may sit near zero while the app's own
//! session is loud. So we keep reading the peak of every *active* audio session
//! on every active output device (`music://level`), while also running a
//! lightweight WASAPI loopback capture + 512-point radix-2 FFT on the default
//! render endpoint to emit real 5-band spectrum levels (`music://spectrum`).

use std::f32::consts::PI;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use windows::core::{Interface, Result, GUID};
use windows::Win32::Media::Audio::Endpoints::IAudioMeterInformation;
use windows::Win32::Media::Audio::{
    eConsole, eRender, AudioSessionStateActive, IAudioCaptureClient, IAudioClient, IAudioSessionManager2,
    IMMDeviceEnumerator, MMDeviceEnumerator, AUDCLNT_BUFFERFLAGS_SILENT, AUDCLNT_SHAREMODE_SHARED,
    AUDCLNT_STREAMFLAGS_LOOPBACK, DEVICE_STATE_ACTIVE, WAVEFORMATEX,
};
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CLSCTX_ALL, COINIT_MULTITHREADED};

use super::{LEVEL_EVENT, SPECTRUM_EVENT};
use crate::hub::Hub;

const FRAME: Duration = Duration::from_millis(33);
/// Re-scan sessions and retry loopback initialization about once a second.
const RESCAN_EVERY: u32 = 30;
const FFT_SIZE: usize = 512;
const WAVE_FORMAT_PCM: u16 = 1;
const WAVE_FORMAT_IEEE_FLOAT: u16 = 3;
const WAVE_FORMAT_EXTENSIBLE: u16 = 0xFFFE;
const KSDATAFORMAT_SUBTYPE_IEEE_FLOAT: GUID = GUID::from_u128(0x00000003_0000_0010_8000_00aa00389b71);
const KSDATAFORMAT_SUBTYPE_PCM: GUID = GUID::from_u128(0x00000001_0000_0010_8000_00aa00389b71);

pub fn level_loop(hub: Arc<Hub>, playing: Arc<AtomicBool>) {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    }
    let mut meters: Vec<IAudioMeterInformation> = Vec::new();
    let mut loopback: Option<LoopbackCapture> = None;
    let mut tick = 0u32;
    loop {
        if !playing.load(Ordering::Relaxed) {
            meters.clear();
            loopback = None;
            tick = 0;
            std::thread::sleep(Duration::from_millis(250));
            continue;
        }
        if tick.is_multiple_of(RESCAN_EVERY) {
            meters = active_session_meters().unwrap_or_default();
            if loopback.is_none() {
                loopback = LoopbackCapture::start().ok();
            }
        }
        tick = tick.wrapping_add(1);

        let level = meters
            .iter()
            .filter_map(|m| unsafe { m.GetPeakValue() }.ok())
            .fold(0.0f32, f32::max);
        hub.transient(LEVEL_EVENT, level);

        if let Some(cap) = loopback.as_mut() {
            match cap.poll_spectrum() {
                Ok(Some(bands)) => hub.transient(SPECTRUM_EVENT, bands),
                Ok(None) => {}
                Err(_) => loopback = None,
            }
        }

        std::thread::sleep(FRAME);
    }
}

fn active_session_meters() -> Result<Vec<IAudioMeterInformation>> {
    let mut meters = Vec::new();
    unsafe {
        let enumerator: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        let devices = enumerator.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)?;
        for i in 0..devices.GetCount()? {
            let Ok(device) = devices.Item(i) else { continue };
            let Ok(manager) = device.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None) else { continue };
            let Ok(sessions) = manager.GetSessionEnumerator() else { continue };
            for j in 0..sessions.GetCount().unwrap_or(0) {
                let Ok(session) = sessions.GetSession(j) else { continue };
                if session.GetState().ok() != Some(AudioSessionStateActive) {
                    continue;
                }
                if let Ok(meter) = session.cast::<IAudioMeterInformation>() {
                    meters.push(meter);
                }
            }
        }
    }
    Ok(meters)
}

#[derive(Clone, Copy)]
enum SampleKind {
    Float32,
    Pcm16,
}

struct LoopbackCapture {
    client: IAudioClient,
    capture: IAudioCaptureClient,
    channels: usize,
    sample_rate: u32,
    kind: SampleKind,
    ring: [f32; FFT_SIZE],
    cursor: usize,
}

impl Drop for LoopbackCapture {
    fn drop(&mut self) {
        unsafe {
            let _ = self.client.Stop();
        }
    }
}

impl LoopbackCapture {
    fn start() -> Result<Self> {
        unsafe {
            let enumerator: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
            let device = enumerator.GetDefaultAudioEndpoint(eRender, eConsole)?;
            let client: IAudioClient = device.Activate(CLSCTX_ALL, None)?;
            let mix_ptr = client.GetMixFormat()?;
            if mix_ptr.is_null() {
                return Err(windows::core::Error::empty());
            }
            let fmt = *mix_ptr;
            let sample_rate = fmt.nSamplesPerSec.max(8000);
            let channels = (fmt.nChannels as usize).max(1);
            let kind = detect_sample_kind(mix_ptr, &fmt);
            let Some(kind) = kind else {
                CoTaskMemFree(Some(mix_ptr as _));
                return Err(windows::core::Error::empty());
            };

            let init_res = client.Initialize(
                AUDCLNT_SHAREMODE_SHARED,
                AUDCLNT_STREAMFLAGS_LOOPBACK,
                400_000, // 40 ms shared-mode buffer
                0,
                mix_ptr,
                None,
            );
            CoTaskMemFree(Some(mix_ptr as _));
            init_res?;

            let capture: IAudioCaptureClient = client.GetService()?;
            client.Start()?;
            Ok(Self {
                client,
                capture,
                channels,
                sample_rate,
                kind,
                ring: [0.0; FFT_SIZE],
                cursor: 0,
            })
        }
    }

    fn poll_spectrum(&mut self) -> Result<Option<[f32; 5]>> {
        let mut received = false;
        unsafe {
            loop {
                let packet_frames = self.capture.GetNextPacketSize()?;
                if packet_frames == 0 {
                    break;
                }
                let mut data_ptr = std::ptr::null_mut();
                let mut frames = 0u32;
                let mut flags = 0u32;
                self.capture
                    .GetBuffer(&mut data_ptr, &mut frames, &mut flags, None, None)?;
                let silent = (flags & (AUDCLNT_BUFFERFLAGS_SILENT.0 as u32)) != 0 || data_ptr.is_null();
                self.push_frames(data_ptr, frames as usize, silent);
                self.capture.ReleaseBuffer(frames)?;
                received = true;
            }
        }
        if !received {
            return Ok(None);
        }

        let mut ordered = [0.0f32; FFT_SIZE];
        let tail = FFT_SIZE - self.cursor;
        ordered[..tail].copy_from_slice(&self.ring[self.cursor..]);
        ordered[tail..].copy_from_slice(&self.ring[..self.cursor]);
        let bands = compute_5band_spectrum(&ordered, self.sample_rate);
        if bands.iter().any(|&v| v > 0.002) {
            Ok(Some(bands))
        } else {
            Ok(None)
        }
    }

    unsafe fn push_frames(&mut self, data_ptr: *const u8, frames: usize, silent: bool) {
        if silent {
            for _ in 0..frames {
                self.ring[self.cursor] = 0.0;
                self.cursor = (self.cursor + 1) % FFT_SIZE;
            }
            return;
        }
        let inv_ch = 1.0 / (self.channels as f32);
        match self.kind {
            SampleKind::Float32 => {
                let ptr = data_ptr as *const f32;
                for f in 0..frames {
                    let mut sum = 0.0f32;
                    for c in 0..self.channels {
                        let s = unsafe { std::ptr::read_unaligned(ptr.add(f * self.channels + c)) };
                        if s.is_finite() {
                            sum += s;
                        }
                    }
                    self.ring[self.cursor] = (sum * inv_ch).clamp(-1.0, 1.0);
                    self.cursor = (self.cursor + 1) % FFT_SIZE;
                }
            }
            SampleKind::Pcm16 => {
                let ptr = data_ptr as *const i16;
                for f in 0..frames {
                    let mut sum = 0.0f32;
                    for c in 0..self.channels {
                        let s = unsafe { std::ptr::read_unaligned(ptr.add(f * self.channels + c)) };
                        sum += s as f32 / 32768.0;
                    }
                    self.ring[self.cursor] = (sum * inv_ch).clamp(-1.0, 1.0);
                    self.cursor = (self.cursor + 1) % FFT_SIZE;
                }
            }
        }
    }
}

unsafe fn detect_sample_kind(mix_ptr: *const WAVEFORMATEX, fmt: &WAVEFORMATEX) -> Option<SampleKind> {
    match fmt.wFormatTag {
        WAVE_FORMAT_IEEE_FLOAT if fmt.wBitsPerSample == 32 => Some(SampleKind::Float32),
        WAVE_FORMAT_PCM if fmt.wBitsPerSample == 16 => Some(SampleKind::Pcm16),
        WAVE_FORMAT_EXTENSIBLE if fmt.cbSize >= 22 => {
            // In WAVEFORMATEXTENSIBLE, SubFormat GUID sits at byte offset 24.
            let sub = unsafe { std::ptr::read_unaligned((mix_ptr as *const u8).add(24) as *const GUID) };
            if sub == KSDATAFORMAT_SUBTYPE_IEEE_FLOAT && fmt.wBitsPerSample == 32 {
                Some(SampleKind::Float32)
            } else if sub == KSDATAFORMAT_SUBTYPE_PCM && fmt.wBitsPerSample == 16 {
                Some(SampleKind::Pcm16)
            } else {
                None
            }
        }
        _ => None,
    }
}

/// Zero-dependency 512-point radix-2 FFT returning 5 normalized logarithmic bands (0..1).
pub(crate) fn compute_5band_spectrum(samples: &[f32], sample_rate: u32) -> [f32; 5] {
    if samples.is_empty() || sample_rate == 0 {
        return [0.0; 5];
    }
    let mut re = [0.0f32; FFT_SIZE];
    let mut im = [0.0f32; FFT_SIZE];
    let n = samples.len().min(FFT_SIZE);
    let mut energy = 0.0f32;
    for i in 0..n {
        let s = samples[i];
        if s.is_finite() {
            let hann = 0.5 * (1.0 - (2.0 * PI * i as f32 / (FFT_SIZE - 1) as f32).cos());
            re[i] = s * hann;
            energy += s * s;
        }
    }
    if energy < 1e-10 {
        return [0.0; 5];
    }

    fft_radix2(&mut re, &mut im);

    let nyquist = FFT_SIZE / 2;
    let bin_hz = sample_rate as f32 / FFT_SIZE as f32;
    const BAND_EDGES: [(f32, f32); 5] = [
        (40.0, 180.0),
        (180.0, 500.0),
        (500.0, 1500.0),
        (1500.0, 4500.0),
        (4500.0, 14000.0),
    ];
    const BOOST: [f32; 5] = [1.0, 1.15, 1.35, 1.65, 2.0];

    let mut out = [0.0f32; 5];
    for (idx, &(lo_hz, hi_hz)) in BAND_EDGES.iter().enumerate() {
        let lo_bin = ((lo_hz / bin_hz).floor() as usize).clamp(1, nyquist - 1);
        let hi_bin = ((hi_hz / bin_hz).ceil() as usize).clamp(lo_bin + 1, nyquist);
        let mut sum_sq = 0.0f32;
        for b in lo_bin..hi_bin {
            let mag = (re[b] * re[b] + im[b] * im[b]).sqrt() / (FFT_SIZE as f32 * 0.25);
            sum_sq += mag * mag;
        }
        let rms = (sum_sq / (hi_bin - lo_bin) as f32).sqrt() * BOOST[idx];
        out[idx] = ((1.0 + rms * 12.0).ln() / 3.2).clamp(0.0, 1.0);
    }
    out
}

fn fft_radix2(re: &mut [f32; FFT_SIZE], im: &mut [f32; FFT_SIZE]) {
    let mut j = 0usize;
    for i in 1..FFT_SIZE {
        let mut bit = FFT_SIZE >> 1;
        while j & bit != 0 {
            j ^= bit;
            bit >>= 1;
        }
        j ^= bit;
        if i < j {
            re.swap(i, j);
            im.swap(i, j);
        }
    }

    let mut len = 2usize;
    while len <= FFT_SIZE {
        let half = len / 2;
        let angle_step = -2.0 * PI / len as f32;
        for start in (0..FFT_SIZE).step_by(len) {
            for k in 0..half {
                let angle = angle_step * k as f32;
                let wr = angle.cos();
                let wi = angle.sin();
                let u_re = re[start + k];
                let u_im = im[start + k];
                let t_re = wr * re[start + k + half] - wi * im[start + k + half];
                let t_im = wr * im[start + k + half] + wi * re[start + k + half];
                re[start + k] = u_re + t_re;
                im[start + k] = u_im + t_im;
                re[start + k + half] = u_re - t_re;
                im[start + k + half] = u_im - t_im;
            }
        }
        len <<= 1;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn silent_input_returns_zeros() {
        let silence = [0.0f32; FFT_SIZE];
        assert_eq!(compute_5band_spectrum(&silence, 48_000), [0.0; 5]);
    }

    #[test]
    fn separates_low_mid_and_high_sine_waves() {
        let sr = 48_000u32;
        let tone = |hz: f32| -> [f32; FFT_SIZE] {
            std::array::from_fn(|i| 0.5 * (2.0 * PI * hz * i as f32 / sr as f32).sin())
        };
        let low = compute_5band_spectrum(&tone(100.0), sr);
        let mid = compute_5band_spectrum(&tone(1000.0), sr);
        let high = compute_5band_spectrum(&tone(8000.0), sr);

        assert!(low[0] > low[2] && low[0] > low[4], "low={low:?}");
        assert!(mid[2] > mid[0] && mid[2] > mid[4], "mid={mid:?}");
        assert!(high[4] > high[0] && high[4] > high[2], "high={high:?}");
    }
}
