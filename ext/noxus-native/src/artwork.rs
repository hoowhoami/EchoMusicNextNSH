use image::{Rgba, RgbaImage, imageops};
use nsh_core::{
    image::{ImageData, decode_data_uri, loader},
    prelude::*,
};

#[derive(JsObject)]
pub struct ArtworkStyle {
    accent: String,
    background: String,
    aspect: f64,
    inset_x: f64,
    inset_y: f64,
}

// Work on NSH's already authorized, cached image. Never open a second URL
// or read arbitrary file paths on behalf of the renderer.
pub fn inspect(url: &str) -> Option<ArtworkStyle> {
    let image = if url.starts_with("data:image/") && url.len() < 12 * 1024 * 1024 {
        ImageData::new(decode_data_uri(url).ok()?.1)
    } else {
        loader::loader().encoded(&loader::resolve(url, None)?.key())?
    };
    let bytes = image.bytes();
    if bytes.len() > 8 * 1024 * 1024 {
        return None;
    }
    let mut reader = image::ImageReader::new(std::io::Cursor::new(bytes))
        .with_guessed_format()
        .ok()?;
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(4096);
    limits.max_image_height = Some(4096);
    limits.max_alloc = Some(96 * 1024 * 1024);
    reader.limits(limits);
    let rgba = reader.decode().ok()?.into_rgba8();
    Some(analyze(&rgba))
}

fn hsl([r, g, b]: [u8; 3]) -> [f64; 3] {
    let [r, g, b] = [r, g, b].map(|c| f64::from(c) / 255.);
    let hi = r.max(g).max(b);
    let lo = r.min(g).min(b);
    let delta = hi - lo;
    let l = (hi + lo) / 2.;
    if delta == 0. {
        return [0., 0., l];
    }
    let h = if r == hi {
        (g - b) / delta
    } else if g == hi {
        (b - r) / delta + 2.
    } else {
        (r - g) / delta + 4.
    };
    [h.rem_euclid(6.), delta / (1. - (2. * l - 1.).abs()), l]
}
fn rgb(h: f64, s: f64, l: f64) -> [u8; 3] {
    let c = (1. - (2. * l - 1.).abs()) * s;
    let x = c * (1. - (h % 2. - 1.).abs());
    let v = match h as usize {
        0 => [c, x, 0.],
        1 => [x, c, 0.],
        2 => [0., c, x],
        3 => [0., x, c],
        4 => [x, 0., c],
        _ => [c, 0., x],
    };
    v.map(|a| ((a + l - c * 0.5) * 255.).round() as u8)
}
fn hex([r, g, b]: [u8; 3]) -> String {
    format!("#{r:02x}{g:02x}{b:02x}")
}

fn analyze(image: &RgbaImage) -> ArtworkStyle {
    let mut buckets = [[0.; 4]; 18];
    let sample = imageops::resize(image, 64, 64, imageops::FilterType::Triangle);
    for &Rgba([r, g, b, a]) in sample.pixels() {
        let [h, s, l] = hsl([r, g, b]);
        if a < 200 || !(0.15..=0.92).contains(&l) || s < 0.18 {
            continue;
        }
        let weight = s * (1. - (l - 0.5).abs() * 1.2).max(0.15);
        let bucket = &mut buckets[((h * 3.) as usize).min(17)];
        bucket[3] += weight;
        for (dest, channel) in bucket.iter_mut().zip([r, g, b]) {
            *dest += weight * f64::from(channel);
        }
    }
    let [r, g, b, total] = buckets
        .into_iter()
        .reduce(|a, b| if a[3] >= b[3] { a } else { b })
        .unwrap();
    let dominant = if total > 0. {
        [r, g, b].map(|c| (c / total).round() as u8)
    } else {
        [0, 113, 227]
    };
    let [h, s, l] = hsl(dominant);
    let accent = rgb(h, s.clamp(0.45, 0.85), l.clamp(0.55, 0.72));
    let [h, s, l] = hsl(accent);
    let background = if total > 0. {
        hex(rgb(h, (s * 0.8).min(0.6), (l * 0.45).clamp(0.12, 0.22)))
    } else {
        "#1a1d22".into()
    };
    let (x, y) = margins(image);
    ArtworkStyle {
        accent: hex(accent),
        background,
        aspect: image.width() as f64 / image.height() as f64,
        inset_x: x as f64 / image.width() as f64,
        inset_y: y as f64 / image.height() as f64,
    }
}

