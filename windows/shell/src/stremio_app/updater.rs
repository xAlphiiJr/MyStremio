use std::{
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};

use anyhow::{anyhow, Context};
use reqwest::blocking::Client;
use reqwest::header::{HeaderMap, HeaderValue, ACCEPT, USER_AGENT};
use semver::{Version, VersionReq};
use serde::Deserialize;
use sha2::{Digest, Sha256};

use crate::stremio_app::constants::{APP_DATA_DIR, GITHUB_REPO, GITHUB_USER_AGENT};

/// Minisign public key of the release signing key. Updates install only with a valid
/// `<installer>.minisig` made by `scripts/sign-release.mjs`.
const RELEASE_PUBLIC_KEY: &str = "RWSD63cdkxltgadRthXye2M3j9NGtXEZs4sX+xeo+msaZqeZhrkU3ql9";

#[derive(Debug, Clone)]
pub struct Update {
    pub version: Version,
    pub file: PathBuf,
}

#[derive(Debug)]
pub struct Updater {
    pub current_version: Version,
    pub next_version: VersionReq,
    pub force_update: bool,
    pub release_candidate: bool,
}

#[derive(Debug, Deserialize)]
struct GithubRelease {
    tag_name: String,
    prerelease: bool,
    draft: bool,
    assets: Vec<GithubAsset>,
}

#[derive(Debug, Deserialize)]
struct GithubAsset {
    name: String,
    browser_download_url: String,
    /// GitHub may provide `digest: "sha256:…"` on release assets.
    #[serde(default)]
    digest: Option<String>,
}

/// What a click on "update" installs: the result of the fresh check, or the installer
/// downloaded earlier when that check failed.
pub fn installer_to_run(
    checked: Result<Option<PathBuf>, anyhow::Error>,
    stored: Option<PathBuf>,
) -> Result<Option<PathBuf>, anyhow::Error> {
    match checked {
        Err(err) if stored.is_some() => {
            eprintln!("Update check failed, using the installer downloaded earlier: {err:#}");
            Ok(stored)
        }
        checked => checked,
    }
}

impl Updater {
    pub fn new(current_version: Version, force_update: bool, release_candidate: bool) -> Self {
        Self {
            next_version: VersionReq::parse(&format!(">{current_version}"))
                .expect("Version is type-safe"),
            current_version,
            force_update,
            release_candidate,
        }
    }

    pub fn check_for_update(&self) -> Result<Option<Update>, anyhow::Error> {
        // The background check and a click must not write the same installer at once.
        static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());
        let _guard = ONE_AT_A_TIME.lock();
        if !self.force_update {
            remove_old_installers(&updates_dir(), &self.current_version);
        }

        println!(
            "Checking GitHub releases for MyStremio v{}",
            self.current_version
        );

        let client = github_client()?;
        let release = fetch_release(&client, self.release_candidate)?;
        if release.draft {
            return Ok(None);
        }

        let version = parse_release_version(&release.tag_name)?;
        if !self.force_update && !self.next_version.matches(&version) {
            println!("Already on latest release (v{version})");
            return Ok(None);
        }

        let installer_asset = find_installer_asset(&release.assets, &version)
            .context("Release is missing MyStremioSetup-v*_x64.exe asset")?;

        let expected_sha256 = resolve_expected_sha256(&client, &release.assets, installer_asset)
            .context("Could not resolve installer SHA256 checksum")?;

        let signature = fetch_signature(&client, &release.assets, installer_asset)?;
        let dest = download_installer(&client, installer_asset, &expected_sha256)?;
        if let Err(err) = verify_installer(RELEASE_PUBLIC_KEY, &dest, &installer_asset.name, &signature) {
            std::fs::remove_file(&dest).ok();
            return Err(err);
        }

        println!("Update ready: v{version} ({})", dest.display());
        Ok(Some(Update {
            version,
            file: dest,
        }))
    }
}

fn github_client() -> Result<&'static Client, anyhow::Error> {
    static CLIENT: std::sync::OnceLock<Result<Client, String>> = std::sync::OnceLock::new();
    CLIENT
        .get_or_init(|| {
            let mut headers = HeaderMap::new();
            headers.insert(USER_AGENT, HeaderValue::from_static(GITHUB_USER_AGENT));
            headers.insert(
                ACCEPT,
                HeaderValue::from_static("application/vnd.github+json"),
            );
            Client::builder()
                .connect_timeout(std::time::Duration::from_secs(10))
                .default_headers(headers)
                .build()
                .map_err(|err| format!("Failed to build GitHub HTTP client: {err}"))
        })
        .as_ref()
        .map_err(|err| anyhow!("{err}"))
}

