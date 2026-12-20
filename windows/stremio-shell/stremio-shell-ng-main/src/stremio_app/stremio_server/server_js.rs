//! Stremio's streaming server (`server.js`) is not ours to redistribute, so the installer does not
//! ship it. The shell downloads the pinned official build once, checks its SHA-256, applies
//! MyStremio's small patch and caches the result in `%APPDATA%\MyStremio\server\<version>\`.
use crate::stremio_app::custom_api::paths::app_data_dir;
use anyhow::{anyhow, Context};
use sha2::{Digest, Sha256};
use std::{env, fs, path::PathBuf, time::Duration};

const SERVER_VERSION: &str = "v4.24.0";
/// SHA-256 of the official `https://dl.strem.io/server/v4.24.0/desktop/server.js`.
const SERVER_SHA256: &str = "431c914f621ce945dfd5384232cb85705f27e53e7ad931c2e18a967dfcdae52b";

/// (anchor, replacement). Each anchor must occur exactly once in the official file.
const PATCHES: &[(&str, &str)] = &[
    // Web UI on 127.0.0.1:11475 may call the server (CORS).
    (
        r#"req.headers.origin.match("(127.0.0.1|localhost):11470$")"#,
        r#"req.headers.origin.match("(127.0.0.1|localhost):1147[0-9]$")"#,
    ),
    // Stream URLs point at localhost, not the LAN IP (breaks with VPNs and firewalls).
    (
        r#"enginefs.baseUrl = "http://" + ip.address() + ":" + server.address().port"#,
        r#"enginefs.baseUrl = enginefs.baseUrlLocal"#,
    ),
    // No torrent download speed cap.
    (
        r#"DOWNLOAD_SPEED_LIMIT = isPositiveInteger(settings.btDownloadSpeedSoftLimit) ? settings.btDownloadSpeedSoftLimit : 1677721.6, DOWNLOAD_SPEED_HARD_LIMIT = isPositiveInteger(settings.btDownloadSpeedHardLimit) ? settings.btDownloadSpeedHardLimit : 2621440"#,
        r#"DOWNLOAD_SPEED_LIMIT = Number.MAX_SAFE_INTEGER, DOWNLOAD_SPEED_HARD_LIMIT = Number.MAX_SAFE_INTEGER"#,
    ),
];

/// Path of the server.js to run. A `server.js` next to the exe wins (dev builds); otherwise the
/// cached copy, downloading it first if missing. Network is only touched when nothing is on disk.
pub fn ensure() -> Result<PathBuf, anyhow::Error> {
    if let Some(local) = env::current_exe()
        .ok()
        .and_then(|exe| Some(exe.parent()?.join("server.js")))
        .filter(|path| path.is_file())
    {
        return Ok(local);
    }
    let dir = app_data_dir().join("server").join(SERVER_VERSION);
    let path = dir.join("server.js");
    if path.is_file() {
        return Ok(path);
    }

    let url = format!("https://dl.strem.io/server/{SERVER_VERSION}/desktop/server.js");
    println!("Downloading streaming server from {url}");
    let body = reqwest::blocking::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(300))
        .build()?
        .get(&url)
        .send()
        .and_then(|response| response.error_for_status())
        .and_then(|response| response.bytes())
        .with_context(|| format!("Cannot download {url}"))?;
    let patched = patch(&body)?;

    fs::create_dir_all(&dir)?;
    let temp = dir.join(format!("server.js.{}.tmp", std::process::id()));
    fs::write(&temp, patched)?;
    if let Err(err) = fs::rename(&temp, &path) {
        fs::remove_file(&temp).ok();
        if !path.is_file() {
            return Err(err.into());
        }
    }
    println!("Streaming server {SERVER_VERSION} saved to {}", path.display());
    Ok(path)
}

fn patch(official: &[u8]) -> Result<String, anyhow::Error> {
    let actual = format!("{:x}", Sha256::digest(official));
    if actual != SERVER_SHA256 {
        return Err(anyhow!(
            "server.js {SERVER_VERSION} checksum mismatch (expected {SERVER_SHA256}, got {actual})"
        ));
    }
    let mut source = String::from_utf8(official.to_vec()).context("server.js is not UTF-8")?;
    for (anchor, replacement) in PATCHES {
        let count = source.matches(anchor).count();
        if count != 1 {
            return Err(anyhow!(
                "server.js patch anchor found {count} times, expected once: {anchor}"
            ));
        }
        source = source.replacen(anchor, replacement, 1);
    }
    Ok(source)
}

#[cfg(test)]
mod tests {
    use super::patch;

    #[test]
    fn rejects_a_file_that_is_not_the_pinned_build() {
        let err = patch(b"console.log('not the server')").unwrap_err();
        assert!(err.to_string().contains("checksum mismatch"));
    }
}
