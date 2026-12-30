//! Queue editing is serialized with selection and persistence. The drawer
//! receives four descriptors and one currently playable song, never four lists.
pub(crate) mod prepared;
use super::views::{LibraryView, ListSelection};
use super::*;

#[derive(JsObject, Clone)]
pub struct QueueSource {
    pub key: String,
    pub title: String,
}
#[derive(JsObject)]
pub struct QueueInfo {
    pub source: QueueSource,
    pub count: u32,
    pub index: i32,
    pub current_title: String,
    pub generation: u32,
}
#[derive(JsObject)]
pub struct QueueState {
    pub active: QueueInfo,
    pub history: Vec<QueueInfo>,
    pub track: Option<Value>,
    pub time: f64,
    pub added: u32,
}
#[derive(JsObject)]
pub struct QueueTarget {
    /// replace a source, append to current, or add to favorites
    pub destination: String,
    pub source: QueueSource,
    pub index: u32,
}

fn shelf(key: &str) -> String {
    format!("queue/{key}")
}
fn ensure(c: &Connection) -> Sql<()> {
    c.execute(
        "INSERT INTO music_queues(source,title,created,used)
        SELECT 'default','播放队列',0,0 WHERE NOT EXISTS(SELECT 1 FROM music_queues)",
        [],
    )?;
    Ok(())
}
fn active(c: &Connection) -> Sql<String> {
    c.query_row(
        "SELECT source FROM music_queues ORDER BY used DESC LIMIT 1",
        [],
        |r| r.get(0),
    )
}
fn cursor(c: &Connection, source: &str) -> Sql<i64> {
    c.query_row(
        "SELECT cursor FROM music_queues WHERE source=?",
        [source],
        |r| r.get(0),
    )
}
fn info(c: &Connection, source: QueueSource) -> Sql<QueueInfo> {
    let list = shelf(&source.key);
    let count = count(c, &list)?;
    let index = cursor(c, &source.key)?.min(i64::from(count) - 1) as i32;
    let current_title = c
        .query_row(
            "SELECT title FROM music_rows WHERE shelf=? AND ordinal=?",
            params![list, index],
            |r| r.get(0),
        )
        .optional()?
        .unwrap_or_default();
    let generation = version(c, &list)?;
    Ok(QueueInfo {
        source,
        count,
        index,
        current_title,
        generation,
    })
}
pub(super) fn state(c: &Connection, added: u32) -> Sql<QueueState> {
    ensure(c)?;
    let mut stmt =
        c.prepare_cached("SELECT source,title FROM music_queues ORDER BY used DESC LIMIT 4")?;
    let mut queues = stmt.query_map([], |r| {
        Ok(QueueSource {
            key: r.get(0)?,
            title: r.get(1)?,
        })
    })?;
    let active = info(c, queues.next().ok_or(rusqlite::Error::InvalidQuery)??)?;
    let mut history = Vec::new();
    for row in queues {
        let q = info(c, row?)?;
        if q.count > 0 {
            history.push(q)
        }
    }
    let raw:Option<String>=c.query_row(
        "SELECT p.track FROM music_rows r JOIN music_payload p ON p.id=r.id WHERE r.shelf=? AND r.ordinal=?",
        params![shelf(&active.source.key),active.index], |r|r.get(0)).optional()?;
    let track = raw
        .map(|s| serde_json::from_str(&s).map_err(|_| rusqlite::Error::InvalidQuery))
        .transpose()?;
    let time = c.query_row(
        "SELECT seconds FROM music_queues WHERE source=?",
        [&active.source.key],
        |r| r.get(0),
    )?;
    Ok(QueueState {
        active,
        history,
        track,
        time,
        added,
    })
}
pub(super) fn reset_shuffle(c: &Connection) -> Sql<()> {
    c.execute_batch("DELETE FROM shuffle_played; DELETE FROM shuffle_trail;")
}
fn drop_source(c: &Connection, key: &str) -> Sql<()> {
    let list = shelf(key);
    c.execute("DELETE FROM music_rows WHERE shelf=?", [&list])?;
    c.execute("DELETE FROM music_queues WHERE source=?", [key])?;
    touch(c, &list)
}
fn activate(c: &Connection, source: &QueueSource) -> Sql<()> {
    ensure(c)?;
    let old = active(c)?;
    if old == source.key {
        c.execute(
            "UPDATE music_queues SET title=? WHERE source=?",
            params![source.title, source.key],
        )?;
        return Ok(());
    }
    reset_shuffle(c)?;
    let next: i64 = c.query_row("SELECT MAX(used)+1 FROM music_queues", [], |r| r.get(0))?;
    if old == "fm" || count(c, &shelf(&old))? == 0 {
        drop_source(c, &old)?
    }
    c.execute(
        "INSERT INTO music_queues(source,title,created,used) VALUES(?1,?2,?3,?3)
         ON CONFLICT(source) DO UPDATE SET title=excluded.title,used=excluded.used",
        params![source.key, source.title, next],
    )?;
    if c.query_row("SELECT count(*)>4 FROM music_queues", [], |r| {
        r.get::<_, bool>(0)
    })? {
        let victim: String = c.query_row(
            "SELECT source FROM music_queues WHERE source NOT IN ('default',?,?)
            ORDER BY created LIMIT 1",
            params![source.key, old],
            |r| r.get(0),
        )?;
        drop_source(c, &victim)?;
    }
    Ok(())
}
fn choose(c: &Connection, key: &str, index: i64, keep_time: bool) -> Sql<()> {
    let list = shelf(key);
    if !c.query_row(
        "SELECT EXISTS(SELECT 1 FROM music_rows WHERE shelf=? AND ordinal=?)",
        params![list, index],
        |r| r.get::<_, bool>(0),
    )? {
        return Err(rusqlite::Error::InvalidQuery);
    }
    c.execute("UPDATE music_queues SET cursor=?,seconds=CASE WHEN ? THEN seconds ELSE 0 END WHERE source=?",
              params![index,keep_time,key])?;
    c.execute(
        "UPDATE music_rows SET priority=NULL WHERE shelf=? AND ordinal=? AND priority IS NOT NULL",
        params![list, index],
    )?;
    Ok(())
}
fn check(c: &Connection, key: &str, generation: u32) -> Sql<()> {
    LibraryView::all(shelf(key), generation).check(c)
}
pub(super) fn checkpoint(
    c: &Connection,
    key: &str,
    index: i32,
    generation: u32,
    seconds: f64,
) -> Sql<()> {
    // Reject a late tick from before a reorder, a skip or a source switch.
    if version(c, &shelf(key))? == generation && seconds.is_finite() {
        c.execute(
            "UPDATE music_queues SET seconds=?1 WHERE source=?2 AND cursor=?3 AND seconds<>?1
            AND source=(SELECT source FROM music_queues ORDER BY used DESC LIMIT 1)",
            params![seconds.max(0.), key, index],
        )?;
    }
    Ok(())
}
fn move_row(c: &Connection, list: &str, from: i64, to: i64) -> Sql<()> {
    if from == to {
        return Ok(());
    }
    let shift = if from < to { -1 } else { 1 };
    c.execute(
        "UPDATE music_rows SET ordinal=CASE WHEN ordinal=? THEN ? ELSE ordinal+? END
        WHERE shelf=? AND ordinal BETWEEN ? AND ?",
        params![from, to, shift, list, from.min(to), from.max(to)],
    )?;
    Ok(())
}
fn moved(index: i64, from: i64, to: i64) -> i64 {
    if index == from {
        to
    } else if from < index && index <= to {
        index - 1
    } else if to <= index && index < from {
        index + 1
    } else {
        index
    }
}
pub(super) fn edit(c: &Connection, key: &str, from: i64, to: Option<i64>) -> Sql<()> {
    let list = shelf(key);
    let n = i64::from(count(c, &list)?);
    if !(0..n).contains(&from) || to.is_some_and(|dest| !(0..n).contains(&dest)) {
        return Ok(());
    }
    let current = cursor(c, key)?;
    if let Some(to) = to {
        move_row(c, &list, from, to)?;
        choose(c, key, moved(current, from, to), true)?;
    } else {
        c.execute(
            "DELETE FROM music_rows WHERE shelf=? AND ordinal=?",
            params![list, from],
        )?;
        c.execute(
            "UPDATE music_rows SET ordinal=ordinal-1 WHERE shelf=? AND ordinal>?",
            params![list, from],
        )?;
        if n == 1 {
            if active(c)? == key {
                c.execute(
                    "UPDATE music_queues SET cursor=0,seconds=0 WHERE source=?",
                    [key],
                )?;
            } else {
                drop_source(c, key)?;
            }
        } else {
            let index = (current - i64::from(current > from)).min(n - 2);
            choose(c, key, index, current != from)?;
        }
    }
    touch(c, &list)
}
// Only this operation matches by path or hash across source keys. General
// list insertion deduplicates by key and preserves the original order.
fn matching(c: &Connection, list: &str, t: &Value) -> Sql<Option<i64>> {
    c.query_row(
        "SELECT ordinal FROM music_rows WHERE shelf=?1 AND
        (item_key=?2 OR (?3<>'' AND path=?3) OR (?4<>'' AND hash=?4)) ORDER BY ordinal LIMIT 1",
        params![
            list,
            string(t, "key"),
            string(t, "path"),
            string(t, "hash").to_lowercase()
        ],
        |r| r.get(0),
    )
    .optional()
}
pub(super) fn schedule(c: &Connection, track: &Value, first: bool) -> Sql<u32> {
    ensure(c)?;
    let key = active(c)?;
    let list = shelf(&key);
    let current = cursor(c, &key)?;
    let n = i64::from(count(c, &list)?);
    let from = match matching(c, &list, track)? {
        Some(i) if i == current => return Ok(0),
        Some(i) => i,
        None => {
            insert(c, &list, n, track)?;
            n
        }
    };
    if n != 0 {
        let position = current - i64::from(from < current);
        let mut target = position + 1;
        if !first {
            // Keep a physically contiguous block of pending songs after the current one.
            let mut stmt=c.prepare_cached("SELECT ordinal,priority FROM music_rows WHERE shelf=? AND ordinal>? AND ordinal<>? ORDER BY ordinal")?;
            let mut rows = stmt.query(params![list, current, from])?;
            while let Some(row) = rows.next()? {
                if row.get::<_, Option<i64>>(1)?.is_none() {
                    break;
                }
                target += 1;
            }
        }
        let priority:i64=c.query_row(
            "SELECT CASE WHEN ?1 THEN COALESCE(MIN(priority),0)-1 ELSE COALESCE(MAX(priority),0)+1 END
             FROM music_rows WHERE shelf=?2 AND priority IS NOT NULL",params![first,list],|r|r.get(0))?;
        c.execute(
            "UPDATE music_rows SET priority=? WHERE shelf=? AND ordinal=?",
            params![priority, list, from],
        )?;
        move_row(c, &list, from, target)?;
        choose(c, &key, position, true)?;
    }
    touch(c, &list)?;
    Ok(1)
}

// Stream the input inside one SQLite transaction. Only the current song
// crosses back to JS, even for "play all" from a large, filtered view.
pub(crate) fn transfer(
    c: &Connection,
    target: &QueueTarget,
    feed: impl FnOnce(&mut dyn FnMut(&Value) -> Sql<()>) -> Sql<()>,
) -> Sql<QueueState> {
    ensure(c)?;
    if target.destination == "prepare" {
        return prepared::stage(c, &target.source.key, feed);
    }
    let replacing = target.destination == "play";
    let source = &target.source;
    let list = match target.destination.as_str() {
        "favorites" => "favorites".to_owned(),
        "queue" => shelf(&active(c)?),
        "named" => {
            // A catalog entry can disappear during a multi-target operation.
            cursor(c, &source.key)?;
            shelf(&source.key)
        }
        "play" => {
            activate(c, source)?;
            reset_shuffle(c)?;
            let list = shelf(&source.key);
            c.execute("DELETE FROM music_rows WHERE shelf=?", [&list])?;
            list
        }
        _ => return Err(rusqlite::Error::InvalidQuery),
    };
    let mut ordinal: i64 = c.query_row(
        "SELECT COALESCE(max(ordinal),-1)+1 FROM music_rows WHERE shelf=?",
        [&list],
        |r| r.get(0),
    )?;
    let mut added = 0;
    let mut seen = 0;
    let mut selected = None;
    feed(&mut |t| {
        let inserted = insert(c, &list, ordinal, t)?.is_some();
        if replacing && seen == target.index {
            selected = Some(if inserted {
                ordinal
            } else {
                c.query_row(
                    "SELECT ordinal FROM music_rows WHERE shelf=? AND item_key=?",
                    params![list, string(t, "key")],
                    |r| r.get(0),
                )?
            });
        }
        if inserted {
            ordinal += 1;
            added += 1;
        }
        seen += 1;
        Ok(())
    })?;
    if replacing {
        choose(
            c,
            &source.key,
            selected.ok_or(rusqlite::Error::InvalidQuery)?,
            false,
        )?;
    }
    if added > 0 {
        touch(c, &list)?;
    }
    state(c, added)
}
pub(super) fn transfer_selection(
    c: &Connection,
    s: &ListSelection,
    target: &QueueTarget,
) -> Sql<QueueState> {
    views::select(c, s)?;
    transfer(c, target, |emit| {
        let mut stmt = c.prepare_cached(
            "SELECT p.track FROM selected s CROSS JOIN music_payload p ON p.id=s.id ORDER BY s.n",
        )?;
        let mut rows = stmt.query([])?;
        while let Some(row) = rows.next()? {
            let raw: String = row.get(0)?;
            emit(&serde_json::from_str(&raw).map_err(|_| rusqlite::Error::InvalidQuery)?)?;
        }
        Ok(())
    })
}
pub(super) fn single(
    c: &Connection,
    source: Option<QueueSource>,
    track: &Value,
    keep: bool,
) -> Sql<()> {
    ensure(c)?;
    if let Some(q) = source {
        activate(c, &q)?
    }
    let key = active(c)?;
    let list = shelf(&key);
    let pos = match matching(c, &list, track)? {
        Some(pos) => pos,
        None => {
            let n = i64::from(count(c, &list)?);
            insert(c, &list, n, track)?;
            touch(c, &list)?;
            n
        }
    };
    choose(c, &key, pos, keep)
}
pub(super) fn switch(c: &Connection, key: &str, at: Option<u32>) -> Sql<()> {
    let q = c.query_row(
        "SELECT source,title FROM music_queues WHERE source=?",
        [key],
        |r| {
            Ok(QueueSource {
                key: r.get(0)?,
                title: r.get(1)?,
            })
        },
    )?;
    activate(c, &q)?;
    choose(c, key, at.map(i64::from).unwrap_or(cursor(c, key)?), false)
}

pub(super) fn next(c: &Connection, mode: u32, step: i32, auto: bool) -> Sql<bool> {
    let key = active(c)?;
    let list = shelf(&key);
    let n = i64::from(count(c, &list)?);
    if n == 0 {
        return Ok(false);
    }
    let at = cursor(c, &key)?;
    let pending: Option<i64> = if step > 0 {
        c.query_row(
            "SELECT ordinal FROM music_rows WHERE shelf=? AND priority IS NOT NULL
          ORDER BY priority LIMIT 1",
            [&list],
            |r| r.get(0),
        )
        .optional()?
    } else {
        None
    };
    let to = if mode == 2 {
        shuffle(c, &list, n, at, step, pending)?
    } else if auto && mode == 1 {
        at
    } else if let Some(i) = pending {
        i
    } else if mode == 3 && step > 0 && at == n - 1 {
        return Ok(false);
    } else {
        (at + i64::from(step)).rem_euclid(n)
    };
    choose(c, &key, to, false)?;
    Ok(true)
}
fn shuffle(
    c: &Connection,
    list: &str,
    n: i64,
    at: i64,
    step: i32,
    pending: Option<i64>,
) -> Sql<i64> {
    if step < 0 {
        while let Some((seq, id)) = c
            .query_row(
                "SELECT seq,id FROM shuffle_trail ORDER BY seq DESC LIMIT 1",
                [],
                |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)),
            )
            .optional()?
        {
            c.execute("DELETE FROM shuffle_trail WHERE seq=?", [seq])?;
            if let Some(i) = c
                .query_row(
                    "SELECT ordinal FROM music_rows WHERE shelf=? AND id=?",
                    params![list, id],
                    |r| r.get(0),
                )
                .optional()?
            {
                return Ok(i);
            }
        }
        return Ok((at + n - 1) % n);
    }
    let current: i64 = c.query_row(
        "SELECT id FROM music_rows WHERE shelf=? AND ordinal=?",
        params![list, at],
        |r| r.get(0),
    )?;
    c.execute("INSERT INTO shuffle_trail(id) VALUES(?)", [current])?;
    c.execute(
        "DELETE FROM shuffle_trail WHERE seq<=(SELECT max(seq)-100 FROM shuffle_trail)",
        [],
    )?;
    c.execute("INSERT OR IGNORE INTO shuffle_played VALUES(?)", [current])?;
    if let Some(i) = pending {
        return Ok(i);
    }
    let draw = || {
        c.query_row(
            "SELECT ordinal FROM music_rows WHERE shelf=? AND id NOT IN shuffle_played
         ORDER BY random() LIMIT 1",
            [list],
            |r| r.get::<_, i64>(0),
        )
        .optional()
    };
    if let Some(i) = draw()? {
        return Ok(i);
    }
    c.execute("DELETE FROM shuffle_played WHERE id<>?", [current])?;
    Ok(draw()?.unwrap_or(at))
}

