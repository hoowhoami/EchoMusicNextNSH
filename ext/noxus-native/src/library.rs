//! Durable local music collections. Payloads live separately so order changes,
//! membership checks, counts and history ticks never read or rewrite a track.
use crate::storage::{background, run};
use nsh_core::prelude::*;
use rusqlite::{Connection, OptionalExtension, Result as Sql, params};
use serde_json::{Value, json};

#[cfg(debug_assertions)]
pub mod fixtures;
pub mod queues;
#[cfg(test)]
mod tests;
mod views;

// The generation belongs to the collection, not to a particular page. A
// pending window or a destructive selection must not target a new ordering.
pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS music_lists(
    shelf TEXT PRIMARY KEY, generation INTEGER NOT NULL
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS music_rows(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    shelf TEXT NOT NULL, ordinal INTEGER NOT NULL,
    item_key TEXT NOT NULL, identity TEXT NOT NULL,
    title TEXT NOT NULL, artist TEXT NOT NULL, album TEXT NOT NULL, terms TEXT NOT NULL,
    duration REAL NOT NULL, hash TEXT NOT NULL, path TEXT NOT NULL,
    priority INTEGER, plays INTEGER NOT NULL DEFAULT 0, played INTEGER NOT NULL DEFAULT 0,
    listened INTEGER NOT NULL DEFAULT 0,
    UNIQUE(shelf, item_key)
);
CREATE INDEX IF NOT EXISTS music_order ON music_rows(shelf,ordinal);
CREATE INDEX IF NOT EXISTS music_match ON music_rows(shelf,identity);
CREATE INDEX IF NOT EXISTS music_pending ON music_rows(shelf,priority) WHERE priority IS NOT NULL;
CREATE TABLE IF NOT EXISTS music_payload(
    id INTEGER PRIMARY KEY REFERENCES music_rows(id) ON DELETE CASCADE,
    track TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS music_queues(
    source TEXT PRIMARY KEY, title TEXT NOT NULL, created INTEGER NOT NULL, used INTEGER NOT NULL,
    cursor INTEGER NOT NULL DEFAULT 0, seconds REAL NOT NULL DEFAULT 0
);
CREATE TEMP TABLE IF NOT EXISTS projection_spec(
    shelf TEXT, generation INTEGER, needle TEXT, sort INTEGER, length INTEGER
);
CREATE TEMP TABLE IF NOT EXISTS projection(n INTEGER PRIMARY KEY, id INTEGER NOT NULL);
CREATE TEMP TABLE IF NOT EXISTS shuffle_played(id INTEGER PRIMARY KEY);
CREATE TEMP TABLE IF NOT EXISTS shuffle_trail(seq INTEGER PRIMARY KEY,id INTEGER NOT NULL);
";

pub(super) async fn query<T: Send + 'static>(
    f: impl FnOnce(&Connection) -> Sql<T> + Send + 'static,
) -> Result<T, String> {
    background(move || run(false, |db| f(db))).await
}
async fn change<T: Send + 'static>(
    f: impl FnOnce(&Connection) -> Sql<T> + Send + 'static,
) -> Result<T, String> {
    background(move || {
        run(false, |db| {
            let tx = db.transaction()?;
            let result = f(&tx)?;
            tx.commit()?;
            Ok(result)
        })
    })
    .await
}
fn version(c: &Connection, shelf: &str) -> Sql<u32> {
    Ok(c.query_row(
        "SELECT generation FROM music_lists WHERE shelf=?1",
        [shelf],
        |r| r.get(0),
    )
    .optional()?
    .unwrap_or(0))
}
fn touch(c: &Connection, shelf: &str) -> Sql<()> {
    c.execute(
        "INSERT INTO music_lists VALUES(?1,1)
               ON CONFLICT(shelf) DO UPDATE SET generation=generation+1",
        [shelf],
    )?;
    Ok(())
}
fn count(c: &Connection, shelf: &str) -> Sql<u32> {
    c.query_row(
        "SELECT COUNT(*) FROM music_rows WHERE shelf=?1",
        [shelf],
        |r| r.get(0),
    )
}
fn first(c: &Connection, shelf: &str) -> Sql<i64> {
    c.query_row(
        "SELECT COALESCE(MIN(ordinal),0)-1 FROM music_rows WHERE shelf=?1",
        [shelf],
        |r| r.get(0),
    )
}
fn string<'a>(v: &'a Value, k: &str) -> &'a str {
    v[k].as_str().unwrap_or_default()
}
// Match historyKey in src/history.ts. A numeric catalog version stays a
// string throughout, including IDs larger than Number.MAX_SAFE_INTEGER.
fn history_key(t: &Value) -> String {
    let path = string(t, "path");
    if !path.is_empty() {
        return format!("file:{path}");
    }
    let version = t["versionId"]
        .as_str()
        .map(str::to_owned)
        .unwrap_or_else(|| {
            t["id"]
                .as_u64()
                .filter(|n| *n > 0 && *n <= 9_007_199_254_740_991 && t["cloud"] != true)
                .map(|n| n.to_string())
                .unwrap_or_default()
        });
    if !version.is_empty() {
        return format!("catalog:{version}");
    }
    let hash = string(t, "hash").trim().to_lowercase();
    if hash.is_empty() {
        format!("source:{}", string(t, "key"))
    } else {
        format!("hash:{hash}")
    }
}
fn insert(c: &Connection, shelf: &str, ordinal: i64, t: &Value) -> Sql<Option<i64>> {
    let field = |k| string(t, k);
    if field("key").is_empty() || !t["title"].is_string() {
        return Err(rusqlite::Error::InvalidQuery);
    }
    let identity = history_key(t);
    let key = if shelf == "history" {
        &identity
    } else {
        field("key")
    };
    let terms = [field("title"), field("artist"), field("album")]
        .join("\n")
        .to_lowercase();
    let changed=c.prepare_cached(
        "INSERT INTO music_rows(shelf,ordinal,item_key,identity,title,artist,album,terms,duration,hash,path)
         VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(shelf,item_key) DO NOTHING")?.execute(
        params![shelf,ordinal,key,identity,field("title"),field("artist"),field("album"),terms,
                t["duration"].as_f64().unwrap_or_default(),field("hash").to_lowercase(),field("path")])?;
    if changed == 0 {
        return Ok(None);
    }
    let id = c.last_insert_rowid();
    c.prepare_cached("INSERT INTO music_payload VALUES(?,?)")?
        .execute(params![id, t.to_string()])?;
    Ok(Some(id))
}
fn toggle(c: &Connection, t: &Value) -> Sql<bool> {
    let removed = c.execute(
        "DELETE FROM music_rows WHERE shelf='favorites' AND item_key=?",
        [string(t, "key")],
    )?;
    if removed == 0 {
        insert(c, "favorites", first(c, "favorites")?, t)?;
    }
    touch(c, "favorites")?;
    Ok(removed == 0)
}
fn play(c: &Connection, t: &Value, at: i64) -> Sql<()> {
    let key = history_key(t);
    let (plays, ms): (i64, i64) = c
        .query_row(
            "SELECT plays,listened FROM music_rows WHERE shelf='history' AND item_key=?",
            [&key],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?
        .unwrap_or_default();
    // A play publishes a fresh row ID. An older cursor cannot remove the
    // new play accidentally. Time ticks alone never invalidate the list.
    c.execute(
        "DELETE FROM music_rows WHERE shelf='history' AND item_key=?",
        [&key],
    )?;
    let row =
        insert(c, "history", first(c, "history")?, t)?.ok_or(rusqlite::Error::InvalidQuery)?;
    c.execute(
        "UPDATE music_rows SET plays=?,played=?,listened=? WHERE id=?",
        params![plays + 1, at, ms, row],
    )?;
    touch(c, "history")
}
fn listen(c: &Connection, key: &str, ms: u32) -> Sql<()> {
    c.execute(
        "UPDATE music_rows SET listened=listened+? WHERE shelf='history' AND item_key=?",
        params![ms, key],
    )?;
    Ok(())
}

#[module]
/// Local files, favorites, and the listening ledger.
pub struct Library;

#[module]
impl Library {
    /// Query membership for mounted rows only.
    pub async fn liked(keys: Vec<String>) -> Result<Vec<String>, String> {
        query(move |c| {
            let mut lookup = c.prepare_cached(
                "SELECT 1 FROM music_rows WHERE shelf='favorites' AND item_key=?",
            )?;
            let mut liked = Vec::new();
            for key in keys {
                if lookup.exists([&key])? {
                    liked.push(key)
                }
            }
            Ok(liked)
        })
        .await
    }
    /// Toggle membership by stable source key.
    pub async fn toggle_like(track: Value) -> Result<bool, String> {
        change(move |c| toggle(c, &track)).await
    }
    /// Prepend local file selections in picker order.
    pub async fn add_files(tracks: Vec<Value>) -> Result<u32, String> {
        change(move |c| {
            let mut pos = first(c, "files")?;
            let mut added = 0;
            for item in tracks.iter().rev() {
                if insert(c, "files", pos, item)?.is_some() {
                    pos -= 1;
                    added += 1;
                }
            }
            if added > 0 {
                touch(c, "files")?
            }
            Ok(added)
        })
        .await
    }
    /// Record one successful start by public track version.
    pub async fn record(track: Value, played_at: f64) -> Result<(), String> {
        change(move |c| play(c, &track, played_at as i64)).await
    }
    /// Accumulate elapsed time without recreating deleted records.
    pub async fn listen(key: String, milliseconds: u32) -> Result<(), String> {
        change(move |c| listen(c, &key, milliseconds)).await
    }
    /// Return counts and the current row for a query.
    pub async fn summary(
        view: views::LibraryView,
        current: String,
    ) -> Result<views::ListSummary, String> {
        query(move |c| views::summary(c, &view, &current)).await
    }
    /// Only the visible window and its bounded overscan cross the UI boundary.
    pub async fn rows(
        view: views::LibraryView,
        start: u32,
        size: u32,
    ) -> Result<Vec<Value>, String> {
        query(move |c| views::rows(c, &view, start, size)).await
    }
    /// Return chart aggregates and up to twelve ranked tracks.
    pub async fn stats() -> Result<Value, String> {
        query(views::stats).await
    }
    /// Delete a selection in its original filter and sort order.
    pub async fn remove_history(selection: views::ListSelection) -> Result<u32, String> {
        change(move |c| views::remove(c, &selection)).await
    }
    /// Remove a single history version.
    pub async fn remove_record(key: String) -> Result<(), String> {
        change(move |c| {
            c.execute(
                "DELETE FROM music_rows WHERE shelf='history' AND item_key=?",
                [key],
            )?;
            touch(c, "history")
        })
        .await
    }
}
