use super::queues::*;
use super::views::*;
use super::*;

fn track(n: i64) -> Value {
    json!({"key":format!("song:{n}"),"id":n,"title":format!("曲目{n}"),
         "artist":if n%2==0{"AB / 测试 / AB"}else{"单数"},"duration":n,
         "hash":format!("HASH{n}"),"cover":"x".repeat(512)})
}
fn target(key: &str, index: u32) -> QueueTarget {
    QueueTarget {
        source: QueueSource {
            key: key.into(),
            title: key.into(),
        },
        destination: "play".into(),
        index,
    }
}
fn db() -> Connection {
    let c = Connection::open_in_memory().unwrap();
    c.execute_batch("PRAGMA foreign_keys=ON;").unwrap();
    c.execute_batch(SCHEMA).unwrap();
    c
}
fn replace(c: &Connection, key: &str, n: i64, index: u32) -> QueueState {
    transfer(c, &target(key, index), |emit| {
        for i in 1..=n {
            emit(&track(i))?;
        }
        Ok(())
    })
    .unwrap()
}
#[test]
fn deep_reads_query_and_bulk_without_unrelated_payloads() {
    let c = db();
    for i in 1..=10000 {
        insert(&c, "favorites", i, &track(i)).unwrap();
    }
    // Poison unselected payloads: a data path that decodes all rows will fail.
    c.execute(
        "UPDATE music_payload SET track='unreadable' WHERE id IN (1,9999)",
        [],
    )
    .unwrap();
    let mut v = LibraryView::all("favorites".into(), 0);
    assert_eq!(summary(&c, &v, "catalog:9600").unwrap().playing, 9599);
    assert_eq!(rows(&c, &v, 9599, 32).unwrap()[0]["track"]["id"], 9600);
    assert!(rows(&c, &v, 0, 129).is_err());
    assert!(rows(&c, &v, 0, 1).is_err());
    v.text = "aB".into();
    v.sort = -5;
    let m = summary(&c, &v, "catalog:4000").unwrap();
    assert_eq!((m.total, m.length, m.playing), (10000, 5000, 3000));
    // Multiple deep windows in the same filtered order share one index.
    let changes = c.total_changes();
    assert_eq!(rows(&c, &v, 3000, 12).unwrap()[0]["track"]["id"], 4000);
    assert_eq!(rows(&c, &v, 3012, 12).unwrap()[0]["track"]["id"], 3976);
    assert_eq!(c.total_changes(), changes);
    let mut alternate = v.clone();
    alternate.sort = 5;
    assert_eq!(
        rows(&c, &alternate, 3000, 12).unwrap()[0]["track"]["id"],
        6002
    );
    assert_eq!(rows(&c, &v, 3000, 12).unwrap()[0]["track"]["id"], 4000);
    let s = ListSelection {
        view: v.clone(),
        inverted: true,
        indices: vec![0, 4999],
    };
    let q = transfer_selection(&c, &s, &target("favorites", 1)).unwrap();
    assert_eq!((q.active.count, q.active.index), (4998, 1));
    assert_eq!(q.track.unwrap()["id"], 9996);
    toggle(&c, &track(1)).unwrap();
    assert!(rows(&c, &v, 5, 12).is_err());
    assert!(transfer_selection(&c, &s, &target("favorites", 0)).is_err());
    assert_eq!(state(&c, 0).unwrap().active.count, 4998);
}
#[test]
fn history_ledger_and_bounded_statistics() {
    let c = db();
    for i in 1..=1100 {
        play(&c, &track(i), 1_800_000_000_000 + i).unwrap();
    }
    let mut t = track(3);
    t["versionId"] = json!("9007199254740993");
    play(&c, &t, 1_800_000_001_101).unwrap();
    listen(&c, "catalog:9007199254740993", 63000).unwrap();
    t["key"] = json!("cloud:449");
    t["title"] = json!("新版");
    play(&c, &t, 1_800_000_001_102).unwrap();
    let mut v = LibraryView::all("history".into(), version(&c, "history").unwrap());
    assert_eq!(count(&c, "history").unwrap(), 1101);
    assert_eq!(
        summary(&c, &v, "catalog:9007199254740993").unwrap().length,
        1000
    );
    assert_eq!(rows(&c, &v, 997, 32).unwrap().len(), 3);
    assert!(rows(&c, &v, 1000, 32).unwrap().is_empty());
    assert_eq!(summary(&c, &v, "catalog:1").unwrap().playing, -1);
    let chart = stats(&c).unwrap();
    assert_eq!(chart["count"], 1000);
    assert_eq!(chart["total"], 1001);
    assert_eq!(chart["listened"], 63000);
    assert_eq!(chart["top"].as_array().unwrap().len(), 12);
    assert_eq!(chart["top"][0]["track"]["title"], "新版");
    assert_eq!(chart["artists"][0]["plays"], 501);
    v.text = "新版".into();
    let s = ListSelection {
        view: v,
        inverted: true,
        indices: vec![],
    };
    assert_eq!(remove(&c, &s).unwrap(), 1);
    assert!(remove(&c, &s).is_err());
    listen(&c, "catalog:9007199254740993", 99).unwrap();
    assert_eq!(stats(&c).unwrap()["listened"], 0);
    assert_eq!(count(&c, "history").unwrap(), 1100);
}
#[test]
fn reorder_priority_resume_and_reopen() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path().join("noxus.db");
    let c = crate::storage::open(&path, crate::storage::DATA).unwrap();
    let q = replace(&c, "a", 5000, 10);
    checkpoint(&c, "a", 10, q.active.generation, 42.).unwrap();
    edit(&c, "a", 10, 4096.into()).unwrap();
    checkpoint(&c, "a", 10, q.active.generation, 1.).unwrap();
    assert_eq!(schedule(&c, &track(11), false).unwrap(), 0);
    schedule(&c, &track(3), false).unwrap();
    schedule(&c, &track(5001), true).unwrap();
    let q = state(&c, 0).unwrap();
    assert_eq!(q.time, 42.);
    assert_eq!(q.track.unwrap()["id"], 11);
    drop(c);
    let c = crate::storage::open(&path, crate::storage::DATA).unwrap();
    assert_eq!(state(&c, 0).unwrap().time, 42.);
    assert!(next(&c, 1, 1, true).unwrap());
    assert_eq!(state(&c, 0).unwrap().track.unwrap()["id"], 11);
    next(&c, 2, 1, false).unwrap();
    assert_eq!(state(&c, 0).unwrap().track.unwrap()["id"], 5001);
    next(&c, 0, 1, false).unwrap();
    assert_eq!(state(&c, 0).unwrap().track.unwrap()["id"], 3);
    for key in ["b", "c", "d", "e"] {
        replace(&c, key, 5, 2);
    }
    let q = state(&c, 0).unwrap();
    assert_eq!(
        q.history
            .iter()
            .map(|q| q.source.key.as_str())
            .collect::<Vec<_>>(),
        ["d", "c", "b"]
    );
    assert_eq!(count(&c, "queue/a").unwrap(), 0);
    assert_eq!(
        c.query_row("SELECT count(*) FROM music_payload", [], |r| r
            .get::<_, i64>(0))
            .unwrap(),
        20
    );
}
#[test]
fn shuffle_respects_priority_append_and_previous() {
    let c = db();
    replace(&c, "default", 8, 0);
    schedule(&c, &track(6), false).unwrap();
    next(&c, 2, 1, false).unwrap();
    let mut order = vec![1, 6];
    assert_eq!(state(&c, 0).unwrap().track.unwrap()["id"], 6);
    let mut append = target("unused", 0);
    append.destination = "queue".into();
    transfer(&c, &append, |emit| emit(&track(9))).unwrap();
    for _ in 2..9 {
        next(&c, 2, 1, false).unwrap();
        let n = state(&c, 0).unwrap().track.unwrap()["id"].as_i64().unwrap();
        assert!(!order.contains(&n));
        order.push(n);
    }
    for i in (0..8).rev() {
        next(&c, 2, -1, false).unwrap();
        assert_eq!(state(&c, 0).unwrap().track.unwrap()["id"], order[i]);
    }
}

