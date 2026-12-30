//! A bare QuickJS runtime per active plugin. No NSH context, native bindings,
//! module loader, network, filesystem or bytecode deserialization.
use rquickjs::{Context, Function, Runtime};
use std::{
    collections::HashMap,
    sync::{
        Arc, LazyLock, Mutex,
        mpsc::{self, SyncSender},
    },
    time::{Duration, Instant},
};

type Reply = Result<String, String>;
type Request = (String, SyncSender<Reply>);
static ENGINES: LazyLock<Mutex<HashMap<String, SyncSender<Request>>>> =
    LazyLock::new(Default::default);
const DEADLINE: Duration = Duration::from_millis(100);
const WAIT: Duration = Duration::from_secs(2);
const FACTORY: &str = r#"(source) => {
  const parse=JSON.parse, stringify=JSON.stringify;
  const create=Function('"use strict";\n'+source+'\n;return onEvent;');
  return () => {
    const handler=create();
    if(typeof handler !== 'function') throw Error('onEvent required');
    return input => {
      const result=handler(parse(input));
      if(!result || typeof result !== 'object' || typeof result.then === 'function') throw Error('object required');
      return stringify(result);
    }
  }
}"#;

fn run(
    source: String,
    worker: Option<(mpsc::Receiver<Request>, SyncSender<Result<(), String>>)>,
) -> Result<(), String> {
    let rt = Runtime::new().map_err(|_| "无法创建插件运行时")?;
    rt.set_memory_limit(16 << 20);
    rt.set_max_stack_size(384 << 10);
    let expiry = Arc::new(Mutex::new(Instant::now() + DEADLINE));
    let check = expiry.clone();
    rt.set_interrupt_handler(Some(Box::new(move || {
        check.lock().map_or(true, |until| Instant::now() >= *until)
    })));
    let ctx = Context::full(&rt).map_err(|_| "无法创建插件上下文")?;
    ctx.with(|ctx| {
        let factory: Function = ctx.eval(FACTORY).map_err(|_| "插件环境初始化失败")?;
        let create: Function = factory
            .call((source,))
            .map_err(|_| "插件 JS 语法错误或超出资源限制")?;
        // Inspection compiles the function body without invoking it.
        let Some((rx, started)) = worker else {
            return Ok(());
        };
        let handle: Function = create
            .call(())
            .map_err(|_| "入口应提供 onEvent，或启动耗时超限")?;
        if started.send(Ok(())).is_err() {
            return Ok(());
        }
        for (event, reply) in rx {
            *expiry.lock().map_err(|_| "插件会话已结束")? = Instant::now() + DEADLINE;
            let result: Reply = handle
                .call::<_, String>((event,))
                .map_err(|_| "插件运行异常或超时".to_string())
                .and_then(|s| {
                    if s.len() <= 65536 {
                        Ok(s)
                    } else {
                        Err("插件响应过大".into())
                    }
                });
            let stop = result.is_err();
            if reply.send(result).is_err() || stop {
                break;
            }
        }
        Ok(())
    })
}

pub(super) fn syntax(source: String) -> Result<(), String> {
    run(source, None)
}

pub(super) fn start(source: String) -> Reply {
    let token = uuid::Uuid::new_v4().to_string();
    let (tx, rx) = mpsc::sync_channel(1);
    let (started, wait) = mpsc::sync_channel(1);
    let mut engines = ENGINES.lock().map_err(|_| "插件服务不可用")?;
    if engines.len() >= 24 {
        return Err("同时运行的插件过多".into());
    }
    std::thread::Builder::new()
        .name("noxus-plugin".into())
        .spawn(move || {
            if let Err(err) = run(source, Some((rx, started.clone()))) {
                let _ = started.send(Err(err));
            }
        })
        .map_err(|_| "插件线程启动失败")?;
    wait.recv_timeout(WAIT).map_err(|_| "插件启动超时")??;
    engines.insert(token.clone(), tx);
    Ok(token)
}
pub(super) fn send(token: String, event: String) -> Reply {
    if event.len() > 256 * 1024 {
        return Err("插件事件过大".into());
    }
    let (tx, rx) = mpsc::sync_channel(1);
    ENGINES
        .lock()
        .map_err(|_| "插件服务不可用")?
        .get(&token)
        .ok_or("插件会话已结束")?
        .try_send((event, tx))
        .map_err(|_| "插件忙或已退出")?;
    rx.recv_timeout(WAIT)
        .map_err(|_| "插件响应超时".to_string())?
}
pub(super) fn stop(token: String) {
    if let Ok(mut engines) = ENGINES.lock() {
        engines.remove(&token);
    }
}