fn distance(a: &Rgba<u8>, b: &Rgba<u8>) -> u32 {
    (0..3).map(|i| u32::from(a[i].abs_diff(b[i]))).sum()
}
fn band(image: &RgbaImage, xs: &[u32], bottom: bool) -> u32 {
    let h = image.height();
    let p = |x, y| image.get_pixel(x, if bottom { h - 1 - y } else { y });
    let n = xs.len() as u32;
    let limit = h * 30 / 100;
    let mut edge = 1;
    while edge <= limit {
        let (mut sum, mut changed, mut subtle, mut run, mut stroke) = (0, 0, 0, 0, false);
        for &x in xs {
            if p(x, edge)[3] < 245 {
                return 0;
            }
            let d = distance(p(x, 0), p(x, edge));
            sum += d;
            changed += u32::from(d > 66);
            subtle += u32::from(d > 18);
            run = if d > 132 { run + 1 } else { 0 };
            stroke |= run >= 2;
        }
        if stroke || sum > 24 * n || subtle * 5 > 4 * n || changed * 100 > n {
            break;
        }
        edge += 1;
    }
    if edge > limit || edge < 3.max((h * 8).div_ceil(1000)) {
        return 0;
    }
    let mut wide = 0;
    for y in edge..edge + 8 {
        let (mut changed, mut subtle) = (0, 0);
        for &x in xs {
            let d = distance(p(x, 0), p(x, y));
            changed += u32::from(d > 60);
            subtle += u32::from(d > 18);
        }
        wide += u32::from(changed * 100 >= 54 * n || subtle * 5 >= 4 * n);
    }
    if wide < 6 {
        return 0;
    }
    if edge < limit
        && xs.iter().all(|&x| distance(p(x, 0), p(x, edge)) < 60)
        && xs
            .iter()
            .map(|&x| distance(p(x, edge), p(x, edge + 1)))
            .sum::<u32>()
            >= 72 * n
    {
        edge += 1;
    }
    if xs
        .iter()
        .filter(|&&x| distance(p(x, edge), p(x, edge - 1)) > 15)
        .count() as u32
        * 100
        >= 45 * n
    {
        edge
    } else {
        0
    }
}
fn frame(image: &RgbaImage) -> u32 {
    let (w, h) = image.dimensions();
    let n = w.min(h).min(256);
    let mut first = None;
    for d in 0..=w.min(h) * 6 / 100 {
        let mut changed = [0; 4];
        for i in 0..n {
            let sample = |len| d + (2 * i + 1) * (len - 2 * d) / (2 * n);
            let (x, y) = (sample(w), sample(h));
            for (count, point) in
                changed
                    .iter_mut()
                    .zip([(x, d), (x, h - 1 - d), (d, y), (w - 1 - d, y)])
            {
                let px = &image[point];
                if px[3] < 245 {
                    return 0;
                }
                let diff = distance(px, &image[(0, 0)]);
                if diff > 66 {
                    first.get_or_insert(d);
                }
                *count += u32::from(diff > 60);
            }
        }
        if first.is_some_and(|start| d - start > 2) {
            return 0;
        }
        if changed.iter().all(|&count| count * 100 >= 45 * n) {
            return if d >= 3 { d } else { 0 };
        }
    }
    0
}
// Preserve asymmetric bands, lettering, translucent edges and flat designs.
fn margins(image: &RgbaImage) -> (u32, u32) {
    let (w, h) = image.dimensions();
    if w.min(h) < 32 {
        return (0, 0);
    }
    let n = w.min(512);
    let xs: Vec<_> = (0..n).map(|i| (2 * i + 1) * w / (2 * n)).collect();
    let p = |x, y| image.get_pixel(x, y);
    let mut noise = 0;
    let mut mismatch = 0;
    for (i, &x) in xs.iter().enumerate() {
        if p(x, 0)[3] < 245 || p(x, h - 1)[3] < 245 {
            return (0, 0);
        }
        mismatch += distance(p(x, 0), p(x, h - 1));
        if i > 0 {
            for y in [0, h - 1] {
                noise += distance(p(x, y), p(xs[i - 1], y));
            }
        }
    }
    if mismatch > 36 * n || noise > 18 * n {
        return (0, 0);
    }
    let framed = [0, w - 1]
        .iter()
        .all(|&x| (0..h).filter(|&y| distance(p(x, 0), p(x, y)) < 45).count() as u32 * 10 > 9 * h);
    let top = if framed {
        frame(image)
    } else {
        band(image, &xs, false)
    };
    if top == 0 {
        return (0, 0);
    }
    let bottom = if framed { top } else { band(image, &xs, true) };
    let m = top.min(bottom);
    if m == 0 || top.abs_diff(bottom) * 100 > 200.max(m * 12) {
        return (0, 0);
    }
    let details = (1..=12)
        .filter(|j| {
            let y = top + (h - top - bottom) * j / 13;
            xs.iter()
                .skip(8)
                .zip(&xs)
                .map(|(&a, &b)| distance(p(a, y), p(b, y)))
                .sum::<u32>()
                > (n - 8) * 12
        })
        .count();
    if details >= 3 {
        (if framed { m } else { 0 }, m)
    } else {
        (0, 0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cover_color_filters_and_normalizes() {
        let mut pic = RgbaImage::from_pixel(64, 64, Rgba([190, 190, 190, 255]));
        pic.put_pixel(1, 2, Rgba([0, 255, 0, 180]));
        assert_eq!(analyze(&pic).background, "#1a1d22");
        pic.put_pixel(1, 1, Rgba([255, 0, 0, 255]));
        let result = analyze(&pic);
        assert_eq!(result.accent, "#ee2b2b");
        assert_eq!(result.background, "#5a1616");
    }
    #[test]
    fn only_trim_symmetric_blank_regions() {
        let art = |top: u32, bottom: u32, side: u32| {
            RgbaImage::from_fn(200, 200, |x, y| {
                if y < top || y >= 200 - bottom || x < side || x >= 200 - side {
                    Rgba([0, 0, 0, 255])
                } else {
                    Rgba([(x * 7) as u8, 120, 160, 255])
                }
            })
        };
        assert_eq!(margins(&art(20, 21, 0)), (0, 20));
        assert_eq!(margins(&art(20, 30, 0)), (0, 0));
        assert_eq!(margins(&art(7, 7, 7)), (7, 7));
        assert_eq!(margins(&art(20, 20, 20)), (0, 0));
    }
}
