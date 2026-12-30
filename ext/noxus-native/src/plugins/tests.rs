use super::*;
use base64::{Engine, engine::general_purpose::STANDARD};
use ed25519_dalek::{Signer, SigningKey};
use std::io::{Cursor, Write};
use zip::{ZipWriter, write::SimpleFileOptions};

const MANIFEST: &str = include_str!("../../../../tests/plugins/now-playing/manifest.json");
const JS: &str = include_str!("../../../../tests/plugins/now-playing/main.js");
fn pack(files: &[(&str, &str)]) -> Vec<u8> {
    let mut w = ZipWriter::new(Cursor::new(Vec::new()));
    for (name, data) in files {
        w.start_file(*name, SimpleFileOptions::default()).unwrap();
        w.write_all(data.as_bytes()).unwrap();
    }
    w.finish().unwrap().into_inner()
}

#[test]
fn open_install_and_author_signature() {
    let bytes = pack(&[("manifest.json", MANIFEST), ("main.js", JS)]);
    let meta = inspect_package(&bytes).unwrap();
    assert_eq!(meta["id"], "org.example.now-playing");
    assert!(meta.get("signer").is_none());
    let key = SigningKey::from_bytes(&[1; 32]);
    let index = format!(
        "{}  main.js\n{}  manifest.json\n",
        archive::hash(JS.as_bytes()),
        archive::hash(MANIFEST.as_bytes())
    );
    let proof=json!({"key":STANDARD.encode(key.verifying_key().to_bytes()),"signature":STANDARD.encode(key.sign(index.as_bytes()).to_bytes())}).to_string();
    let signed = |js| {
        pack(&[
            ("manifest.json", MANIFEST),
            ("main.js", js),
            ("signature.json", &proof),
        ])
    };
    assert!(inspect_package(&signed(JS)).unwrap()["signer"].is_string());
    assert!(inspect_package(&signed("function onEvent(){}")).is_err());
}

#[test]
fn inspect_checks_structure_without_executing_js() {
    let file = |source| pack(&[("manifest.json", MANIFEST), ("main.js", source)]);
    assert!(inspect_package(&file("throw Error('must not run')")).is_ok());
    assert!(inspect_package(&file("function ?")).is_err());
    assert!(
        inspect_package(&pack(&[
            ("manifest.json", MANIFEST),
            ("main.js", JS),
            ("../other", "x")
        ]))
        .is_err()
    );
    assert!(
        inspect_package(&pack(&[
            (
                "manifest.json",
                &MANIFEST.replace("playback.read", "filesystem")
            ),
            ("main.js", JS)
        ]))
        .is_err()
    );
    assert!(inspect_package(b"invalid").is_err());
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("too-large.echomod");
    fs::File::create(&path).unwrap().set_len(MAX + 1).unwrap();
    assert!(read_package(&path).is_err());
}

#[test]
fn separate_heaps_no_host_bindings_and_revocation() {
    let code = "let n=0;function onEvent(){ return {n:++n,available:[typeof fetch,typeof require,typeof process,typeof PluginStore,typeof globalThis.nsh]}}";
    let a = engine::start(code.into()).unwrap();
    let b = engine::start(code.into()).unwrap();
    let call = |t: &String| {
        serde_json::from_str::<Value>(&engine::send(t.clone(), "{}".into()).unwrap()).unwrap()
    };
    assert_eq!(call(&a)["available"], json!(vec!["undefined"; 5]));
    assert_eq!(call(&a)["n"], 2);
    assert_eq!(call(&b)["n"], 1);
    engine::stop(a.clone());
    assert!(engine::send(a, "{}".into()).is_err());
    engine::stop(b);
}

#[test]
fn interrupts_unresponsive_handler() {
    let token = engine::start("function onEvent(){while(true){}}".into()).unwrap();
    assert!(engine::send(token.clone(), "{}".into()).is_err());
    engine::stop(token);
}

#[test]
fn host_capabilities_fail_closed() {
    let mut m: Value = serde_json::from_str(MANIFEST).unwrap();
    m["features"] = json!(["future.capability"]);
    let bytes = pack(&[("manifest.json", &m.to_string()), ("main.js", JS)]);
    assert!(archive::parse(&bytes).is_err());
    m["features"] = json!(["assets.images"]);
    m["requires"] = json!([]);
    let package =
        archive::parse(&pack(&[("manifest.json", &m.to_string()), ("main.js", JS)])).unwrap();
    let key = "test.no.permissions";
    services::register(key, package).unwrap();
    assert!(services::image(key, "assets/test.png").is_err());
    assert!(services::exchange(key, "poll", String::new()).is_err());
    crate::RUNTIME.block_on(async {
        assert!(services::launch(key.into()).await.is_err());
        assert!(
            services::request(key.into(), "1".into(), json!({}))
                .await
                .is_err()
        );
    });
    services::release(key);
    assert!(services::exchange(key, "send", "{}".into()).is_err());
}
