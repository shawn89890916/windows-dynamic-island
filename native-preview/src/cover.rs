//! Decode on the SMTC worker, never on the window thread.
use windows::{
    Graphics::Imaging::*, Storage::Streams::IRandomAccessStreamReference, Win32::Graphics::Gdi::*,
};

#[derive(Debug, PartialEq)]
pub struct Cover {
    width: i32,
    height: i32,
    pixels: Vec<u8>,
}

fn scaled(w: u32, h: u32, max: u32) -> Option<(u32, u32)> {
    if w == 0 || h == 0 || max == 0 {
        return None;
    }
    let d = w.max(h);
    let scale =
        |v: u32| ((u64::from(v) * u64::from(max) + u64::from(d / 2)) / u64::from(d)).max(1) as u32;
    Some((scale(w), scale(h)))
}

pub fn load(reference: IRandomAccessStreamReference) -> Option<Cover> {
    let stream = reference.OpenReadAsync().ok()?.join().ok()?;
    if !(1..=8 * 1024 * 1024).contains(&stream.Size().ok()?) {
        return None;
    }
    let decoder = BitmapDecoder::CreateAsync(&stream).ok()?.join().ok()?;
    let (w, h) = (
        decoder.OrientedPixelWidth().ok()?,
        decoder.OrientedPixelHeight().ok()?,
    );
    if u64::from(w) * u64::from(h) > 16_777_216 || w.max(h) > 16384 {
        return None;
    }
    let (width, height) = scaled(w, h, w.max(h).min(256))?;
    let transform = BitmapTransform::new().ok()?;
    let swapped = decoder.PixelWidth().ok()? != w;
    transform
        .SetScaledWidth(if swapped { height } else { width })
        .ok()?;
    transform
        .SetScaledHeight(if swapped { width } else { height })
        .ok()?;
    let mut pixels = decoder
        .GetPixelDataTransformedAsync(
            BitmapPixelFormat::Bgra8,
            BitmapAlphaMode::Premultiplied,
            &transform,
            ExifOrientationMode::RespectExifOrientation,
            ColorManagementMode::DoNotColorManage,
        )
        .ok()?
        .join()
        .ok()?
        .DetachPixelData()
        .ok()?;
    if pixels.len() != (width * height * 4) as usize {
        return None;
    }
    // Reserve the host's transparent color key even for saturated artwork.
    for px in pixels.as_chunks_mut::<4>().0 {
        if px[..3] == [255, 0, 255] {
            px[0] = 254;
        }
    }
    Some(Cover {
        width: width as i32,
        height: height as i32,
        pixels: pixels.to_vec(),
    })
}
impl Cover {
    pub fn draw(&self, dc: HDC, x: i32, mid: i32, size: i32) {
        let Some((w, h)) = scaled(self.width as u32, self.height as u32, size.max(0) as u32) else {
            return;
        };
        let (w, h) = (w as i32, h as i32);
        let (left, top) = (x + (size - w) / 2, mid - h / 2);
        let info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: self.width,
                biHeight: -self.height,
                biPlanes: 1,
                biBitCount: 32,
                ..Default::default()
            },
            ..Default::default()
        };
        unsafe {
            let saved = SaveDC(dc);
            if saved == 0 {
                return;
            }
            let radius = (w.min(h) / 3).max(1);
            let clip = CreateRoundRectRgn(left, top, left + w + 1, top + h + 1, radius, radius);
            if !clip.is_invalid() {
                ExtSelectClipRgn(dc, Some(clip), RGN_AND);
                let _ = DeleteObject(clip.into());
            }
            SetStretchBltMode(dc, HALFTONE);
            let _ = SetBrushOrgEx(dc, 0, 0, None);
            StretchDIBits(
                dc,
                left,
                top,
                w,
                h,
                0,
                0,
                self.width,
                self.height,
                Some(self.pixels.as_ptr().cast()),
                &info,
                DIB_RGB_COLORS,
                SRCCOPY,
            );
            let _ = RestoreDC(dc, saved);
        }
    }
}
#[test]
fn fit_preserves_aspect() {
    assert_eq!(scaled(1024, 512, 256), Some((256, 128)));
    assert_eq!(scaled(100, 200, 51), Some((26, 51)));
    assert_eq!(scaled(0, 100, 50), None);
}

#[cfg(test)]
pub fn sample() -> windows::core::Result<windows::Storage::Streams::RandomAccessStreamReference> {
    use windows::Storage::Streams::{DataWriter, InMemoryRandomAccessStream};
    let stream = InMemoryRandomAccessStream::new()?;
    let writer = DataWriter::CreateDataWriter(&stream)?;
    // Two 24-bit pixels with a padded row, no external files.
    let mut bmp = [0u8; 62];
    bmp[..2].copy_from_slice(b"BM");
    bmp[2] = 62;
    bmp[10] = 54;
    bmp[14] = 40;
    bmp[18] = 2;
    bmp[22] = 1;
    bmp[26] = 1;
    bmp[28] = 24;
    bmp[34] = 8;
    bmp[54..60].copy_from_slice(&[255, 0, 255, 1, 2, 3]);
    writer.WriteBytes(&bmp)?;
    writer.StoreAsync()?.join()?;
    writer.DetachStream()?;
    stream.Seek(0)?;
    windows::Storage::Streams::RandomAccessStreamReference::CreateFromStream(&stream)
}

#[test]
fn decode_real_bmp() -> windows::core::Result<()> {
    let _apt = crate::media::Apartment::init();
    let image = load(windows::core::Interface::cast(&sample()?)?).unwrap();
    assert_eq!((image.width, image.height), (2, 1));
    assert_eq!(&image.pixels[..3], &[254, 0, 255]);
    assert_eq!(&image.pixels[4..7], &[1, 2, 3]);
    Ok(())
}
