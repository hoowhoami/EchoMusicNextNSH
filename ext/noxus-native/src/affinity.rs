// Persist domain counters only. Never store playback URLs, paths or query strings.
use crate::storage::{background, run};
use rusqlite::{Connection, params};
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    sync::{
        Mutex,
        atomic::{AtomicBool, Ordering},
    },
};
use url::Url;
static SORT: AtomicBool = AtomicBool::new(!cfg!(target_os = "macos"));
pub fn enable(v: bool) {
    SORT.store(v, Ordering::Release)
}
fn network() -> String {
    if std::env::var_os("NOXUS_TEST_ROOT").is_some() {
        return String::new();
    }
    #[cfg(target_os = "macos")]
    {
        unsafe extern "C" {
            fn noxus_network_name() -> *mut std::ffi::c_char;
            fn free(ptr: *mut std::ffi::c_void);
        }
        unsafe {
            let ptr = noxus_network_name();
            if !ptr.is_null() {
                let name = std::ffi::CStr::from_ptr(ptr).to_string_lossy().into_owned();
                free(ptr.cast());
                return name;
            }
        }
        String::new()
    }
    #[cfg(not(target_os = "macos"))]
    {
        // Route lookup only. No packet is sent.
        (|| {
            let socket = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
            socket.connect("192.0.2.1:9").ok()?;
            let std::net::IpAddr::V4(v) = socket.local_addr().ok()?.ip() else {
                return None;
            };
            let [a, b, c, _] = v.octets();
            Some(format!("{a}.{b}.{c}.0/24"))
        })()
        .unwrap_or_default()
    }
}
fn schema(db: &Connection) -> rusqlite::Result<()> {
    db.execute_batch("CREATE TABLE IF NOT EXISTS domain_scores(network TEXT,domain TEXT,score INTEGER NOT NULL,failures INTEGER NOT NULL,PRIMARY KEY(network,domain)) WITHOUT ROWID;")
}
fn update(db: &Connection, network: &str, domain: &str, ok: bool) -> rusqlite::Result<()> {
    schema(db)?;
    db.execute("INSERT INTO domain_scores VALUES(?1,?2,?3,1-?3) ON CONFLICT(network,domain) DO UPDATE SET score=CASE WHEN ?3 THEN score+1 ELSE max(0,score-(failures>0)) END,failures=CASE WHEN ?3 THEN 0 ELSE failures+1 END",params![network,domain,ok])?;
    Ok(())
}
pub async fn scores(reset: bool) -> Result<Value, String> {
    background(move||{
 let current=network();
 run(false,|db|{
 schema(db)?;
 if reset{db.execute("DELETE FROM domain_scores",[])?;}
 let mut groups:BTreeMap<String,Vec<Value>>=BTreeMap::new();
 if !current.is_empty(){groups.entry(current.clone()).or_default();}
 let mut stmt=db.prepare("SELECT network,domain,score,failures FROM domain_scores ORDER BY score DESC,domain")?;
 let mut rows=stmt.query([])?;
 while let Some(row)=rows.next()?{
 let network:String=row.get(0)?;
 groups.entry(network).or_default().push(json!({"domain":row.get::<_,String>(1)?,"score":row.get::<_,i64>(2)?,"failures":row.get::<_,i64>(3)?}));
 }
 Ok(json!({"current":current,"groups":groups.into_iter().map(|(name,rows)|json!({"name":name,"rows":rows})).collect::<Vec<_>>() }))
 })
 }).await
}
fn domain(url: &str) -> Option<(String, &str)> {
    let parsed = Url::parse(url).ok()?;
    let name = parsed.domain()?;
    if !name.contains('.')
        || !matches!(parsed.scheme(), "http" | "https")
        || !parsed.username().is_empty()
        || parsed.password().is_some()
    {
        return None;
    }
    let tail = url.split_once("://")?.1;
    Some((
        name.to_owned(),
        &tail[tail.find(['/', '?', '#']).unwrap_or(tail.len())..],
    ))
}
fn rank(db: &Connection, network: &str, original: &str, meta: &Value) -> rusqlite::Result<String> {
    schema(db)?;
    let mut stmt = db.prepare("SELECT domain,score FROM domain_scores WHERE network=?")?;
    let scores = stmt
        .query_map([network], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))
        })?
        .collect::<rusqlite::Result<BTreeMap<_, _>>>()?;
    if scores.values().sum::<i64>() <= 20 {
        return Ok(original.into());
    }
    let Some((name, suffix)) = domain(original) else {
        return Ok(original.into());
    };
    let mut best = original;
    let mut weight = scores.get(&name).copied().unwrap_or(0);
    for candidate in ["urls", "backup_urls"]
        .iter()
        .flat_map(|k| meta[*k].as_array().into_iter().flatten())
        .filter_map(Value::as_str)
    {
        let Some((name, other)) = domain(candidate) else {
            continue;
        };
        if suffix != other || original.starts_with("https:") && !candidate.starts_with("https:") {
            continue;
        }
        let score = scores.get(&name).copied().unwrap_or(0);
        if score > weight {
            weight = score;
            best = candidate
        }
    }
    Ok(best.into())
}
pub struct Attempt {
    network: String,
    domain: String,
    success: bool,
    failed: bool,
}
pub fn choose(url: String, meta: &Value) -> (String, Option<Attempt>) {
    if !meta["urls"].is_array() || domain(&url).is_none() {
        return (url, None);
    }
    let network = network();
    if network.is_empty() {
        return (url, None);
    }
    let chosen = if SORT.load(Ordering::Acquire) {
        run(false, |db| rank(db, &network, &url, meta)).unwrap_or(url)
    } else {
        url
    };
    let attempt = domain(&chosen).map(|(domain, _)| Attempt {
        network,
        domain,
        success: false,
        failed: false,
    });
    (chosen, attempt)
}
static ATTEMPT: Mutex<Option<(u32, Attempt)>> = Mutex::new(None);
pub fn begin(seq: u32, attempt: Option<Attempt>) {
    *ATTEMPT.lock().unwrap() = attempt.map(|v| (seq, v))
}
pub fn observe(seq: u32, success: bool) {
    let mut active = ATTEMPT.lock().unwrap();
    let Some((id, a)) = active.as_mut() else {
        return;
    };
    if *id != seq || a.failed || success && a.success {
        return;
    }
    if success {
        a.success = true
    } else {
        a.failed = true
    }
    let name = a.network.clone();
    let host = a.domain.clone();
    drop(active);
    let _ = run(false, |db| update(db, &name, &host, success));
}
#[test]
fn counters_threshold_and_same_resource() {
    let db = Connection::open_in_memory().unwrap();
    let url = "https://one.example/track?key=abc";
    let meta = json!({"urls":[url,"https://two.example/track?key=abc","https://other.example/track?key=wrong"]});
    for _ in 0..20 {
        update(&db, "A", "two.example", true).unwrap();
    }
    assert_eq!(rank(&db, "A", url, &meta).unwrap(), url);
    update(&db, "A", "two.example", true).unwrap();
    update(&db, "A", "two.example", false).unwrap();
    assert_eq!(
        rank(&db, "A", url, &meta).unwrap(),
        "https://two.example/track?key=abc"
    );
    assert_eq!(rank(&db, "B", url, &meta).unwrap(), url);
    update(&db, "A", "two.example", false).unwrap();
    assert_eq!(rank(&db, "A", url, &meta).unwrap(), url);
    for _ in 0..22 {
        update(&db, "A", "other.example", true).unwrap();
    }
    assert_eq!(
        rank(&db, "A", url, &meta).unwrap(),
        "https://two.example/track?key=abc"
    );
}
