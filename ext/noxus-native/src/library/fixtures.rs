//! Debug headless test support only. Never seed or inspect the user's DB.
use super::*;
use std::sync::Mutex;
static READS: Mutex<Vec<(String, u32, usize)>> = Mutex::new(Vec::new());

fn isolated() -> Result<(), String> {
    if std::env::var_os("NOXUS_TEST_ROOT").is_none() {
        return Err("请用 make test 运行隔离测试".into());
    }
    Ok(())
}
pub(super) fn observe(shelf: &str, start: u32, len: usize) {
    if isolated().is_ok() {
        let mut reads = READS.lock().unwrap();
        if reads.len() < 8192 {
            reads.push((shelf.to_owned(), start, len));
        }
    }
}
fn seed(c: &Connection, spec: &Value) -> Sql<()> {
    let shelf = string(spec, "shelf");
    if let Some(source) = shelf.strip_prefix("queue/") {
        c.execute(
            "INSERT INTO music_queues VALUES(?,?,?,?,?,?)",
            params![
                source,
                string(spec, "title"),
                spec["created"].as_i64().unwrap_or(0),
                spec["used"].as_i64().unwrap_or(0),
                spec["index"].as_i64().unwrap_or(0),
                spec["time"].as_f64().unwrap_or(0.)
            ],
        )?;
    }
    let push = |i: i64, t: &Value| {
        let row = if shelf == "history" { &t["track"] } else { t };
        let id = insert(c, shelf, i, row)?.ok_or(rusqlite::Error::InvalidQuery)?;
        if shelf == "history" {
            c.execute(
                "UPDATE music_rows SET plays=?,played=?,listened=? WHERE id=?",
                params![
                    t["plays"].as_i64(),
                    t["playedAt"].as_i64(),
                    t["listenedMs"].as_i64(),
                    id
                ],
            )?;
        }
        Ok::<_, rusqlite::Error>(())
    };
    if let Some(items) = spec["items"].as_array() {
        for (i, t) in items.iter().enumerate() {
            push(i as i64, t)?;
        }
    } else {
        for i in 0..spec["count"].as_i64().unwrap_or(0) {
            let n = i + 1;
            let t = json!({"id":n,"key":format!("song:{n}"),"title":format!("{}{n}",string(spec,"prefix")),
                 "artist":if n%2==0 {"双数"}else{"单数"},"album":format!("唱片{n}"),"duration":n,"hash":"",
                 "albumId":0,"cover":"","excerpt":"x".repeat(spec["padding"].as_u64().unwrap_or(0).min(8192) as usize)});
            if shelf == "history" {
                push(
                    i,
                    &json!({"track":t,"plays":n,"playedAt":1_800_000_000_000i64-i*1000,"listenedMs":n*1000}),
                )?;
            } else {
                push(i, &t)?
            }
        }
    }
    if let Some(keys) = spec["priorities"].as_array() {
        for (i, key) in keys.iter().enumerate() {
            c.execute(
                "UPDATE music_rows SET priority=? WHERE shelf=? AND item_key=?",
                params![i, shelf, key.as_str()],
            )?;
        }
    }
    touch(c, shelf)
}
fn small(c: &Connection, shelf: &str) -> Sql<Vec<Value>> {
    let mut stmt = c.prepare(
        "SELECT p.track,r.plays,r.played,r.listened FROM music_rows r
        JOIN music_payload p ON p.id=r.id WHERE shelf=? ORDER BY ordinal LIMIT 512",
    )?;
    stmt.query_map([shelf],|r|{
        let t:String=r.get(0)?;
        let track:Value=serde_json::from_str(&t).map_err(|_|rusqlite::Error::InvalidQuery)?;
        if shelf=="history" {
            Ok(json!({"track":track,"plays":r.get::<_,i64>(1)?,"playedAt":r.get::<_,i64>(2)?,"listenedMs":r.get::<_,i64>(3)?}))
        }else{Ok(track)}
    })?.collect()
}
fn priorities(c: &Connection, shelf: &str) -> Sql<Vec<String>> {
    let mut stmt = c.prepare(
        "SELECT item_key FROM music_rows WHERE shelf=? AND priority IS NOT NULL ORDER BY priority",
    )?;
    stmt.query_map([shelf], |r| r.get(0))?.collect()
}
#[module]
/// Utilities for isolated, debug-only integration tests.
pub struct OfflineFixture;
#[module]
impl OfflineFixture {
    /// Reset only the isolated test library.
    pub async fn reset(shelves: Vec<Value>) -> Result<(), String> {
        isolated()?;
        READS.lock().unwrap().clear();
        change(move |c| {
            c.execute_batch(
                "DELETE FROM music_queues; DELETE FROM music_rows; DELETE FROM music_lists; DELETE FROM projection_spec; DELETE FROM projection;",
            )?;
            queues::reset_shuffle(c)?;
            for spec in shelves {
                seed(c, &spec)?;
            }
            Ok(())
        })
        .await
    }
    /// Observe native payload window sizes in tests.
    pub fn reads() -> Result<Value, String> {
        isolated()?;
        Ok(json!(*READS.lock().unwrap()))
    }
    /// Small fixtures only. Long-list assertions inspect read sizes instead.
    pub fn inspect(name: String) -> Result<Value, String> {
        isolated()?;
        run(false, |c| {
            if name == "history" || name == "favorites" {
                return Ok(json!(small(c, &name)?));
            }
            let state = queues::state(c, 0)?;
            let shelf = format!("queue/{}", state.active.source.key);
            match name.as_str() {
                "queue" => Ok(json!(small(c, &shelf)?)),
                "priorities" => Ok(json!(priorities(c, &shelf)?)),
                "position" => Ok(json!({"index":state.active.index,"time":state.time})),
                "queueCatalog" => {
                    let mut history = Vec::new();
                    for q in state.history {
                        let list = format!("queue/{}", q.source.key);
                        history.push(json!({"source":{"key":q.source.key,"title":q.source.title},"index":q.index,
                            "items":small(c,&list)?,"priorities":priorities(c,&list)?}));
                    }
                    Ok(
                        json!({"active":{"count":state.active.count,"key":state.active.source.key,"title":state.active.source.title},"history":history}),
                    )
                }
                _ => Err(rusqlite::Error::InvalidQuery),
            }
        })
    }
}
