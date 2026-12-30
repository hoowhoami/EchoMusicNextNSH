use super::*;

#[derive(JsObject, Clone)]
pub struct LibraryView {
    pub shelf: String,
    pub text: String,
    pub sort: i32,
    pub generation: u32,
}
#[derive(JsObject)]
pub struct ListSummary {
    pub total: u32,
    pub length: u32,
    pub playing: i32,
    pub latest: f64,
    pub generation: u32,
}
#[derive(JsObject)]
pub struct ListSelection {
    pub view: LibraryView,
    // Inverted selections encode "all except" without a vector of every row.
    pub inverted: bool,
    pub indices: Vec<u32>,
}

const RECENT: &str = "SELECT * FROM music_rows WHERE shelf='history' ORDER BY ordinal LIMIT 1000";

impl LibraryView {
    pub fn all(shelf: String, generation: u32) -> Self {
        Self {
            shelf,
            text: String::new(),
            sort: 0,
            generation,
        }
    }
    fn order(&self) -> Sql<String> {
        let col = match self.sort.unsigned_abs() {
            0 | 1 => "ordinal",
            2 => "title COLLATE NOCASE",
            3 => "artist COLLATE NOCASE",
            4 => "album COLLATE NOCASE",
            5 => "duration",
            _ => return Err(rusqlite::Error::InvalidQuery),
        };
        let dir = if self.sort < 0 { "DESC" } else { "ASC" };
        Ok(if col == "ordinal" {
            format!("ordinal {dir}")
        } else {
            format!("{col} {dir},ordinal")
        })
    }
    fn from(&self) -> String {
        let table = if self.shelf == "history" {
            format!("({RECENT})")
        } else {
            "music_rows".to_owned()
        };
        format!("FROM {table} WHERE shelf=?1 AND (?2='' OR instr(terms,?2)>0)")
    }
    fn needle(&self) -> String {
        self.text.trim().to_lowercase()
    }
    fn natural(&self) -> bool {
        matches!(self.sort, 0 | 1) && self.text.trim().is_empty()
    }

