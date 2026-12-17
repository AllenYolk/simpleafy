//! The environment the desktop app inherits from the user's login shell.
//!
//! An app started from Finder or `open` gets launchd's environment, so a
//! variable the user exported in a shell profile never reaches the process.
//! The desktop app installs a reader for its login shell once; every other
//! caller (the command-line tool, tests) reads the process environment only.

use std::ffi::OsString;
use std::sync::OnceLock;

type Reader = Box<dyn Fn(&str) -> Option<OsString> + Send + Sync>;
type Lookup = dyn Fn(&str) -> Option<OsString>;

static LOGIN_ENV: OnceLock<Reader> = OnceLock::new();

/// Installs the reader for the login shell's environment. Only the first call
/// counts, so a test can stand in for the app.
pub fn install_login_env(reader: impl Fn(&str) -> Option<OsString> + Send + Sync + 'static) {
    let _ = LOGIN_ENV.set(Box::new(reader));
}

fn process_env(name: &str) -> Option<OsString> {
    std::env::var_os(name)
}

fn login_env(name: &str) -> Option<OsString> {
    LOGIN_ENV.get().and_then(|read| read(name))
}

/// A variable from the process environment, or from the login shell when the
/// process doesn't have it.
pub fn var(name: &str) -> Option<OsString> {
    inherited(name, &process_env, &login_env)
}

pub fn inherited(name: &str, process: &Lookup, login: &Lookup) -> Option<OsString> {
    process(name).or_else(|| login(name))
}

/// The proxy variables, uppercase spelling first, in the order curl and
/// reqwest read them.
const PROXY_VARIABLES: [(&str, &str); 4] = [
    ("HTTP_PROXY", "http_proxy"),
    ("HTTPS_PROXY", "https_proxy"),
    ("ALL_PROXY", "all_proxy"),
    ("NO_PROXY", "no_proxy"),
];
const LOOPBACK_HOSTS: [&str; 3] = ["127.0.0.1", "localhost", "::1"];

/// One proxy variable: the process environment first in either spelling, then
/// the login shell, with an empty value counting as unset.
fn proxy_value(process: &Lookup, login: &Lookup, upper: &str, lower: &str) -> Option<String> {
    [upper, lower]
        .iter()
        .find_map(|name| process(name))
        .or_else(|| [upper, lower].iter().find_map(|name| login(name)))
        .map(|value| value.to_string_lossy().trim().to_string())
        .filter(|value| !value.is_empty())
}

fn bypass_list(process: &Lookup, login: &Lookup) -> String {
    proxy_value(process, login, PROXY_VARIABLES[3].0, PROXY_VARIABLES[3].1)
        .unwrap_or_default()
        .split(',')
        .map(str::trim)
        .filter(|entry| !entry.is_empty())
        .chain(LOOPBACK_HOSTS)
        .collect::<Vec<_>>()
        .join(",")
}

/// The proxy variables for a child process, in both spellings so a tool that
/// reads either one sees the same value. Empty without a proxy, so a compile
/// without one starts with the environment it already had. `NO_PROXY` always
/// keeps loopback addresses direct, the way CLI agents already start.
pub fn proxy_variables_from(process: &Lookup, login: &Lookup) -> Vec<(String, OsString)> {
    let mut variables = Vec::new();
    for (upper, lower) in &PROXY_VARIABLES[..3] {
        if let Some(value) = proxy_value(process, login, upper, lower) {
            variables.push(((*upper).to_string(), OsString::from(&value)));
            variables.push(((*lower).to_string(), OsString::from(value)));
        }
    }
    if variables.is_empty() {
        return variables;
    }
    let bypass = bypass_list(process, login);
    for name in [PROXY_VARIABLES[3].0, PROXY_VARIABLES[3].1] {
        variables.push((name.to_string(), OsString::from(&bypass)));
    }
    variables
}

pub fn proxy_variables() -> Vec<(String, OsString)> {
    proxy_variables_from(&process_env, &login_env)
}

/// A client that sends through the proxy the environment names, and keeps
/// loopback addresses direct. reqwest's own detection reads the process
/// environment only, so it is replaced by the resolved list. Only the
/// schemes reqwest can dial are registered: a SOCKS address builds a proxy
/// that fails every request, so it is left out and the request goes direct.
pub fn proxied(builder: reqwest::ClientBuilder) -> reqwest::ClientBuilder {
    proxied_with(builder, &process_env, &login_env)
}

