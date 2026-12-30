//! One disposable SQLite dataset per active list generation. The NSH class
//! owns it; no global handle table retains a route after its owner goes away.
use crate::storage::{background, open};
use nsh_core::prelude::*;
use rusqlite::{Connection, params};
use serde_json::Value;
use std::sync::{Arc, Mutex};
const SCHEMA: &str = "
    CREATE TABLE song(
        slot INTEGER PRIMARY KEY, rank INTEGER NOT NULL, title TEXT NOT NULL,
        artist TEXT NOT NULL, album TEXT NOT NULL, duration REAL NOT NULL,
        terms TEXT NOT NULL, payload TEXT NOT NULL
    );
    CREATE INDEX song_order ON song(rank,slot);";
const CARDS: &str = "
    CREATE TABLE card(
        slot INTEGER PRIMARY KEY, identity TEXT UNIQUE, terms TEXT NOT NULL, payload TEXT NOT NULL
    );";
struct Data {
    db: Connection,
    _dir: tempfile::TempDir,
}
impl Data {
    fn create(schema: &str) -> Result<Self, String> {
        let dir = tempfile::Builder::new()
            .prefix("noxus-")
            .tempdir()
            .map_err(|_| "无法创建会话目录")?;
        let db = open(&dir.path().join("session.db"), schema).map_err(|_| "无法创建列表数据库")?;
        Ok(Self { db, _dir: dir })
    }
    fn put(&mut self, start: u32, rows: Vec<Value>) -> rusqlite::Result<()> {
        let tx = self.db.transaction()?;
        // Replacing an interrupted page is idempotent.
        tx.execute("DELETE FROM song WHERE slot>=?1", [start])?;
        {
            let mut stmt = tx.prepare_cached("INSERT INTO song VALUES(?1,?2,?3,?4,?5,?6,?7,?8)")?;
            for (n, row) in rows.iter().enumerate() {
                let track = &row["track"];
                if !track["key"].is_string() {
                    return Err(rusqlite::Error::InvalidQuery);
                }
                let field = |name: &str| track[name].as_str().unwrap_or("");
                let terms = [
                    field("title"),
                    field("artist"),
                    field("album"),
                    row["marks"]["title"]["text"].as_str().unwrap_or(""),
                    row["marks"]["auxiliary"]["text"].as_str().unwrap_or(""),
                ]
                .join("\n")
                .to_lowercase();
                stmt.execute(params![
                    start as usize + n,
                    row["rank"].as_i64().unwrap_or(i64::MAX),
                    field("title"),
                    field("artist"),
                    field("album"),
                    track["duration"].as_f64().unwrap_or(0.),
                    terms,
                    row.to_string()
                ])?;
            }
        }
        tx.commit()
    }
    fn select(&self, limit: u32, term: &str, sort: i32) -> rusqlite::Result<Vec<u32>> {
        let col = match sort.unsigned_abs() {
            0 | 1 => "rank",
            2 => "title COLLATE NOCASE",
            3 => "artist COLLATE NOCASE",
            4 => "album COLLATE NOCASE",
            5 => "duration",
            _ => return Err(rusqlite::Error::InvalidQuery),
        };
        let dir = if sort < 0 { "DESC" } else { "ASC" };
        let tie = if sort == -1 { "DESC" } else { "ASC" };
        let sql = format!(
            "SELECT slot FROM song WHERE slot<?1 AND instr(terms,?2)>0 ORDER BY {col} {dir},rank {tie},slot {tie}"
        );
        let mut stmt = self.db.prepare_cached(&sql)?;
        stmt.query_map(params![limit, term.trim().to_lowercase()], |r| r.get(0))?
            .collect()
    }
    fn read(&self, ids: Vec<u32>) -> rusqlite::Result<Vec<Value>> {
        self.read_table("song", ids)
    }
    fn read_table(&self, table: &'static str, ids: Vec<u32>) -> rusqlite::Result<Vec<Value>> {
        if ids.len() > 256 {
            return Err(rusqlite::Error::InvalidQuery);
        }
        let Some(&start) = ids.first() else {
            return Ok(Vec::new());
        };
        // Contiguous catalog windows need one indexed range scan. For a
        // filter or custom order, join only the requested slots, retaining
        // the caller's order and any repeated IDs.
        let contiguous = ids
            .windows(2)
            .all(|pair| pair[0].checked_add(1) == Some(pair[1]));
        let decode = |r: &rusqlite::Row<'_>| {
            let raw: String = r.get(0)?;
            serde_json::from_str(&raw).map_err(|_| rusqlite::Error::InvalidQuery)
        };
        let rows = if contiguous {
            self.db
                .prepare_cached(&format!(
                    "SELECT payload FROM {table} WHERE slot BETWEEN ?1 AND ?2 ORDER BY slot"
                ))?
                .query_map(params![start, ids[ids.len() - 1]], decode)?
                .collect::<rusqlite::Result<Vec<_>>>()?
        } else {
            let slots = serde_json::to_string(&ids).map_err(|_| rusqlite::Error::InvalidQuery)?;
            self.db.prepare_cached(
                &format!("SELECT t.payload FROM json_each(?1) i CROSS JOIN {table} t ON t.slot=i.value ORDER BY i.key")
            )?.query_map([slots], decode)?
                .collect::<rusqlite::Result<Vec<_>>>()?
        };
        if rows.len() != ids.len() {
            return Err(rusqlite::Error::QueryReturnedNoRows);
        }
        Ok(rows)
    }
}
#[class]
/// A disposable disk-backed list generation.
pub struct SongDataset {
    inner: Arc<Mutex<Option<Data>>>,
}
async fn work<T: Send + 'static>(
    this: Instance<SongDataset>,
    f: impl FnOnce(&mut Data) -> rusqlite::Result<T> + Send + 'static,
) -> Result<T, String> {
    if this.is_disposed() {
        return Err("列表已关闭".into());
    }
    let shared = this.with(|v| v.inner.clone());
    run_data(shared, SCHEMA, f).await
}
async fn run_data<T: Send + 'static>(
    shared: Arc<Mutex<Option<Data>>>,
    schema: &'static str,
    f: impl FnOnce(&mut Data) -> rusqlite::Result<T> + Send + 'static,
) -> Result<T, String> {
    background(move || {
        let mut guard = shared.lock().map_err(|_| "列表数据库不可用")?;
        if guard.is_none() {
            *guard = Some(Data::create(schema)?)
        }
        f(guard.as_mut().unwrap()).map_err(|_| "无法读写列表".into())
    })
    .await
}
#[class]
impl SongDataset {
    /// Create an empty dataset. The database opens on the first write.
    pub fn new() -> Self {
        Self {
            inner: Arc::default(),
        }
    }
    /// Append or retry a page at its starting slot.
    pub async fn put(this: Instance<Self>, start: u32, rows: Vec<Value>) -> Result<(), String> {
        work(this, move |d| d.put(start, rows)).await
    }
    /// Return the ordered row slots matching the current query.
    pub async fn select(
        this: Instance<Self>,
        limit: u32,
        term: String,
        sort: i32,
    ) -> Result<Vec<u32>, String> {
        work(this, move |d| d.select(limit, &term, sort)).await
    }
    /// Stream selected tracks directly to the durable DB. The dataset
    /// stays leased for the duration of the transaction, even on navigation.
    pub async fn transfer(
        this: Instance<Self>,
        slots: Vec<u32>,
        target: crate::library::queues::QueueTarget,
    ) -> Result<crate::library::queues::QueueState, String> {
        work(this, move |data| {
            let mut stmt = data
                .db
                .prepare_cached("SELECT payload FROM song WHERE slot=?")?;
            crate::storage::run(false, |c| {
                let tx = c.transaction()?;
                let result = crate::library::queues::transfer(&tx, &target, |emit| {
                    for slot in slots {
                        let raw: String = stmt.query_row([slot], |r| r.get(0))?;
                        let row: Value = serde_json::from_str(&raw)
                            .map_err(|_| rusqlite::Error::InvalidQuery)?;
                        emit(&row["track"])?;
                    }
                    Ok(())
                })?;
                tx.commit()?;
                Ok(result)
            })
            .map_err(|_| rusqlite::Error::InvalidQuery)
        })
        .await
    }
    /// Read up to 256 selected slots, preserving their order.
    pub async fn read(this: Instance<Self>, slots: Vec<u32>) -> Result<Vec<Value>, String> {
        work(this, move |d| d.read(slots)).await
    }
}
impl Data {
    // Plain directories preserve duplicates across sections. Search results and
    // artist albums arrive in overlapping pages and use stable identities.
    fn put_cards(&mut self, start: u32, rows: Vec<Value>, mode: &str) -> rusqlite::Result<u32> {
        let tx = self.db.transaction()?;
        tx.execute("DELETE FROM card WHERE slot>=?1", [start])?;
        let mut slot = start;
        {
            let mut insert = tx.prepare_cached(
                "INSERT INTO card VALUES(?1,?2,?3,?4) ON CONFLICT(identity) DO NOTHING",
            )?;
            for row in rows {
                let keys: &[&str] = match mode {
                    "search" => &["global_id", "hash", "id", "title", "name"],
                    "album" => &["id"],
                    "" => &[],
                    _ => return Err(rusqlite::Error::InvalidQuery),
                };
                let identity = keys.iter().find_map(|&k| match &row[k] {
                    Value::String(s) if !s.is_empty() => Some(s.clone()),
                    Value::Number(n) => Some(n.to_string()),
                    _ => None,
                });
                let terms = if mode == "album" {
                    [&row["title"], &row["published_at"]]
                        .into_iter()
                        .chain(
                            row["artists"]
                                .as_array()
                                .into_iter()
                                .flatten()
                                .map(|a| &a["name"]),
                        )
                        .map(|v| v.as_str().unwrap_or(""))
                        .collect::<Vec<_>>()
                        .join(" ")
                        .to_lowercase()
                } else {
                    String::new()
                };
                slot += insert.execute(params![slot, identity, terms, row.to_string()])? as u32;
            }
        }
        tx.commit()?;
        Ok(slot)
    }
    fn card_matches(&self, limit: u32, text: &str) -> rusqlite::Result<Vec<u32>> {
        self.db
            .prepare_cached(
                "SELECT slot FROM card WHERE slot<?1 AND instr(terms,?2)>0 ORDER BY slot",
            )?
            .query_map(params![limit, text.trim().to_lowercase()], |r| r.get(0))?
            .collect()
    }
}