fn stage_songs(c: &Connection, key: &str, ids: &[i64]) {
    let mut dest = target(key, 0);
    dest.destination = "prepare".into();
    let snapshot = transfer(c, &dest, |emit| {
        for &n in ids {
            let mut t = track(n);
            t["albumKey"] = json!("9007199254740999");
            t["versionId"] = json!((9007199254740993_i64 + n).to_string());
            emit(&t)?;
        }
        Ok(())
    })
    .unwrap();
    assert_eq!(snapshot.added as usize, ids.len());
}

#[test]
fn prepared_retry_preserves_ids_and_selection_until_discarded() {
    let c = db();
    stage_songs(&c, "first", &[4, 7, 8]);
    stage_songs(&c, "second", &[2]);
    let songs = prepared::inputs(&c, "first", &[2, 0]).unwrap();
    assert_eq!(songs[0].song_id, 9007199254741001);
    assert_eq!(songs[1].album_id, 9007199254740999);
    assert_eq!(songs[1].hash, "HASH4");
    assert!(prepared::inputs(&c, "first", &[0; 301]).is_err());
    assert!(prepared::inputs(&c, "first", &[3]).is_err());
    prepared::remember_targets(&c, "first", "user", &["10".to_owned()]).unwrap();
    assert!(prepared::known_target(&c, "first", "user", "10").unwrap());
    assert!(!prepared::known_target(&c, "first", "other", "10").unwrap());
    assert!(!prepared::known_target(&c, "second", "user", "10").unwrap());
    prepared::discard(&c, "first").unwrap();
    assert!(!prepared::known_target(&c, "first", "user", "10").unwrap());
    assert!(prepared::inputs(&c, "first", &[1]).is_err());
    assert_eq!(
        prepared::inputs(&c, "second", &[0]).unwrap()[0].title,
        "曲目2"
    );
}

