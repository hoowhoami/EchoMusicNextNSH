//! One prompt per service event and identity. Waiters own their typed request
//! factories; the UI never sees the event ID, credentials or browser proof.
mod browser;
use crate::{
    RUNTIME,
    catalog::{error_text, raw, request_identity},
};
use echo_api::{
    Request,
    module::{get_verify_info, verify_user_info},
    util::request::Identity,
};
use nsh_core::prelude::*;
use serde_json::{Value, json};
use std::{
    collections::VecDeque,
    sync::{LazyLock, Mutex},
};
use tokio::sync::{oneshot, watch};
use uuid::Uuid;

type Outcome = Result<(), String>;
struct Group {
    id: String,
    event: String,
    identity: Identity,
    login: Option<String>,
    waiters: Vec<oneshot::Sender<Outcome>>,
    state: &'static str,
    info: Value,
    error: String,
    browser: Option<tokio::task::AbortHandle>,
    generation: u32,
}
impl Group {
    fn stop_browser(&mut self) {
        if let Some(handle) = self.browser.take() {
            handle.abort()
        }
        self.generation = self.generation.wrapping_add(1);
    }
    fn finish(mut self, result: Outcome) {
        self.stop_browser();
        for tx in self.waiters.drain(..) {
            let _ = tx.send(result.clone());
        }
    }
    fn matches(&self, event: &str, identity: &Identity, login: Option<&str>) -> bool {
        self.event == event
            && self.login.as_deref() == login
            && self.identity.userid == identity.userid
            && self.identity.token == identity.token
            && self.identity.mid == identity.mid
            && self.identity.dfid == identity.dfid
    }
    fn public(&self) -> Value {
        json!({"id":self.id,"state":self.state,"error":self.error,
           "provider":self.info["provider"],"message":self.info["display_message"],
           "vendor":self.info["vendor"],"kind":self.info["verification_type"],
           "attempt":self.login,"browser":self.browser.is_some()})
    }
}
#[derive(Default)]
struct Queue {
    pending: VecDeque<Group>,
    confirming: Option<Group>,
    expired: Option<String>,
    last_expiry: Option<std::time::Instant>,
}
impl Queue {
    fn add(
        &mut self,
        event: String,
        identity: Identity,
        login: Option<&str>,
    ) -> Result<oneshot::Receiver<Outcome>, String> {
        if event.trim().is_empty()
            || event.len() > 4096
            || self.pending.iter().map(|g| g.waiters.len()).sum::<usize>() >= 128
        {
            return Err("无法发起安全验证".into());
        }
        let (tx, rx) = oneshot::channel();
        if let Some(g) = self
            .pending
            .iter_mut()
            .find(|g| g.matches(&event, &identity, login))
        {
            g.waiters.push(tx)
        } else {
            self.pending.push_back(Group {
                id: Uuid::new_v4().to_string(),
                event,
                identity,
                login: login.map(str::to_owned),
                waiters: vec![tx],
                state: "new",
                info: Value::Null,
                error: String::new(),
                browser: None,
                generation: 0,
            });
        }
        Ok(rx)
    }
    fn active(&mut self, id: &str) -> Result<&mut Group, String> {
        self.pending
            .front_mut()
            .filter(|g| g.id == id)
            .ok_or_else(|| "验证已结束".into())
    }
}
static QUEUE: LazyLock<Mutex<Queue>> = LazyLock::new(Default::default);
static CHANGES: LazyLock<watch::Sender<u32>> = LazyLock::new(|| watch::channel(1).0);
fn changed() {
    CHANGES.send_modify(|v| *v = v.wrapping_add(1));
}

pub(crate) async fn suspend(
    event: String,
    identity: Identity,
    login: Option<&str>,
) -> Result<(), String> {
    let rx = {
        let mut q = QUEUE.lock().unwrap();
        if login.is_none() {
            let current = request_identity(false)?;
            if current.userid != identity.userid
                || current.mid != identity.mid
                || current.token != identity.token
            {
                return Err("账号已切换，请重试".into());
            }
        }
        let rx = q.add(event, identity, login)?;
        changed();
        rx
    };
    // Cancellation can occur between the HTTP response and enqueue. Check
    // outside the queue lock: Session.cancel acquires LOGIN before QUEUE.
    if let Some(id) = login
        && crate::account::check_attempt(id).is_err()
    {
        cancel_attempt(id);
    }
    rx.await.unwrap_or_else(|_| Err("验证已取消".into()))
}

