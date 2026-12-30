// Clearing open WAL databases is unsafe. Schedule cleanup for the next process,
// before opening the first host-owned database, after the old process exits.
use std::{fs, io, path::Path};
const MARKER: &str = ".reset-noxus-on-restart";
pub(super) fn schedule(data: &Path) -> io::Result<()> {
    fs::create_dir_all(data)?;
    fs::write(data.join(MARKER), b"noxus-reset-1")
}
fn unlink(path: &Path) -> io::Result<()> {
    match fs::remove_file(path) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
        result => result,
    }
}
fn check_directory(path: &Path) -> io::Result<()> {
    if path.is_symlink() {
        return Err(io::Error::other("managed directory is a symlink"));
    }
    Ok(())
}
pub(super) fn apply(data: &Path, cache: &Path) -> io::Result<()> {
    let marker = data.join(MARKER);
    if !marker.try_exists()? || marker.is_symlink() || fs::read(&marker)? != b"noxus-reset-1" {
        return Ok(());
    }
    let ir = data.with_file_name("impulses");
    let logs = data.with_file_name("logs");
    for dir in [data, cache, &ir, &logs] {
        check_directory(dir)?
    }
    for (dir, file) in [
        (data, "noxus.db"),
        (data, "plugins.db"),
        (cache, "cache.db"),
    ] {
        for suffix in ["-shm", "-wal", "-journal", ""] {
            unlink(&dir.join(format!("{file}{suffix}")))?
        }
    }
    if ir.is_dir() {
        for row in fs::read_dir(ir)? {
            let row = row?;
            if row.file_name().to_str().is_some_and(crate::effects::valid) {
                unlink(&row.path())?
            }
        }
    }
    for file in ["noxus.jsonl", "previous.jsonl"] {
        unlink(&logs.join(file))?
    }
    unlink(&marker)
}
#[test]
fn cleanup_is_one_time_and_only_touches_managed_files() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path().join("db");
    fs::create_dir_all(&dir).unwrap();
    for name in [
        "noxus.db",
        "noxus.db-wal",
        "cache.db",
        "plugins.db",
        "music.mp3",
        "export.json",
    ] {
        fs::write(dir.join(name), []).unwrap()
    }
    apply(&dir, &dir).unwrap();
    assert!(dir.join("cache.db").exists());
    schedule(&dir).unwrap();
    apply(&dir, &dir).unwrap();
    assert_eq!(fs::read_dir(&dir).unwrap().count(), 2);
    assert!(dir.join("music.mp3").exists() && dir.join("export.json").exists());
    fs::write(dir.join("noxus.db"), []).unwrap();
    apply(&dir, &dir).unwrap();
    assert!(dir.join("noxus.db").exists());
}