/// The repo holds Windows, Android and webOS releases. Windows ones are tagged `windows-vX.Y.Z`;
/// older Windows releases used plain `vX.Y.Z`. Other platforms' tags are skipped.
fn fetch_release(client: &Client, release_candidate: bool) -> Result<GithubRelease, anyhow::Error> {
    let url = format!("https://api.github.com/repos/{GITHUB_REPO}/releases?per_page=100");
    let releases: Vec<GithubRelease> = client
        .get(&url)
        .timeout(std::time::Duration::from_secs(20))
        .send()?
        .json()
        .context("Failed to read GitHub releases")?;
    newest_windows_release(releases, release_candidate).context("No published Windows release found")
}

fn newest_windows_release(
    releases: Vec<GithubRelease>,
    release_candidate: bool,
) -> Option<GithubRelease> {
    releases
        .into_iter()
        .filter(|release| !release.draft && (release_candidate || !release.prerelease))
        .filter_map(|release| Some((parse_release_version(&release.tag_name).ok()?, release)))
        .max_by(|(a, _), (b, _)| a.cmp(b))
        .map(|(_, release)| release)
}

fn parse_release_version(tag_name: &str) -> Result<Version, anyhow::Error> {
    let tag = tag_name.trim();
    let trimmed = tag
        .strip_prefix("windows-")
        .unwrap_or(tag)
        .strip_prefix(['v', 'V'])
        .with_context(|| format!("Not a Windows release tag: {tag_name}"))?;
    Version::parse(trimmed).with_context(|| format!("Invalid release tag: {tag_name}"))
}

fn find_installer_asset<'a>(
    assets: &'a [GithubAsset],
    version: &Version,
) -> Option<&'a GithubAsset> {
    // Only this name: an old installer has a valid signature too, and would be a downgrade.
    let expected = format!("MyStremioSetup-v{version}_x64.exe");
    assets.iter().find(|asset| asset.name == expected)
}

/// Strips UTF-8 BOM and whitespace so PowerShell-generated SHA256SUMS files still parse.
fn strip_bom_and_trim(value: &str) -> &str {
    value.trim().trim_start_matches('\u{feff}').trim()
}

/// Parses a GitHub asset digest field (`sha256:…`) into a lowercase hex string.
fn parse_asset_digest(digest: &str) -> Option<String> {
    let cleaned = strip_bom_and_trim(digest);
    let hash = cleaned
        .strip_prefix("sha256:")
        .or_else(|| cleaned.strip_prefix("SHA256:"))
        .unwrap_or(cleaned);
    let hash = hash.trim().to_ascii_lowercase();
    if hash.len() == 64 && hash.chars().all(|c| c.is_ascii_hexdigit()) {
        Some(hash)
    } else {
        None
    }
}

fn parse_sha256sums(content: &str, file_name: &str) -> Result<String, anyhow::Error> {
    let content = strip_bom_and_trim(content);
    for line in content.lines() {
        let line = strip_bom_and_trim(line);
        if line.is_empty() {
            continue;
        }
        let mut parts = line.split_whitespace();
        let hash = strip_bom_and_trim(parts.next().context("Malformed SHA256SUMS line")?)
            .to_ascii_lowercase();
        let name = strip_bom_and_trim(parts.next().context("Malformed SHA256SUMS line")?);
        if name == file_name {
            if hash.len() != 64 || !hash.chars().all(|c| c.is_ascii_hexdigit()) {
                return Err(anyhow!(
                    "Invalid SHA256 hash for {file_name} in SHA256SUMS.txt"
                ));
            }
            return Ok(hash);
        }
    }
    Err(anyhow!(
        "Checksum not found for {file_name} in SHA256SUMS.txt"
    ))
}