pub(crate) fn cancel_attempt(id: &str) {
    let mut q = QUEUE.lock().unwrap();
    let mut i = 0;
    while i < q.pending.len() {
        if q.pending[i].login.as_deref() == Some(id) {
            q.pending
                .remove(i)
                .unwrap()
                .finish(Err("登录已取消".into()));
            changed();
        } else {
            i += 1
        }
    }
}

// A failed sign-in should never evict a valid local account. Only
// current-account authentication errors may request reauthentication.
pub(super) fn expired(identity: &Identity) {
    let mut q = QUEUE.lock().unwrap();
    if identity.userid == 0
        || q.expired.is_some()
        || q.last_expiry.is_some_and(|t| t.elapsed().as_secs() < 5)
    {
        return;
    }
    if request_identity(false).is_ok_and(|v| {
        v.userid == identity.userid && v.token == identity.token && v.t1 == identity.t1
    }) {
        q.expired = Some(Uuid::new_v4().to_string());
        q.last_expiry = Some(std::time::Instant::now());
        changed()
    }
}
pub(crate) fn session_changed(signed_in: bool) {
    let mut q = QUEUE.lock().unwrap();
    q.expired = None;
    q.last_expiry = None;
    for g in q.pending.drain(..) {
        g.finish(Err("账号已切换，请重试".into()))
    }
    if let Some(g) = q.confirming.take() {
        let valid = signed_in
            && g.login.is_none()
            && request_identity(false).is_ok_and(|v| {
                v.userid != 0 && (g.identity.userid == 0 || v.userid == g.identity.userid)
            });
        g.finish(if valid {
            Ok(())
        } else {
            Err("登录状态已变更，请重新操作".into())
        });
    }
    changed()
}

fn cancel(id: &str) {
    let mut q = QUEUE.lock().unwrap();
    if q.expired.as_deref() == Some(id) {
        q.expired = None;
        changed();
        return;
    }
    if q.pending.front().is_some_and(|g| g.id == id) {
        q.pending
            .pop_front()
            .unwrap()
            .finish(Err("验证已取消".into()));
        changed()
    }
}
fn failed(id: &str, error: String) {
    if let Ok(g) = QUEUE.lock().unwrap().active(id) {
        g.error = error;
        g.state = "error";
        changed()
    }
}
async fn info(id: String) -> Result<(), String> {
    let request = {
        let mut q = QUEUE.lock().unwrap();
        let g = q.active(&id)?;
        if matches!(g.state, "loading" | "verifying") {
            return Ok(());
        }
        g.stop_browser();
        g.state = "loading";
        g.info = Value::Null;
        g.error.clear();
        changed();
        Request::GetVerifyInfo {
            identity: g.identity.clone(),
            query: get_verify_info::Query {
                event_id: g.event.clone(),
            },
        }
    };
    match raw(request).await {
        Err(e) => failed(&id, error_text(e)),
        Ok(data) => {
            let mut q = QUEUE.lock().unwrap();
            let g = q.active(&id)?;
            let app = data["app_id"].as_str().unwrap_or("");
            if data["provider"] == "tencent"
                && (data["verification_type"] != 23
                    || !(1..=20).contains(&app.len())
                    || !app.bytes().all(|c| c.is_ascii_digit()))
            {
                g.state = "error";
                g.error = "验证码配置无效，请重试".into();
            } else {
                g.info = data;
                g.state = "ready";
            }
            changed()
        }
    }
    Ok(())
}

pub(super) fn complete(id: &str) -> Outcome {
    let mut q = QUEUE.lock().unwrap();
    q.active(id)?;
    q.pending.pop_front().unwrap().finish(Ok(()));
    changed();
    Ok(())
}
async fn submit(id: String, kind: u32, proof: String) -> Result<(), String> {
    let request = {
        let mut q = QUEUE.lock().unwrap();
        let g = q.active(&id)?;
        if !matches!(g.state, "ready" | "error" | "received")
            || g.info["verification_type"] != kind
            || proof.is_empty()
        {
            return Err("验证信息无效".into());
        }
        g.state = "verifying";
        g.error.clear();
        changed();
        Request::Sidedt {
            identity: g.identity.clone(),
            query: verify_user_info::Query {
                event_id: g.event.clone(),
                verify_type: kind,
                proof,
            },
        }
    };
    match raw(request).await {
        Ok(data) if data["acknowledged"] == true => complete(&id)?,
        Err(e) if e.code == Some(30791) => failed(&id, "验证未通过，请重新完成图形验证".into()),
        Err(e) => failed(&id, error_text(e)),
        _ => failed(&id, "安全验证失败，请重新验证".into()),
    }
    Ok(())
}

