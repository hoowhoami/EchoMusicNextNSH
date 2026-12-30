//! A transient ordered snapshot shared by every destination of one Add To dialog.
//! TEMP is file-backed. Neither navigation nor an earlier append to the source
//! queue can change the rows used by later targets or a partial retry.
use super::*;
use echo_api::module::playlist_tracks_add::Track;
use std::collections::{HashMap, HashSet};

pub(super) fn stage(
    c: &Connection,
    token: &str,
    feed: impl FnOnce(&mut dyn FnMut(&Value) -> Sql<()>) -> Sql<()>,
) -> Sql<QueueState> {
    c.execute_batch("CREATE TEMP TABLE IF NOT EXISTS prepared_songs(token TEXT, slot INTEGER, track TEXT NOT NULL, PRIMARY KEY(token,slot)) WITHOUT ROWID;
        CREATE TEMP TABLE IF NOT EXISTS prepared_targets(token TEXT,owner TEXT,cloud TEXT,PRIMARY KEY(token,owner,cloud)) WITHOUT ROWID;")?;
    let mut put = c.prepare_cached("INSERT INTO prepared_songs VALUES(?,?,?)")?;
    let mut n = 0u32;
    feed(&mut |t| {
        if string(t, "key").is_empty() {
            return Ok(());
        }
        put.execute(params![token, n, t.to_string()])?;
        n += 1;
        Ok(())
    })?;
    state(c, n)
}
pub(crate) fn discard(c: &Connection, token: &str) -> Sql<()> {
    c.execute("DELETE FROM prepared_targets WHERE token=?", [token])?;
    c.execute("DELETE FROM prepared_songs WHERE token=?", [token])?;
    Ok(())
}
// Reuse the verified directory for all 300-song chunks of the same operation.
// Session identity is checked again on every request, including challenge retries.
pub(crate) fn known_target(c: &Connection, token: &str, owner: &str, cloud: &str) -> Sql<bool> {
    c.query_row(
        "SELECT EXISTS(SELECT 1 FROM prepared_targets WHERE token=? AND owner=? AND cloud=?)",
        params![token, owner, cloud],
        |r| r.get(0),
    )
}
pub(crate) fn remember_targets(
    c: &Connection,
    token: &str,
    owner: &str,
    clouds: &[String],
) -> Sql<()> {
    let mut insert = c.prepare_cached("INSERT OR IGNORE INTO prepared_targets VALUES(?,?,?)")?;
    for cloud in clouds {
        insert.execute(params![token, owner, cloud])?;
    }
    Ok(())
}
fn visit(
    c: &Connection,
    token: &str,
    slots: &[u32],
    mut emit: impl FnMut(&Value) -> Sql<()>,
) -> Sql<()> {
    let mut decode =
        |s: String| emit(&serde_json::from_str(&s).map_err(|_| rusqlite::Error::InvalidQuery)?);
    if slots.is_empty() {
        let mut stmt =
            c.prepare_cached("SELECT track FROM prepared_songs WHERE token=? ORDER BY slot")?;
        let mut rows = stmt.query([token])?;
        let mut found = false;
        while let Some(row) = rows.next()? {
            decode(row.get(0)?)?;
            found = true;
        }
        if !found {
            return Err(rusqlite::Error::QueryReturnedNoRows);
        }
    } else {
        let mut stmt =
            c.prepare_cached("SELECT track FROM prepared_songs WHERE token=? AND slot=?")?;
        for slot in slots {
            decode(stmt.query_row(params![token, slot], |r| r.get(0))?)?;
        }
    }
    Ok(())
}
pub(crate) fn inputs(c: &Connection, token: &str, slots: &[u32]) -> Sql<Vec<Track>> {
    if slots.is_empty() || slots.len() > 300 {
        return Err(rusqlite::Error::InvalidQuery);
    }
    let mut tracks = Vec::with_capacity(slots.len());
    visit(c, token, slots, |t| {
        let id = |k: &str| {
            t[k].as_str()
                .and_then(|s| s.parse::<u64>().ok())
                .or_else(|| t[k].as_u64().filter(|n| *n <= 9_007_199_254_740_991))
        };
        tracks.push(Track {
            title: string(t, "title").to_owned(),
            hash: string(t, "hash").trim().to_owned(),
            album_id: id("albumKey").or_else(|| id("albumId")).unwrap_or(0),
            song_id: if t["versionId"].is_string() {
                id("versionId")
            } else if t["cloud"] == true {
                None
            } else {
                id("id")
            }
            .unwrap_or(0),
        });
        Ok(())
    })?;
    Ok(tracks)
}

pub(crate) fn apply(
    c: &Connection,
    token: &str,
    target: &QueueTarget,
    slots: &[u32],
) -> Sql<QueueState> {
    match target.destination.as_str() {
        "next" | "pending" => schedule_many(c, token, target.destination == "next"),
        "named" | "favorites" => transfer(c, target, |emit| visit(c, token, slots, emit)),
        _ => Err(rusqlite::Error::InvalidQuery),
    }
}

// Reorder once instead of shifting every subsequent ordinal for each song.
// Hold only row keys and priorities, never the whole playlist's payloads.
fn schedule_many(c: &Connection, token: &str, first: bool) -> Sql<QueueState> {
    let source = active(c)?;
    let list = shelf(&source);
    let mut by_key = HashMap::new();
    let mut by_hash = HashMap::new();
    let mut by_path = HashMap::new();
    let mut rows = Vec::new();
    let mut current = None;
    let at = cursor(c, &source)?;
    let mut stmt=c.prepare_cached("SELECT id,item_key,hash,path,priority,ordinal FROM music_rows WHERE shelf=? ORDER BY ordinal")?;
    let mut existing = stmt.query([&list])?;
    while let Some(row) = existing.next()? {
        let id = row.get::<_, i64>(0)?;
        by_key.insert(row.get::<_, String>(1)?, id);
        for (map, i) in [(&mut by_hash, 2), (&mut by_path, 3)] {
            let key: String = row.get(i)?;
            if !key.is_empty() {
                map.entry(key).or_insert(id);
            }
        }
        if row.get::<_, i64>(5)? == at {
            current = Some(id);
        }
        rows.push((id, row.get::<_, Option<i64>>(4)?));
    }
    drop(existing);
    let mut seen = HashSet::new();
    let mut block = Vec::new();
    let mut end = rows.len() as i64;
    visit(c, token, &[], |t| {
        let key = string(t, "key");
        let hash = string(t, "hash").to_lowercase();
        let path = string(t, "path");
        let id = if let Some(id) = by_key
            .get(key)
            .or_else(|| by_path.get(path))
            .or_else(|| by_hash.get(&hash))
        {
            *id
        } else {
            let id = insert(c, &list, end, t)?.ok_or(rusqlite::Error::InvalidQuery)?;
            end += 1;
            by_key.insert(key.to_string(), id);
            if !hash.is_empty() {
                by_hash.insert(hash, id);
            }
            if !path.is_empty() {
                by_path.insert(path.to_string(), id);
            }
            id
        };
        if Some(id) != current && seen.insert(id) {
            block.push(id);
        }
        Ok(())
    })?;
    if block.is_empty() {
        return state(c, 0);
    }
    let added = block.len() as u32;
    rows.retain(|(id, _)| !seen.contains(id));
    if current.is_none() {
        current = Some(block.remove(0));
        rows.push((current.unwrap(), None));
    }
    let pos = rows
        .iter()
        .position(|(id, _)| Some(*id) == current)
        .ok_or(rusqlite::Error::InvalidQuery)?;
    let mut dest = pos + 1;
    if !first {
        while dest < rows.len() && rows[dest].1.is_some() {
            dest += 1
        }
    }
    rows.splice(dest..dest, block.into_iter().map(|id| (id, Some(0))));
    let mut update=c.prepare_cached("UPDATE music_rows SET ordinal=?1,priority=?2 WHERE id=?3 AND (ordinal<>?1 OR priority IS NOT ?2)")?;
    for (i, (id, priority)) in rows.into_iter().enumerate() {
        update.execute(params![i, priority.map(|_| i), id])?;
    }
    choose(c, &source, pos as i64, true)?;
    touch(c, &list)?;
    state(c, added)
}
