//! Local preview and explicit playlist save share the same immutable PNG.
//! No file paths are accepted at upload time.
use super::*;
use api::playlist_pic_upload as upload;
use base64::{Engine, engine::general_purpose::STANDARD};
use image::{DynamicImage, ImageDecoder, ImageFormat, ImageReader, imageops::FilterType};
use std::{
    fs::File,
    io::{Cursor, Read},
};

const PREFIX: &str = "data:image/png;base64,";
const SIDE: u32 = 400;
const SIZE: &str = "图片尺寸过大或无法读取";
const INVALID: &str = "图片无法读取，请重新选择";
const LENGTH: &str = "封面图片不能为空或超过 8 MB";
const UPLOAD_ERROR: &str = "封面上传失败，请重新选择图片";

pub(super) async fn prepare(path: String) -> Response {
    // An old dialog's decoder may still be exiting during a reopen.
    static WORKER: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(1);
    let permit = WORKER.acquire().await.map_err(|_| INVALID)?;
    crate::storage::background(move || {
        let _permit = permit;
        let file = File::open(path).map_err(|_| "图片读取失败")?;
        let info = file.metadata().map_err(|_| "图片读取失败")?;
        let limit = upload::MAX_PNG_BYTES as u64;
        if !info.is_file() || !(1..=limit).contains(&info.len()) {
            return Err(LENGTH.into());
        }
        let mut data = Vec::with_capacity(info.len() as usize);
        file.take(limit + 1)
            .read_to_end(&mut data)
            .map_err(|_| "图片读取失败")?;
        Ok(Value::String(preview(&data)?))
    })
    .await
}