#[test]
fn prepared_batch_keeps_cursor_time_and_pending_order() {
    let c = db();
    replace(&c, "saved", 1, 0);
    replace(&c, "current", 4, 1);
    c.execute(
        "UPDATE music_queues SET seconds=45 WHERE source='current'",
        [],
    )
    .unwrap();
    let mut dest = target("saved", 0);
    for (op, ids) in [
        ("named", &[5, 6][..]),
        ("pending", &[5, 6]),
        ("pending", &[7]),
        ("next", &[2, 8, 4, 8]),
    ] {
        dest.destination = op.into();
        stage_songs(&c, "songs", ids);
        let state = prepared::apply(&c, "songs", &dest, &[]).unwrap();
        assert_eq!(state.active.source.key, "current");
        assert_eq!(state.track.unwrap()["id"], 2);
        assert_eq!(state.time, 45.);
        prepared::discard(&c, "songs").unwrap();
    }
    let keys = |name: &str| {
        c.prepare("SELECT item_key FROM music_rows WHERE shelf=? ORDER BY ordinal")
            .unwrap()
            .query_map([name], |row| row.get::<_, String>(0))
            .unwrap()
            .collect::<Sql<Vec<_>>>()
            .unwrap()
    };
    assert_eq!(keys("queue/saved"), ["song:1", "song:5", "song:6"]);
    assert_eq!(
        keys("queue/current"),
        [1, 2, 8, 4, 5, 6, 7, 3].map(|i| format!("song:{i}"))
    );
    dest.destination = "named".into();
    dest.source.key = "deleted".into();
    stage_songs(&c, "songs", &[9]);
    assert!(prepared::apply(&c, "songs", &dest, &[]).is_err());
}