/// Prefer SHA256SUMS.txt; fall back to the installer asset `digest` from the Releases API.
fn resolve_expected_sha256(
    client: &Client,
    assets: &[GithubAsset],
    installer_asset: &GithubAsset,
) -> Result<String, anyhow::Error> {
    if let Some(checksums_asset) = assets.iter().find(|asset| asset.name == "SHA256SUMS.txt") {
        match client
            .get(&checksums_asset.browser_download_url)
            .send()
            .and_then(|response| response.error_for_status())
            .and_then(|response| response.text())
        {
            Ok(checksums) => match parse_sha256sums(&checksums, &installer_asset.name) {
                Ok(hash) => {
                    println!("Using checksum from SHA256SUMS.txt");
                    return Ok(hash);
                }
                Err(err) => {
                    eprintln!("SHA256SUMS.txt parse failed: {err:#}");
                }
            },
            Err(err) => {
                eprintln!("Failed to download SHA256SUMS.txt: {err:#}");
            }
        }
    } else {
        eprintln!("Release is missing SHA256SUMS.txt; trying asset digest fallback");
    }

    if let Some(digest) = installer_asset
        .digest
        .as_deref()
        .and_then(parse_asset_digest)
    {
        println!("Using checksum from GitHub asset digest");
        return Ok(digest);
    }

    Err(anyhow!(
        "No usable checksum for {} (SHA256SUMS.txt missing/invalid and asset digest unavailable)",
        installer_asset.name
    ))
}

/// Prefer AppData cache over TEMP so AV sees fewer ephemeral EXE drops.
fn updates_dir() -> PathBuf {
    std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir)
        .join(APP_DATA_DIR)
        .join("updates")
}

/// Deletes our installers up to the running version. Newer ones may still wait to be installed.
/// One that is still running (it just started this app) is locked and goes next time.
fn remove_old_installers(dir: &Path, current_version: &Version) {
    for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let name = entry.file_name();
        let version = name.to_str().and_then(|name| {
            let name = name.strip_suffix(".part").unwrap_or(name);
            let version = name.strip_prefix("MyStremioSetup-v")?.strip_suffix("_x64.exe")?;
            Version::parse(version).ok()
        });
        if version.is_some_and(|version| version <= *current_version) {
            if let Err(err) = std::fs::remove_file(entry.path()) {
                eprintln!("Could not delete old installer {name:?}: {err}");
            }
        }
    }
}

fn download_installer(
    client: &Client,
    installer_asset: &GithubAsset,
    expected_sha256: &str,
) -> Result<PathBuf, anyhow::Error> {
    let file_name = installer_asset.name.clone();
    let cache_dir = updates_dir();
    let _ = std::fs::create_dir_all(&cache_dir);
    let dest = cache_dir.join(&file_name);
    let temp_dest = std::env::temp_dir().join(&file_name);

    if dest.is_file() && file_sha256(&dest).as_deref() == Some(expected_sha256) {
        println!(
            "Reusing cached installer (checksum match): {}",
            dest.display()
        );
        return Ok(dest);
    }
    if temp_dest.is_file() && file_sha256(&temp_dest).as_deref() == Some(expected_sha256) {
        println!(
            "Reusing temp installer (checksum match): {}",
            temp_dest.display()
        );
        let _ = std::fs::copy(&temp_dest, &dest);
        return Ok(if dest.is_file() { dest } else { temp_dest });
    }

    println!(
        "Downloading {} to {}",
        installer_asset.browser_download_url,
        dest.display()
    );

    let mut installer_response = client.get(&installer_asset.browser_download_url).send()?;
    let size = installer_response.content_length();
    let mut downloaded: u64 = 0;
    let mut sha256 = Sha256::new();

    let mut chunk = [0u8; 65536];
    // An aborted download must not damage an installer stored under the final name.
    let part = cache_dir.join(format!("{file_name}.part"));
    let mut file = std::fs::File::create(&part)?;
    let mut last_pct: u64 = u64::MAX;
    loop {
        let chunk_size = installer_response.read(&mut chunk)?;
        if chunk_size == 0 {
            break;
        }
        sha256.update(&chunk[..chunk_size]);
        file.write_all(&chunk[..chunk_size])?;
        if let Some(size) = size {
            downloaded += chunk_size as u64;
            let pct = downloaded * 100 / size;
            if pct != last_pct {
                last_pct = pct;
                print!("\rProgress: {pct}%");
            }
        }
    }
    println!();
    drop(file);

    let actual_sha256 = format!("{:x}", sha256.finalize());
    if actual_sha256 != expected_sha256 {
        std::fs::remove_file(&part).ok();
        return Err(anyhow!(
            "Checksum verification failed for {file_name} (expected {expected_sha256}, got {actual_sha256})"
        ));
    }

    std::fs::rename(&part, &dest)?;
    println!("Checksum verified.");
    Ok(dest)
}