fn preview(data: &[u8]) -> Result<String, String> {
    if data.is_empty() || data.len() > upload::MAX_PNG_BYTES {
        return Err(LENGTH.into());
    }
    let format = match image::guess_format(data) {
        Ok(f @ (ImageFormat::Jpeg | ImageFormat::Png | ImageFormat::WebP)) => f,
        _ => return Err("请选择 JPG、PNG 或 WebP 图片".into()),
    };
    let mut reader = ImageReader::with_format(Cursor::new(data), format);
    let mut limits = image::Limits::default();
    limits.max_alloc = Some(256 * 1024 * 1024);
    reader.limits(limits);
    let mut decoder = reader.into_decoder().map_err(|_| SIZE)?;
    let (w, h) = decoder.dimensions();
    let side = w.min(h);
    if side == 0 || u64::from(w) * u64::from(h) > 64 * 1024 * 1024 {
        return Err(SIZE.into());
    }
    let orientation = decoder.orientation().map_err(|_| INVALID)?;
    let mut img = DynamicImage::from_decoder(decoder).map_err(|_| INVALID)?;
    img.apply_orientation(orientation);
    let (x, y) = ((img.width() - side) / 2, (img.height() - side) / 2);
    let crop = img.crop_imm(x, y, side, side);
    drop(img);
    let scaled = crop
        .resize_exact(SIDE, SIDE, FilterType::Triangle)
        .into_rgba8();
    let mut png = Cursor::new(Vec::new());
    scaled
        .write_to(&mut png, ImageFormat::Png)
        .map_err(|_| "图片转换失败")?;
    Ok(format!("{PREFIX}{}", STANDARD.encode(png.into_inner())))
}
fn prepared_png(uri: &str) -> Result<Vec<u8>, String> {
    let encoded = uri
        .strip_prefix(PREFIX)
        .filter(|v| v.len() <= 1024 * 1024)
        .ok_or(INVALID)?;
    let bytes = STANDARD.decode(encoded).map_err(|_| INVALID)?;
    if !bytes.starts_with(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR")
        || bytes.len() < 33
        || bytes[16..20] != SIDE.to_be_bytes()
        || bytes[20..24] != SIDE.to_be_bytes()
    {
        return Err(INVALID.into());
    }
    Ok(bytes)
}
fn reference(value: &Value) -> Result<String, String> {
    let file = value["file_name"]
        .as_str()
        .filter(|v| upload::valid_file_name(v))
        .ok_or(UPLOAD_ERROR)?;
    let name = format!("custom/{file}");
    if value["reference"] != name {
        return Err(UPLOAD_ERROR.into());
    }
    Ok(name)
}
fn check<'a>(snapshot: &'a Value, edit: &ListEdit) -> Result<&'a Value, String> {
    if snapshot["owner"] != edit.owner || snapshot["total_revision"] != edit.revision {
        return Err("歌单列表已变化，请重新加载后修改".into());
    }
    let row = snapshot["items"]
        .as_array()
        .and_then(|rows| rows.iter().find(|r| r["cloud_list_id"] == edit.cloud))
        .ok_or("歌单已不存在")?;
    if row["kind"] != "owned"
        || row["editable"] == false
        || row["source_code"] == 2
        || row["deleted"] == true
        || row["dropped"] == true
        || row["default_kind"].as_u64().unwrap_or(0) != 0
        || edit.position < 0
        || row["sort_index"] != edit.position
    {
        return Err("无法确认当前账号的可编辑歌单".into());
    }
    Ok(row)
}
pub(super) async fn save(edit: ListEdit, snapshot: &Value) -> Response {
    let row = check(snapshot, &edit)?;
    let title = edit.title.trim();
    if title.is_empty() {
        return Err("歌单名称不能为空".into());
    }
    let cloud_list_id = number(&edit.cloud)?;
    let total_revision = edit.revision.parse().map_err(|_| "歌单版本无效")?;
    let query = |cover_reference| api::playlist_update::Query {
        cloud_list_id,
        kind: api::playlist_sort::Kind::Owned,
        total_revision,
        sort_index: i64::from(edit.position),
        title: (row["title"] != title).then(|| title.to_string()),
        description: edit.description.clone(),
        tags: edit.tags.clone(),
        cover_reference,
    };
    api::playlist_update::validate(&query(None)).map_err(|_| "歌单修改参数无效")?;
    let cover = if edit.cover.is_empty() {
        None
    } else {
        let png = prepared_png(&edit.cover)?;
        account(&edit.owner)?;
        let value = crate::catalog::direct(Request::PlaylistPicUpload {
            query: upload::Query::from_png(png, edit.date),
        })
        .await?;
        let name = reference(&value)?;
        account(&edit.owner)?;
        check(&library().await?, &edit)?;
        account(&edit.owner)?;
        Some(name)
    };
    // Authentication retries must never trigger a second file upload.
    execute(|identity| {
        same_account(&identity, &edit.owner)?;
        Ok(Request::PlaylistUpdate {
            identity,
            query: query(cover.clone()),
        })
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{GenericImageView, Rgb, RgbImage};
    fn encoded(format: ImageFormat) -> Vec<u8> {
        let img = RgbImage::from_fn(120, 40, |x, _| {
            if (40..80).contains(&x) {
                Rgb([0, 255, 0])
            } else {
                Rgb([255, 0, 0])
            }
        });
        let mut buf = Cursor::new(Vec::new());
        img.write_to(&mut buf, format).unwrap();
        buf.into_inner()
    }
    #[test]
    fn all_formats_produce_the_same_centered_square_for_preview_and_upload() {
        for f in [ImageFormat::Png, ImageFormat::Jpeg, ImageFormat::WebP] {
            let uri = preview(&encoded(f)).unwrap();
            let bytes = prepared_png(&uri).unwrap();
            let out = image::load_from_memory_with_format(&bytes, ImageFormat::Png).unwrap();
            assert_eq!(out.dimensions(), (400, 400));
            for x in [10, 200, 390] {
                assert!(out.get_pixel(x, 200)[1] > 210)
            }
        }
    }
    #[test]
    fn respects_camera_orientation_and_strips_exif() {
        let img = RgbImage::from_fn(48, 48, |_, y| {
            if y < 24 {
                Rgb([255, 0, 0])
            } else {
                Rgb([0, 0, 255])
            }
        });
        let mut buf = Cursor::new(Vec::new());
        img.write_to(&mut buf, ImageFormat::Jpeg).unwrap();
        let mut jpeg = buf.into_inner();
        // APP1 with one little-endian IFD entry, orientation 6 (90° clockwise).
        let app1 = b"\xff\xe1\x00\x22Exif\0\0II\x2a\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0\x06\0\0\0\0\0\0\0";
        jpeg.splice(2..2, app1.iter().copied());
        let png = prepared_png(&preview(&jpeg).unwrap()).unwrap();
        assert!(!png.windows(4).any(|bytes| bytes == b"eXIf"));
        let out = image::load_from_memory(&png).unwrap();
        assert!(out.get_pixel(50, 50)[2] > 210);
        assert!(out.get_pixel(350, 350)[0] > 210);
    }
    #[test]
    fn rejects_invalid_images_dimensions_and_forged_references() {
        assert_eq!(preview(&[]).unwrap_err(), LENGTH);
        assert_eq!(
            preview(&vec![0; upload::MAX_PNG_BYTES + 1]).unwrap_err(),
            LENGTH
        );
        assert!(preview(b"GIF89a").is_err());
        assert!(preview(&encoded(ImageFormat::Png)[..40]).is_err());
        let mut jpeg = encoded(ImageFormat::Jpeg);
        let start = jpeg.windows(2).position(|w| w == [0xff, 0xc0]).unwrap();
        jpeg[start + 5..start + 9].copy_from_slice(&[0x30, 0, 0x30, 0]);
        assert_eq!(preview(&jpeg).unwrap_err(), SIZE);
        assert!(
            prepared_png(&format!(
                "{PREFIX}{}",
                STANDARD.encode(encoded(ImageFormat::Png))
            ))
            .is_err()
        );
        assert!(prepared_png("/tmp/cover.png").is_err());
        assert!(reference(&json!({"file_name":"../a.png","reference":"custom/../a.png"})).is_err());
        assert!(reference(&json!({"file_name":"a.png","reference":"custom/b.png"})).is_err());
        assert_eq!(
            reference(&json!({"file_name":"a.png","reference":"custom/a.png"})).unwrap(),
            "custom/a.png"
        );
    }
    #[test]
    fn requires_matching_editable_row_before_and_after_upload() {
        let edit = ListEdit {
            owner: "8".into(),
            command: "edit".into(),
            cloud: "9007199254740993".into(),
            revision: "9007199254740995".into(),
            position: 2,
            title: "歌单".into(),
            description: String::new(),
            tags: String::new(),
            files: vec![],
            cover: String::new(),
            date: 0,
        };
        let snapshot = json!({"owner":edit.owner,"total_revision":edit.revision,"items":[{"cloud_list_id":edit.cloud,"kind":"owned","sort_index":2}]});
        assert!(check(&snapshot, &edit).is_ok());
        for (key, value) in [
            ("source_code", json!(2)),
            ("sort_index", json!(0)),
            ("editable", json!(false)),
            ("default_kind", json!(1)),
            ("kind", json!("collected")),
            ("dropped", json!(true)),
            ("deleted", json!(true)),
        ] {
            let mut changed = snapshot.clone();
            changed["items"][0][key] = value;
            assert!(check(&changed, &edit).is_err());
        }
        for key in ["owner", "total_revision"] {
            let mut changed = snapshot.clone();
            changed[key] = json!("42");
            assert!(check(&changed, &edit).is_err());
        }
    }
}