#[module]
/// Shared interactive Kugou verification for login and library requests.
pub struct Verification;
#[module]
impl Verification {
    /// Sleep until a prompt changes, including when the queue becomes empty.
    pub async fn next(version: u32) -> Result<Value, String> {
        let mut rx = CHANGES.subscribe();
        if *rx.borrow_and_update() == version {
            rx.changed().await.map_err(|_| "验证服务已关闭")?
        }
        let q = QUEUE.lock().unwrap();
        let version = *rx.borrow();
        let prompt=q.pending.front().map(Group::public).or_else(||q.expired.as_ref().map(|id| json!({"id":id,"state":"ready","provider":"expired","browser":false,"error":""})));
        Ok(json!({"version":version,"prompt":prompt}))
    }
    /// Release pending work when the main window is destroyed.
    pub fn stop() {
        session_changed(false)
    }
    /// Retrieve a challenge configuration using its original identity.
    pub async fn refresh(id: String) -> Result<(), String> {
        RUNTIME
            .spawn(info(id))
            .await
            .map_err(|_| "无法获取安全验证信息")?
    }
    /// Submit a user-entered security code.
    pub async fn sms(id: String, code: String) -> Result<(), String> {
        let code = code.trim();
        if code.is_empty() || code.len() > 128 {
            return Err("请输入验证码".into());
        }
        RUNTIME
            .spawn(submit(id, 32, code.to_owned()))
            .await
            .map_err(|_| "无法提交安全验证")?
    }
    /// Cancel the active event and all its waiters.
    pub fn cancel(id: String) {
        cancel(&id)
    }
    /// Hold the request until an interactive login is complete.
    pub fn confirm_login(id: String) -> Result<(), String> {
        let mut q = QUEUE.lock().unwrap();
        if q.active(&id)?.info["verification_type"] != 38 || q.confirming.is_some() {
            return Err("登录确认不可用".into());
        }
        q.confirming = q.pending.pop_front();
        changed();
        Ok(())
    }
    /// Abandon pending login confirmation.
    pub fn cancel_login() {
        if let Some(g) = QUEUE.lock().unwrap().confirming.take() {
            g.finish(Err("登录确认已取消".into()))
        }
    }
    /// Start a private, time-limited browser callback.
    pub async fn browser(id: String) -> Result<String, String> {
        RUNTIME
            .spawn(browser::start(id))
            .await
            .map_err(|_| "无法创建验证窗口")?
    }
    /// Invalidate the callback if opening the system browser fails.
    pub fn browser_failed(id: String) {
        if let Ok(g) = QUEUE.lock().unwrap().active(&id) {
            if g.browser.is_none() {
                return;
            }
            g.stop_browser();
            g.state = "error";
            g.error = "无法打开默认浏览器，请检查系统设置后重试".into();
            changed();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn identity(uid: u64) -> Identity {
        serde_json::from_value(json!({"userid":uid,"mid":"device","dfid":"-","device_name":"Noxus","token":"test-only"})).unwrap()
    }

    #[test]
    fn queue_groups_only_matching_events_and_filters_public_fields() {
        let mut queue = Queue::default();
        let mut a = queue
            .add("private-event".into(), identity(1), None)
            .unwrap();
        let mut b = queue
            .add("private-event".into(), identity(1), None)
            .unwrap();
        let mut different = queue
            .add("private-event".into(), identity(2), None)
            .unwrap();
        let mut login = queue
            .add("private-event".into(), identity(1), Some("attempt"))
            .unwrap();
        let _other = queue.add("another".into(), identity(1), None).unwrap();
        assert_eq!(queue.pending.len(), 4);
        let active = queue.pending.front_mut().unwrap();
        active.info =
            json!({"provider":"sms","verification_type":32,"session_id":"private-session"});
        let view = active.public();
        assert_eq!(view["kind"], 32);
        assert!(!view.to_string().contains("private") && !view.to_string().contains("test-only"));
        let id = active.id.clone();
        queue.pending.pop_front().unwrap().finish(Ok(()));
        assert!(a.try_recv().unwrap().is_ok() && b.try_recv().unwrap().is_ok());
        assert!(queue.active(&id).is_err());
        queue
            .pending
            .pop_front()
            .unwrap()
            .finish(Err("已取消".into()));
        assert!(different.try_recv().unwrap().is_err());
        assert_eq!(login.try_recv(), Err(oneshot::error::TryRecvError::Empty));
    }
}