pub fn proxied_with(
    builder: reqwest::ClientBuilder,
    process: &Lookup,
    login: &Lookup,
) -> reqwest::ClientBuilder {
    let bypass = reqwest::NoProxy::from_string(&bypass_list(process, login));
    let mut builder = builder.no_proxy();
    for (upper, lower) in &PROXY_VARIABLES[..3] {
        let Some(value) = proxy_value(process, login, upper, lower) else {
            continue;
        };
        let url = if value.contains("://") {
            value
        } else {
            format!("http://{value}")
        };
        let Ok(url) = reqwest::Url::parse(&url) else {
            continue;
        };
        if !matches!(url.scheme(), "http" | "https") {
            continue;
        }
        let proxy = match *upper {
            "HTTP_PROXY" => reqwest::Proxy::http(url),
            "HTTPS_PROXY" => reqwest::Proxy::https(url),
            _ => reqwest::Proxy::all(url),
        };
        if let Ok(proxy) = proxy {
            builder = builder.proxy(proxy.no_proxy(bypass.clone()));
        }
    }
    builder
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    fn env(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<OsString> {
        let map: HashMap<String, OsString> = pairs
            .iter()
            .map(|(name, value)| ((*name).to_string(), OsString::from(value)))
            .collect();
        move |name: &str| map.get(name).cloned()
    }

    fn text(variables: &[(String, OsString)], name: &str) -> Option<String> {
        variables
            .iter()
            .find(|(known, _)| known == name)
            .map(|(_, value)| value.to_string_lossy().into_owned())
    }

    /// Answers one request with `200 ok` and hands back its request line.
    async fn server() -> (u16, tokio::task::JoinHandle<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let handle = tokio::spawn(async move {
            let (mut stream, _) = listener.accept().await.unwrap();
            let mut request = Vec::new();
            let mut chunk = [0_u8; 1024];
            while !request.windows(4).any(|window| window == b"\r\n\r\n") {
                let read = stream.read(&mut chunk).await.unwrap();
                if read == 0 {
                    break;
                }
                request.extend_from_slice(&chunk[..read]);
            }
            stream
                .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok")
                .await
                .unwrap();
            String::from_utf8_lossy(&request)
                .lines()
                .next()
                .unwrap_or_default()
                .to_string()
        });
        (port, handle)
    }

    async fn closed_port() -> u16 {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        listener.local_addr().unwrap().port()
    }

    #[test]
    fn the_process_environment_wins_over_the_login_shell() {
        let process = env(&[("SIMPLEAFY_TEXLAB", "/process/texlab")]);
        let login = env(&[("SIMPLEAFY_TEXLAB", "/login/texlab")]);
        assert_eq!(
            inherited("SIMPLEAFY_TEXLAB", &process, &login),
            Some(OsString::from("/process/texlab"))
        );
    }

    #[test]
    fn the_login_shell_fills_what_the_process_lacks() {
        let process = env(&[]);
        let login = env(&[(
            "SIMPLEAFY_TEX_BUNDLE_URL",
            "https://login.example/bundle.tar",
        )]);
        assert_eq!(
            inherited("SIMPLEAFY_TEX_BUNDLE_URL", &process, &login),
            Some(OsString::from("https://login.example/bundle.tar"))
        );
        assert_eq!(
            inherited("SIMPLEAFY_DOWNLOAD_MIRROR", &process, &login),
            None
        );
    }

    #[test]
    fn an_installed_reader_fills_what_the_process_lacks() {
        install_login_env(|name| {
            (name == "SIMPLEAFY_TEST_LOGIN_ONLY").then(|| OsString::from("1"))
        });
        assert_eq!(var("SIMPLEAFY_TEST_LOGIN_ONLY"), Some(OsString::from("1")));
        assert_eq!(var("SIMPLEAFY_TEST_LOGIN_MISSING"), None);
    }

    #[test]
    fn a_child_gets_both_spellings_and_keeps_loopback_direct() {
        let variables = proxy_variables_from(
            &env(&[]),
            &env(&[
                ("https_proxy", "http://127.0.0.1:7890"),
                ("ALL_PROXY", "http://127.0.0.1:7891"),
                ("NO_PROXY", "example.edu, .internal"),
            ]),
        );
        assert_eq!(
            text(&variables, "HTTPS_PROXY").as_deref(),
            Some("http://127.0.0.1:7890")
        );
        assert_eq!(
            text(&variables, "https_proxy").as_deref(),
            Some("http://127.0.0.1:7890")
        );
        assert_eq!(
            text(&variables, "ALL_PROXY").as_deref(),
            Some("http://127.0.0.1:7891")
        );
        assert_eq!(text(&variables, "HTTP_PROXY"), None);
        assert_eq!(
            text(&variables, "no_proxy").as_deref(),
            Some("example.edu,.internal,127.0.0.1,localhost,::1")
        );
    }

    #[test]
    fn a_child_without_a_proxy_gets_no_proxy_variables() {
        assert!(proxy_variables_from(&env(&[]), &env(&[("NO_PROXY", "example.edu")])).is_empty());
        assert!(proxy_variables_from(&env(&[("HTTP_PROXY", "  ")]), &env(&[])).is_empty());
    }

    #[test]
    fn the_process_environment_wins_over_the_login_shell_for_a_proxy() {
        let variables = proxy_variables_from(
            &env(&[("http_proxy", "http://127.0.0.1:7890")]),
            &env(&[("HTTP_PROXY", "http://127.0.0.1:7891")]),
        );
        assert_eq!(
            text(&variables, "HTTP_PROXY").as_deref(),
            Some("http://127.0.0.1:7890")
        );
    }

    #[tokio::test]
    async fn a_login_shell_proxy_receives_the_apps_requests() {
        let (port, served) = server().await;
        let login = env(&[("HTTP_PROXY", &format!("127.0.0.1:{port}"))]);
        let client = proxied_with(reqwest::Client::builder(), &env(&[]), &login)
            .build()
            .unwrap();
        let response = client
            .get("http://example.invalid/paper")
            .send()
            .await
            .unwrap();
        assert_eq!(response.status().as_u16(), 200);
        assert_eq!(
            served.await.unwrap(),
            "GET http://example.invalid/paper HTTP/1.1"
        );
    }

    #[tokio::test]
    async fn loopback_requests_skip_the_login_shell_proxy() {
        let (port, served) = server().await;
        let unreachable = closed_port().await;
        let login = env(&[("HTTP_PROXY", &format!("127.0.0.1:{unreachable}"))]);
        let client = proxied_with(reqwest::Client::builder(), &env(&[]), &login)
            .build()
            .unwrap();
        let response = client
            .get(format!("http://127.0.0.1:{port}/tags"))
            .send()
            .await
            .unwrap();
        assert_eq!(response.status().as_u16(), 200);
        assert_eq!(served.await.unwrap(), "GET /tags HTTP/1.1");
    }

    #[tokio::test]
    async fn a_process_proxy_still_reaches_the_http_client() {
        let (port, served) = server().await;
        let process = env(&[("HTTP_PROXY", &format!("127.0.0.1:{port}"))]);
        let login = env(&[
            ("HTTP_PROXY", "http://127.0.0.1:1"),
            ("HTTPS_PROXY", "http://127.0.0.1:1"),
        ]);
        let client = proxied_with(reqwest::Client::builder(), &process, &login)
            .build()
            .unwrap();
        let response = client.get("http://example.invalid/").send().await.unwrap();
        assert_eq!(response.status().as_u16(), 200);
        assert_eq!(
            served.await.unwrap(),
            "GET http://example.invalid/ HTTP/1.1"
        );
    }

    /// Answers for any name with this computer's loopback address, so a
    /// request has somewhere to go without a name server or a network.
    struct LoopbackResolver;

    impl reqwest::dns::Resolve for LoopbackResolver {
        fn resolve(&self, _name: reqwest::dns::Name) -> reqwest::dns::Resolving {
            let addresses: reqwest::dns::Addrs = Box::new(std::iter::once(
                std::net::SocketAddr::from(([127, 0, 0, 1], 0)),
            ));
            Box::pin(async move { Ok(addresses) })
        }
    }

    #[tokio::test]
    async fn an_address_reqwest_cannot_use_leaves_the_request_direct() {
        let (port, served) = server().await;
        let unreachable = closed_port().await;
        let login = env(&[("ALL_PROXY", &format!("socks5://127.0.0.1:{unreachable}"))]);
        let client = proxied_with(reqwest::Client::builder(), &env(&[]), &login)
            .dns_resolver(std::sync::Arc::new(LoopbackResolver))
            .build()
            .unwrap();
        let response = client
            .get(format!("http://proxy-test.invalid:{port}/"))
            .send()
            .await
            .expect("the request should go direct instead of to the SOCKS address");
        assert_eq!(response.status().as_u16(), 200);
        assert_eq!(served.await.unwrap(), "GET / HTTP/1.1");
    }
}