/// Downloads `<installer>.minisig` from the release. No signature, no update.
fn fetch_signature(
    client: &Client,
    assets: &[GithubAsset],
    installer_asset: &GithubAsset,
) -> Result<String, anyhow::Error> {
    let name = format!("{}.minisig", installer_asset.name);
    let asset = assets
        .iter()
        .find(|asset| asset.name == name)
        .with_context(|| format!("Release is missing {name}"))?;
    client
        .get(&asset.browser_download_url)
        .timeout(std::time::Duration::from_secs(20))
        .send()
        .and_then(|response| response.error_for_status())
        .and_then(|response| response.text())
        .with_context(|| format!("Failed to download {name}"))
}

/// Checks the installer on disk against a minisign signature from the release key. The trusted
/// comment must name this exact file, so a signed installer can't be re-uploaded under another version.
fn verify_installer(
    public_key: &str,
    path: &PathBuf,
    file_name: &str,
    signature: &str,
) -> Result<(), anyhow::Error> {
    let public_key = minisign_verify::PublicKey::from_base64(public_key)
        .map_err(|err| anyhow!("Invalid release public key: {err}"))?;
    let signature = minisign_verify::Signature::decode(signature)
        .map_err(|err| anyhow!("Invalid signature for {file_name}: {err}"))?;
    let expected_file = format!("file:{file_name}");
    if !signature
        .trusted_comment()
        .split('\t')
        .any(|field| field == expected_file)
    {
        return Err(anyhow!("Signature is not for {file_name}"));
    }
    let mut verifier = public_key
        .verify_stream(&signature)
        .map_err(|err| anyhow!("Signature check failed for {file_name}: {err}"))?;
    let mut file = std::fs::File::open(path)?;
    let mut buf = [0u8; 65536];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        verifier.update(&buf[..n]);
    }
    verifier
        .finalize()
        .map_err(|err| anyhow!("Signature check failed for {file_name}: {err}"))?;
    println!("Signature verified.");
    Ok(())
}