#[class]
/// Disposable card records. Only viewport-sized batches cross back into JS.
pub struct CardDataset {
    inner: Arc<Mutex<Option<Data>>>,
}
async fn cards<T: Send + 'static>(
    this: Instance<CardDataset>,
    f: impl FnOnce(&mut Data) -> rusqlite::Result<T> + Send + 'static,
) -> Result<T, String> {
    if this.is_disposed() {
        return Err("列表已关闭".into());
    }
    run_data(this.with(|v| v.inner.clone()), CARDS, f).await
}
#[class]
impl CardDataset {
    /// Open lazily on the first page.
    pub fn new() -> Self {
        Self {
            inner: Arc::default(),
        }
    }
    /// Replace a page and return the new total after de-duplication.
    pub async fn put(
        this: Instance<Self>,
        start: u32,
        rows: Vec<Value>,
        mode: String,
    ) -> Result<u32, String> {
        cards(this, move |d| d.put_cards(start, rows, &mode)).await
    }
    /// Return only matching slots for the current album filter.
    pub async fn matches(
        this: Instance<Self>,
        limit: u32,
        text: String,
    ) -> Result<Vec<u32>, String> {
        cards(this, move |d| d.card_matches(limit, &text)).await
    }
    /// Read at most 256 requested slots in caller order.
    pub async fn read(this: Instance<Self>, slots: Vec<u32>) -> Result<Vec<Value>, String> {
        cards(this, move |d| d.read_table("card", slots)).await
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cards_are_bounded_ordered_and_retryable() {
        let mut data = Data::create(CARDS).unwrap();
        let rows = |start: u32, end: u32| {
            (start..end).map(|i|
            serde_json::json!({"id": i, "title": format!("专辑{i}"), "artists":[{"name": if i%2==0 {"ABC"} else {"其他"}}]})
        ).collect()
        };
        assert_eq!(data.put_cards(0, rows(0, 2000), "album").unwrap(), 2000);
        assert_eq!(
            data.put_cards(2000, rows(1990, 2030), "album").unwrap(),
            2030
        );
        assert_eq!(
            data.put_cards(2000, rows(1990, 2020), "album").unwrap(),
            2020
        );
        data.db
            .execute("UPDATE card SET payload='!' WHERE slot=12", [])
            .unwrap();
        let matches = data.card_matches(2020, "abc").unwrap();
        assert_eq!(matches.len(), 1010);
        assert_eq!(
            data.read_table("card", matches[1000..].to_vec()).unwrap()[9]["id"],
            2018
        );
        assert_eq!(
            data.read_table("card", vec![2019, 9, 5]).unwrap()[1]["id"],
            9
        );
        assert!(data.read_table("card", vec![12]).is_err());
        assert!(data.read_table("card", vec![1; 257]).is_err());
        assert_eq!(
            data.put_cards(
                0,
                vec![serde_json::json!({"id":1}), serde_json::json!({"id":1})],
                ""
            )
            .unwrap(),
            2
        );
    }
    #[test]
    fn bounded_payload_and_query() {
        let mut data = Data::create(SCHEMA).unwrap();
        let path = data._dir.path().to_owned();
        for p in 0..50 {
            let rows = (0..200)
                .map(|i| {
                    let n = p * 200 + i;
                    serde_json::json!({"track": {
                        "key": format!("k{n}"),
                        "title": format!("曲目{n}"),
                        "artist": if n % 2 == 0 { "ABC" } else { "测试" },
                        "duration": n
                    }})
                })
                .collect();
            data.put(p * 200, rows).unwrap();
        }
        let ids = data.select(10000, "abc", -5).unwrap();
        assert_eq!(ids.len(), 5000);
        assert_eq!(ids[0], 9998);
        let rows = data.read(ids[1000..1032].to_vec()).unwrap();
        assert_eq!(rows[0]["track"]["title"], "曲目7998");
        assert!(data.read(ids).is_err());
        assert_eq!(
            data.read(vec![998, 999, 1000]).unwrap()[2]["track"]["title"],
            "曲目1000"
        );
        let ordered = data.read(vec![98, 17, 98]).unwrap();
        assert_eq!(ordered[0], ordered[2]);
        assert_eq!(ordered[1]["track"]["title"], "曲目17");
        assert!(data.read(vec![9999, 10000]).is_err());
        assert!(data.read(vec![9999, 10001]).is_err());
        assert_eq!(data.select(100, "%", 0).unwrap().len(), 0);
        drop(data);
        assert!(!path.exists());
    }
}