#[module]
/// Playback sources, order, time checkpoints and priority edits.
pub struct Queues;
#[module]
impl Queues {
    /// Restore queue summaries and only the currently selected track.
    pub async fn restore() -> Result<QueueState, String> {
        change(|c| {
            reset_shuffle(c)?;
            state(c, 0)
        })
        .await
    }
    /// Persist a checkpoint only if the row and generation still match.
    pub async fn save_time(
        source: String,
        index: i32,
        generation: u32,
        seconds: f64,
    ) -> Result<(), String> {
        change(move |c| checkpoint(c, &source, index, generation, seconds)).await
    }
    /// Replace or extend a queue from a small explicit list.
    pub async fn transfer(tracks: Vec<Value>, target: QueueTarget) -> Result<QueueState, String> {
        change(move |c| transfer(c, &target, |emit| tracks.iter().try_for_each(emit))).await
    }
    /// Stream a database selection into a queue or favorites.
    pub async fn transfer_selection(
        selection: ListSelection,
        target: QueueTarget,
    ) -> Result<QueueState, String> {
        change(move |c| transfer_selection(c, &selection, &target)).await
    }
    /// Apply the immutable selection to an existing queue or accepted favorites.
    pub async fn apply_prepared(
        token: String,
        target: QueueTarget,
        slots: Vec<u32>,
    ) -> Result<QueueState, String> {
        change(move |c| prepared::apply(c, &token, &target, &slots)).await
    }
    /// Release the transient rows on dismiss, account change or completion.
    pub async fn discard_prepared(token: String) -> Result<(), String> {
        change(move |c| prepared::discard(c, &token)).await
    }
    /// Select one track without replacing the source.
    pub async fn single(
        source: Option<QueueSource>,
        track: Value,
        keep_time: bool,
    ) -> Result<QueueState, String> {
        change(move |c| {
            single(c, source, &track, keep_time)?;
            state(c, 0)
        })
        .await
    }
    /// Insert at the front or back of the priority group.
    pub async fn schedule(track: Value, first: bool) -> Result<QueueState, String> {
        change(move |c| {
            let added = schedule(c, &track, first)?;
            state(c, added)
        })
        .await
    }
    /// Resume a queue or select one ordinal.
    pub async fn select(
        key: String,
        generation: u32,
        index: Option<u32>,
    ) -> Result<QueueState, String> {
        change(move |c| {
            check(c, &key, generation)?;
            switch(c, &key, index)?;
            state(c, 0)
        })
        .await
    }
    /// Move a row, or delete it when no destination is given.
    pub async fn edit(
        key: String,
        generation: u32,
        from: u32,
        to: Option<u32>,
    ) -> Result<QueueState, String> {
        change(move |c| {
            check(c, &key, generation)?;
            edit(c, &key, from.into(), to.map(i64::from))?;
            state(c, 0)
        })
        .await
    }
    /// Clear the active queue or forget a previous source.
    pub async fn clear(key: String, generation: u32) -> Result<QueueState, String> {
        change(move |c| {
            check(c, &key, generation)?;
            if active(c)? == key {
                let list = shelf(&key);
                c.execute("DELETE FROM music_rows WHERE shelf=?", [&list])?;
                c.execute(
                    "UPDATE music_queues SET cursor=0,seconds=0 WHERE source=?",
                    [key],
                )?;
                touch(c, &list)?;
                reset_shuffle(c)?;
            } else {
                drop_source(c, &key)?;
            }
            state(c, 0)
        })
        .await
    }
    /// Preview the same queue decision as automatic advance, without consuming
    /// priorities, moving the cursor or creating a new shuffle history entry.
    pub async fn preview_next(mode: u32) -> Result<Option<QueueState>, String> {
        if mode == 2 {
            return Ok(None);
        }
        query(move |c| {
            let tx = c.unchecked_transaction()?;
            let result = if next(&tx, mode, 1, true)? {
                Some(state(&tx, 0)?)
            } else {
                None
            };
            tx.rollback()?;
            Ok(result)
        })
        .await
    }
    /// Resolve the next or previous playable row.
    pub async fn step(mode: u32, step: i32, auto: bool) -> Result<Option<QueueState>, String> {
        change(move |c| {
            if next(c, mode, step, auto)? {
                state(c, 0).map(Some)
            } else {
                Ok(None)
            }
        })
        .await
    }
    /// Start a new shuffle cycle.
    pub async fn reset_shuffle() -> Result<(), String> {
        query(reset_shuffle).await
    }
}