/// Computes the lowercase hex SHA-256 of a file on disk.
fn file_sha256(path: &PathBuf) -> Option<String> {
    let mut file = std::fs::File::open(path).ok()?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 65536];
    loop {
        let n = file.read(&mut buf).ok()?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Some(format!("{:x}", hasher.finalize()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn release(tag: &str, prerelease: bool) -> GithubRelease {
        GithubRelease {
            tag_name: tag.into(),
            prerelease,
            draft: false,
            assets: vec![],
        }
    }

    #[test]
    fn picks_newest_windows_release_among_all_platforms() {
        let pick = |rc| {
            let releases = vec![
                release("android-v3.2.0", false),
                release("webos-v3.1.5", false),
                release("windows-v3.0.2", false),
                release("v3.0.1", false),
                release("windows-v3.1.0", true),
                release("FourthRelease", false),
            ];
            newest_windows_release(releases, rc)
        };
        assert_eq!(pick(false).unwrap().tag_name, "windows-v3.0.2");
        assert_eq!(pick(true).unwrap().tag_name, "windows-v3.1.0");
    }

    #[test]
    fn click_installs_the_newest_and_falls_back_to_the_stored_installer() {
        let file = |name: &str| Some(PathBuf::from(name));
        let pick = |checked, stored| installer_to_run(checked, stored);
        assert_eq!(pick(Ok(file("new")), file("old")).unwrap(), file("new"));
        assert_eq!(pick(Err(anyhow!("offline")), file("old")).unwrap(), file("old"));
        assert!(pick(Err(anyhow!("offline")), None).is_err());
        // The stored release was taken back: nothing to install.
        assert_eq!(pick(Ok(None), file("old")).unwrap(), None);
    }

    #[test]
    fn cleanup_deletes_only_our_installers_up_to_the_running_version() {
        let dir = std::env::temp_dir().join("mystremio-updater-test-cleanup");
        std::fs::remove_dir_all(&dir).ok();
        std::fs::create_dir_all(&dir).unwrap();
        let old = [
            "MyStremioSetup-v2.3.5_x64.exe",
            "MyStremioSetup-v3.1.1_x64.exe",
            "MyStremioSetup-v3.0.10_x64.exe.part",
        ];
        let keep = [
            "MyStremioSetup-v3.1.2_x64.exe",
            "MyStremioSetup-v3.1.10_x64.exe.part",
            "MyStremioSetup-vfoo_x64.exe",
            "OtherSetup-v1.0.0_x64.exe",
            "notes.txt",
        ];
        for name in old.iter().chain(&keep) {
            std::fs::write(dir.join(name), b"x").unwrap();
        }
        remove_old_installers(&dir, &Version::new(3, 1, 1));
        assert!(old.iter().all(|name| !dir.join(name).exists()));
        assert!(keep.iter().all(|name| dir.join(name).exists()));
        std::fs::remove_dir_all(&dir).ok();
        // A missing folder is fine.
        remove_old_installers(&dir, &Version::new(3, 1, 1));
    }

    #[test]
    fn an_older_installer_in_a_release_is_not_taken() {
        let asset = |name: &str| GithubAsset {
            name: name.to_string(),
            browser_download_url: String::new(),
            digest: None,
        };
        let version = Version::new(3, 1, 2);
        let old = asset("MyStremioSetup-v3.1.1_x64.exe");
        let new = asset("MyStremioSetup-v3.1.2_x64.exe");
        assert!(find_installer_asset(&[old], &version).is_none());
        assert_eq!(find_installer_asset(&[new], &version).unwrap().name, "MyStremioSetup-v3.1.2_x64.exe");
    }

    #[test]
    fn rejects_other_platform_tags() {
        assert!(parse_release_version("android-v3.0.1").is_err());
        assert!(parse_release_version("webos-v3.0.1").is_err());
        assert_eq!(parse_release_version("v3.0.1").unwrap(), Version::new(3, 0, 1));
        assert_eq!(parse_release_version("windows-v3.0.2").unwrap(), Version::new(3, 0, 2));
    }

    // Throwaway test key (not the release key), made with `scripts/sign-release.mjs keygen`;
    // the signature covers the bytes "dummy installer".
    const TEST_PUBLIC_KEY: &str = "RWR7kw/ai0yavVVEih9zVcjfvMhtYzSEhA420AS/4OlvtszNGR411FUb";
    const TEST_FILE: &str = "MyStremioSetup-v9.9.9_x64.exe";
    const TEST_SIGNATURE: &str = "untrusted comment: signature from MyStremio release key
RUR7kw/ai0yavQzRUn/kjLTtsM9ZbCRMeyuiPJ613UyunnAEhMaPPfv72XYiD3lUrNWGaPnqHjfOCG1WjzZ4RRYTRwtyks4EKwo=
trusted comment: timestamp:1797781770\tfile:MyStremioSetup-v9.9.9_x64.exe\thashed
kplFPhXPjl1AKWp2SV8qd2Gji1WHNjBKjHOwkEH6AWXXux8FUYTgljSrCBW4dvAlmNYk47VEwWK0xywOhb5fDw==
";

    fn temp_file(name: &str, content: &[u8]) -> PathBuf {
        let path = std::env::temp_dir().join(format!("mystremio-updater-test-{name}"));
        std::fs::write(&path, content).unwrap();
        path
    }

    #[test]
    fn release_public_key_parses() {
        assert!(minisign_verify::PublicKey::from_base64(RELEASE_PUBLIC_KEY).is_ok());
    }

    #[test]
    fn accepts_only_valid_installer_signature() {
        let good = temp_file("good", b"dummy installer");
        let bad = temp_file("bad", b"dummy installer!");
        assert!(verify_installer(TEST_PUBLIC_KEY, &good, TEST_FILE, TEST_SIGNATURE).is_ok());
        // Tampered file, other release key, signature for another file name, garbage signature.
        assert!(verify_installer(TEST_PUBLIC_KEY, &bad, TEST_FILE, TEST_SIGNATURE).is_err());
        assert!(verify_installer(RELEASE_PUBLIC_KEY, &good, TEST_FILE, TEST_SIGNATURE).is_err());
        assert!(verify_installer(TEST_PUBLIC_KEY, &good, "MyStremioSetup-v9.9.10_x64.exe", TEST_SIGNATURE).is_err());
        assert!(verify_installer(TEST_PUBLIC_KEY, &good, TEST_FILE, "not a signature").is_err());
        std::fs::remove_file(good).ok();
        std::fs::remove_file(bad).ok();
    }
}