    // One replaceable, connection-local index for a filtered or sorted
    // window. Keep only row IDs in SQLite's temp store. Browsing the
    // ordinary list uses music_order directly, without building an index.
    fn projection(&self, c: &Connection, generation: u32) -> Sql<u32> {
        let needle = self.needle();
        let cached = c.prepare_cached(
            "SELECT length FROM projection_spec WHERE shelf=? AND generation=? AND needle=? AND sort=?"
        )?.query_row(params![self.shelf,generation,needle,self.sort], |r| r.get(0)).optional()?;
        if let Some(length) = cached {
            return Ok(length);
        }
        let sql = format!(
            "INSERT INTO projection SELECT row_number() OVER(ORDER BY {})-1,id {}",
            self.order()?,
            self.from()
        );
        // The storage mutex spans the call. Clear the descriptor first so
        // a failed query cannot make a later reader accept a partial index.
        c.execute_batch("DELETE FROM projection_spec; DELETE FROM projection;")?;
        let length = c
            .prepare_cached(&sql)?
            .execute(params![self.shelf, needle])? as u32;
        c.execute(
            "INSERT INTO projection_spec VALUES(?,?,?,?,?)",
            params![self.shelf, generation, needle, self.sort, length],
        )?;
        Ok(length)
    }
    pub(super) fn check(&self, c: &Connection) -> Sql<()> {
        if version(c, &self.shelf)? != self.generation {
            return Err(rusqlite::Error::InvalidQuery);
        }
        Ok(())
    }
}
pub fn summary(c: &Connection, v: &LibraryView, current: &str) -> Sql<ListSummary> {
    let generation = version(c, &v.shelf)?;
    let mut total = count(c, &v.shelf)?;
    let latest = if v.shelf == "history" {
        total = total.min(1000);
        c.query_row(
            "SELECT played FROM music_rows WHERE shelf='history' ORDER BY ordinal LIMIT 1",
            [],
            |r| r.get::<_, f64>(0),
        )
        .optional()?
        .unwrap_or_default()
    } else {
        0.
    };
    let length = if v.natural() {
        total
    } else {
        v.projection(c, generation)?
    };
    let playing = if current.is_empty() || length == 0 {
        -1
    } else if v.natural() {
        // Ordinals may have gaps. Count only index entries before the
        // first matching version, respecting the recent-history cutoff.
        let ordinal: Option<i64> = c.query_row(
            "SELECT MIN(ordinal) FROM music_rows WHERE shelf=? AND identity=?",
            params![v.shelf, current],
            |r| r.get(0),
        )?;
        if let Some(ordinal) = ordinal {
            let index: u32 = c.query_row(
                "SELECT COUNT(*) FROM music_rows WHERE shelf=? AND ordinal<?",
                params![v.shelf, ordinal],
                |r| r.get(0),
            )?;
            if index < length { index as i32 } else { -1 }
        } else {
            -1
        }
    } else {
        c.query_row(
            "SELECT p.n FROM projection p JOIN music_rows r ON r.id=p.id
             WHERE r.shelf=? AND r.identity=? ORDER BY p.n LIMIT 1",
            params![v.shelf, current],
            |r| r.get(0),
        )
        .optional()?
        .unwrap_or(-1)
    };
    Ok(ListSummary {
        total,
        length,
        playing,
        latest,
        generation,
    })
}
pub fn rows(c: &Connection, v: &LibraryView, start: u32, size: u32) -> Sql<Vec<Value>> {
    if size > 128 {
        return Err(rusqlite::Error::InvalidQuery);
    }
    v.check(c)?;
    // Resolve the window before looking up any metadata or payload.
    // Queues have contiguous ordinals. Favorites, history and files allow
    // gaps, so use a covering index for the offset in those collections.
    let (window, size) = if !v.natural() {
        v.projection(c, v.generation)?;
        (
            "SELECT n,id FROM projection WHERE n>=?2 ORDER BY n LIMIT ?3",
            size,
        )
    } else if v.shelf.starts_with("queue/") {
        (
            "SELECT ordinal AS n,id FROM music_rows WHERE shelf=?1 AND ordinal>=?2 ORDER BY ordinal LIMIT ?3",
            size,
        )
    } else {
        let size = if v.shelf == "history" {
            size.min(1000u32.saturating_sub(start))
        } else {
            size
        };
        (
            "SELECT ordinal AS n,id FROM music_rows WHERE shelf=?1 ORDER BY ordinal LIMIT ?3 OFFSET ?2",
            size,
        )
    };
    let sql = format!(
        "WITH window AS MATERIALIZED ({window})
        SELECT r.ordinal,
               CASE WHEN r.priority IS NOT NULL THEN r.priority=(
                   SELECT min(priority) FROM music_rows WHERE shelf=?1 AND priority IS NOT NULL
               ) END, p.track
          FROM window w CROSS JOIN music_rows r ON r.id=w.id
          CROSS JOIN music_payload p ON p.id=w.id
          ORDER BY w.n"
    );
    let mut stmt = c.prepare_cached(&sql)?;
    let result = stmt
        .query_map(params![v.shelf, start, size], |r| {
            let raw: String = r.get(2)?;
            let mut row =
                json!({"ordinal":r.get::<_,i64>(0)?,"priority":r.get::<_,Option<i64>>(1)?});
            row["track"] = serde_json::from_str(&raw).map_err(|_| rusqlite::Error::InvalidQuery)?;
            Ok(row)
        })?
        .collect::<Sql<Vec<_>>>()?;
    #[cfg(debug_assertions)]
    super::fixtures::observe(&v.shelf, start, result.len());
    Ok(result)
}

