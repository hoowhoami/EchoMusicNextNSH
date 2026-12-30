// Policy for newly constructed catalog and audio HTTP clients. Authentication
// data, signed request URLs and response bodies never enter the preference.
use dns_parser::{Builder, Packet, QueryClass, QueryType, RData, ResponseCode};
use reqwest::{
    Client, ClientBuilder, NoProxy, Proxy, Url,
    dns::{Addrs, Name, Resolve, Resolving},
};
use std::{io, net::SocketAddr, sync::Arc, time::Duration};

#[derive(serde::Deserialize, Default)]
#[serde(default)]
pub struct Options {
    mode: String,
    rules: String,
    bypass: String,
    dns: String,
    endpoint: String,
}
#[derive(Clone)]
struct Doh {
    endpoint: Url,
    client: Client,
}
fn endpoint(opts: &Options) -> Result<Option<Url>, String> {
    let url = match opts.dns.as_str() {
        "" | "system" | "off" => return Ok(None),
        "cloudflare" => "https://cloudflare-dns.com/dns-query",
        "google" => "https://dns.google/dns-query",
        "quad9" => "https://dns.quad9.net/dns-query",
        "alidns" => "https://dns.alidns.com/dns-query",
        "dnspod" => "https://doh.pub/dns-query",
        "custom" => opts.endpoint.trim(),
        _ => return Err("未知的 DNS 服务商".into()),
    };
    Ok(Some(address(url, true)?))
}
fn address(raw: &str, dns: bool) -> Result<Url, String> {
    let url = Url::parse(raw).map_err(|_| "地址无效")?;
    if !url.has_host()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
        || raw.len() > 2048
    {
        return Err("请填写不含凭证的服务器地址".into());
    }
    if dns {
        if url.scheme() != "https" {
            return Err("DoH 服务必须使用 HTTPS".into());
        }
    } else if !matches!(url.scheme(), "http" | "https" | "socks5" | "socks5h")
        || url.query().is_some()
        || !matches!(url.path(), "" | "/")
        || url.port_or_known_default().is_none()
    {
        return Err("请填写 HTTP、HTTPS 或 SOCKS5 代理地址和端口".into());
    }
    Ok(url)
}
fn addresses(bytes: &[u8], host: &str, kind: QueryType) -> Result<Vec<SocketAddr>, String> {
    let packet = Packet::parse(bytes).map_err(|_| "DNS 响应格式错误")?;
    if packet.header.id != 0
        || packet.header.query
        || packet.header.truncated
        || packet.header.response_code != ResponseCode::NoError
        || packet.questions.len() != 1
        || packet.questions[0].qtype != kind
        || !packet.questions[0]
            .qname
            .to_string()
            .eq_ignore_ascii_case(host)
    {
        return Err("DNS 响应与请求不符".into());
    }
    let mut name = host.to_owned();
    for _ in 0..12 {
        let mut out = Vec::new();
        let mut alias = None;
        for record in &packet.answers {
            if !record.name.to_string().eq_ignore_ascii_case(&name) {
                continue;
            }
            match &record.data {
                RData::A(v) if kind == QueryType::A => out.push(SocketAddr::new(v.0.into(), 0)),
                RData::AAAA(v) if kind == QueryType::AAAA => {
                    out.push(SocketAddr::new(v.0.into(), 0))
                }
                RData::CNAME(v) => alias = Some(v.to_string()),
                _ => {}
            }
        }
        if !out.is_empty() {
            return Ok(out);
        }
        let Some(next) = alias else { return Ok(out) };
        name = next;
    }
    Err("DNS 别名过多".into())
}
impl Doh {
    async fn lookup(&self, name: &str, kind: QueryType) -> Result<Vec<SocketAddr>, String> {
        if name.len() > 253
            || name
                .split('.')
                .any(|part| part.is_empty() || part.len() >= 63)
        {
            return Err("域名无效".into());
        }
        let mut query = Builder::new_query(0, true);
        query.add_question(name, false, kind, QueryClass::IN);
        let data = query.build().map_err(|_| "域名无效")?;
        let mut response = self
            .client
            .post(self.endpoint.clone())
            .header("Accept", "application/dns-message")
            .header("Content-Type", "application/dns-message")
            .body(data)
            .send()
            .await
            .map_err(|_| "安全 DNS 连接失败")?;
        if !response.status().is_success() {
            return Err("安全 DNS 查询失败".into());
        }
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|_| "读取 DNS 响应失败")? {
            if bytes.len() + chunk.len() > 65535 {
                return Err("DNS 响应过大".into());
            }
            bytes.extend_from_slice(&chunk)
        }
        addresses(&bytes, name, kind)
    }
}
impl Resolve for Doh {
    fn resolve(&self, name: Name) -> Resolving {
        let resolver = self.clone();
        Box::pin(async move {
            let host = name.as_str().trim_end_matches('.');
            let (v4, v6) = tokio::join!(
                resolver.lookup(host, QueryType::A),
                resolver.lookup(host, QueryType::AAAA)
            );
            let result = v4
                .into_iter()
                .flatten()
                .chain(v6.into_iter().flatten())
                .collect::<Vec<_>>();
            if result.is_empty() {
                return Err(io::Error::other("安全 DNS 未返回有效地址").into());
            }
            Ok(Box::new(result.into_iter()) as Addrs)
        })
    }
}
pub type Route = Arc<dyn Fn(ClientBuilder) -> ClientBuilder + Send + Sync>;
pub fn build(opts: Options, port: u16) -> Result<Route, String> {
    let proxy = match opts.mode.as_str() {
        "" | "local" if port > 0 => Some(format!("http://127.0.0.1:{port}")),
        "" | "local" | "direct" | "system" => None,
        "manual" => Some(address(opts.rules.trim(), false)?.to_string()),
        _ => return Err("未知代理模式".into()),
    };
    let proxy = proxy
        .map(|url| {
            Proxy::all(url)
                .map(|p| p.no_proxy(NoProxy::from_string(&opts.bypass.replace([';', '，'], ","))))
        })
        .transpose()
        .map_err(|_| "无法使用代理地址")?;
    let system = opts.mode == "system";
    let resolver = if let Some(endpoint) = endpoint(&opts)? {
        let builder = Client::builder()
            .timeout(Duration::from_secs(6))
            .redirect(reqwest::redirect::Policy::none());
        let builder = if let Some(p) = proxy.clone() {
            builder.proxy(p)
        } else if system {
            builder
        } else {
            builder.no_proxy()
        };
        Some(Arc::new(Doh {
            endpoint,
            client: builder.build().map_err(|_| "无法创建安全 DNS 服务")?,
        }))
    } else {
        None
    };
    Ok(Arc::new(move |mut builder| {
        if let Some(dns) = &resolver {
            builder = builder.dns_resolver(dns.clone())
        }
        if let Some(p) = proxy.clone() {
            builder.proxy(p)
        } else if system {
            builder
        } else {
            builder.no_proxy()
        }
    }))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_credentials_and_insecure_custom_dns() {
        assert!(address("http://user:secret@127.0.0.1:8000", false).is_err());
        assert!(address("http://dns.example/query", true).is_err());
        assert!(address("socks5://127.0.0.1:1080", false).is_ok());
    }
    #[test]
    fn unrelated_dns_answers_are_never_used() {
        let mut data=b"\x00\x00\x81\x80\x00\x01\x00\x01\x00\x00\x00\x00\x03www\x04test\x00\x00\x01\x00\x01\xc0\x0c\x00\x01\x00\x01\x00\x00\x00\x3c\x00\x04\x7f\x00\x00\x01".to_vec();
        assert_eq!(
            addresses(&data, "www.test", QueryType::A).unwrap()[0]
                .ip()
                .to_string(),
            "127.0.0.1"
        );
        assert!(addresses(&data, "other.test", QueryType::A).is_err());
        data.truncate(6);
        assert!(addresses(&data, "www.test", QueryType::A).is_err());
    }
}