// A transaction-local selection. Row numbers refer to the order visible
// when the user opened the drawer; mutations require the same generation.
pub(super) fn select(c: &Connection, s: &ListSelection) -> Sql<()> {
    let v = &s.view;
    v.check(c)?;
    c.execute_batch(
        "CREATE TEMP TABLE IF NOT EXISTS selected(n INTEGER PRIMARY KEY,id INTEGER NOT NULL);
                     DELETE FROM selected;
                     CREATE TEMP TABLE IF NOT EXISTS selected_indices(n INTEGER PRIMARY KEY);
                     DELETE FROM selected_indices;",
    )?;
    if !s.indices.is_empty() {
        let mut stmt = c.prepare_cached("INSERT OR IGNORE INTO selected_indices VALUES(?)")?;
        for n in &s.indices {
            stmt.execute([n])?;
        }
    }
    let sql = format!(
        "INSERT INTO selected SELECT n,id FROM (
          SELECT row_number() OVER(ORDER BY {})-1 AS n,id {}
        ) WHERE (n IN (SELECT n FROM selected_indices))<>?3",
        v.order()?,
        v.from()
    );
    c.execute(&sql, params![v.shelf, v.needle(), s.inverted])?;
    Ok(())
}
pub fn remove(c: &Connection, s: &ListSelection) -> Sql<u32> {
    if s.view.shelf != "history" {
        return Err(rusqlite::Error::InvalidQuery);
    }
    select(c, s)?;
    let changed = c.execute(
        "DELETE FROM music_rows WHERE shelf='history' AND id IN (SELECT id FROM selected)",
        [],
    )?;
    if changed != 0 {
        touch(c, "history")?
    }
    Ok(changed as u32)
}

pub fn stats(c: &Connection) -> Sql<Value> {
    let (count, total, listened, replayed): (u32, i64, i64, u32) = c.query_row(
        &format!(
            "SELECT COUNT(*),COALESCE(SUM(plays),0),COALESCE(SUM(listened),0),
            COALESCE(SUM(plays>1),0) FROM ({RECENT})"
        ),
        [],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
    )?;
    let mut hours = [0u32; 24];
    let mut days = std::collections::BTreeMap::<String, u32>::new();
    let mut timing=c.prepare(&format!("SELECT strftime('%H',played/1000,'unixepoch','localtime'),
        date(played/1000,'unixepoch','localtime'),count(*) FROM ({RECENT}) WHERE played>0 GROUP BY 1,2"))?;
    let mut times = timing.query([])?;
    while let Some(row) = times.next()? {
        let h: String = row.get(0)?;
        let n: u32 = row.get(2)?;
        if let Ok(i) = h.parse::<usize>()
            && i < 24
        {
            hours[i] += n;
        }
        *days.entry(row.get(1)?).or_default() += n;
    }
    let mut ranks = c.prepare(&format!(
        "WITH RECURSIVE parts(id,plays,name,tail) AS (
        SELECT id,plays,'',coalesce(nullif(artist,''),'未知歌手') || ' / ' FROM ({RECENT})
        UNION ALL
        SELECT id,plays,trim(substr(tail,1,instr(tail,' / ')-1)),substr(tail,instr(tail,' / ')+3)
            FROM parts WHERE tail<>''
        ) SELECT name,sum(plays) AS plays,count(*) AS songs
          FROM (SELECT DISTINCT id,name,plays FROM parts WHERE name<>'')
          GROUP BY name ORDER BY plays DESC,songs DESC,name LIMIT 12"
    ))?;
    let artists=ranks.query_map([],|r|Ok(json!({"name":r.get::<_,String>(0)?,"plays":r.get::<_,i64>(1)?,"songs":r.get::<_,u32>(2)?})))?.collect::<Sql<Vec<_>>>()?;
    let mut best=c.prepare(&format!("WITH best AS MATERIALIZED (
        SELECT id,played,plays FROM ({RECENT}) ORDER BY plays DESC,played DESC,ordinal LIMIT 12)
        SELECT b.played,b.plays,p.track FROM best b CROSS JOIN music_payload p ON p.id=b.id ORDER BY b.plays DESC,b.played DESC,b.id DESC"))?;
    let top = best
        .query_map([], |r| {
            let t: String = r.get(2)?;
            let track: Value =
                serde_json::from_str(&t).map_err(|_| rusqlite::Error::InvalidQuery)?;
            Ok(json!({"track":track,"playedAt":r.get::<_,i64>(0)?,"plays":r.get::<_,i64>(1)?}))
        })?
        .collect::<Sql<Vec<_>>>()?;
    Ok(
        json!({"count":count,"total":total,"listened":listened,"replayed":replayed,
        "hours":hours,"dates":days,"artists":artists,"top":top}),
    )
}
