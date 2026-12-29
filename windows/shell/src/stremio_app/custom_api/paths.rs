use crate::stremio_app::constants::APP_DATA_DIR;
use std::{
    collections::HashSet,
    env, fs, io,
    path::{Path, PathBuf},
};

const PLUGIN_EXT: &str = ".plugin.js";
const PLUGIN_SCHEMA_EXT: &str = ".plugin.schema.json";
const THEME_EXT: &str = ".theme.css";
const PLUGIN_SYNC_STATE_FILE: &str = "mystremio-plugin-sync.json";
/// Plugins dropped from the bundle whose AppData copies must go, because upstream now does the job
/// and the old script breaks it (context-menu-fix clones 5.2 portal dropdowns at 125px).
const RETIRED_PLUGINS: &[&str] = &["interface/context-menu-fix", "player/hover-timestamps"];

pub fn app_data_dir() -> PathBuf {
    env::var_os("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(env::temp_dir)
        .join(APP_DATA_DIR)
}

pub fn plugins_dir() -> PathBuf {
    app_data_dir().join("plugins")
}

pub fn themes_dir() -> PathBuf {
    app_data_dir().join("themes")
}

pub fn webview_user_data_dir() -> PathBuf {
    app_data_dir().join("WebView2")
}

const RUNTIME_STATE_FILE: &str = "mystremio-runtime.json";
/// Bump when a one-time WebView2 cache repair must run for existing installs.
const CACHE_REPAIR_GENERATION: u32 = 4;

pub fn ensure_webview_user_data_dir() {
    let target = webview_user_data_dir();
    migrate_legacy_webview_user_data(&target);
    let _ = fs::create_dir_all(&target);
}

/// Create the WebView2 profile folder and finish any pending cache repair **before**
/// `EnvironmentBuilder` binds that folder. Must not run against a live WebView.
pub fn prepare_webview_user_data_before_environment() {
    ensure_webview_user_data_dir();
    clear_webview_cache_if_stale();
}

fn runtime_state_path() -> PathBuf {
    app_data_dir().join(RUNTIME_STATE_FILE)
}

fn webui_bundle_fingerprint() -> String {
    let service_worker = bundled_root().join("webui").join("service-worker.js");
    let content = match fs::read_to_string(&service_worker) {
        Ok(content) => content,
        Err(_) => return "missing-webui".to_string(),
    };

    if let Some(marker) = content.find("main.js\",revision:\"") {
        let rest = &content[marker + 19..];
        if let Some(end) = rest.find('"') {
            return format!("mainjs-{}", &rest[..end]);
        }
    }

    service_worker
        .metadata()
        .map(|meta| format!("sw-{}", meta.len()))
        .unwrap_or_else(|_| "unknown-webui".to_string())
}

fn read_runtime_state() -> (String, String, u32) {
    let path = runtime_state_path();
    if !path.exists() {
        return (String::new(), String::new(), 0);
    }

    let content = match fs::read_to_string(&path) {
        Ok(content) => content,
        Err(_) => return (String::new(), String::new(), 0),
    };

    let value: serde_json::Value = match serde_json::from_str(&content) {
        Ok(value) => value,
        Err(_) => return (String::new(), String::new(), 0),
    };

    let shell_version = value
        .get("shellVersion")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let webui_fingerprint = value
        .get("webuiFingerprint")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let cache_repair_generation = value
        .get("cacheRepairGeneration")
        .and_then(|v| v.as_u64())
        .unwrap_or(0) as u32;

    (shell_version, webui_fingerprint, cache_repair_generation)
}

fn write_runtime_state(shell_version: &str, webui_fingerprint: &str) {
    let path = runtime_state_path();
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }

    let payload = serde_json::json!({
        "shellVersion": shell_version,
        "webuiFingerprint": webui_fingerprint,
        "cacheRepairGeneration": CACHE_REPAIR_GENERATION,
    });

    if let Ok(content) = serde_json::to_string_pretty(&payload) {
        let _ = fs::write(path, content);
    }
}

fn clear_webview_browsing_cache() -> bool {
    const CACHE_SUBDIRS: &[&str] = &[
        "EBWebView/Default/Cache",
        "EBWebView/Default/Code Cache",
        "EBWebView/Default/Service Worker",
        "EBWebView/Default/GPUCache",
        "EBWebView/ShaderCache",
        "EBWebView/GrShaderCache",
        "EBWebView/BrowserMetrics",
        // Legacy layout before WebView2 used the EBWebView subfolder.
        "Default/Cache",
        "Default/Code Cache",
        "Default/Service Worker",
        "Default/GPUCache",
        "ShaderCache",
        "GrShaderCache",
        "BrowserMetrics",
    ];

    let mut ok = true;
    let base = webview_user_data_dir();
    for subdir in CACHE_SUBDIRS {
        let path = base.join(subdir);
        if !path.exists() {
            continue;
        }
        if let Err(error) = remove_dir_all(&path) {
            eprintln!(
                "Failed to clear WebView2 browsing cache at {}: {error}",
                path.display()
            );
            ok = false;
        }
    }
    ok
}

/// Refresh only volatile WebView2 caches when the shell or bundled web UI changes.
///
/// We intentionally never delete the whole WebView2 profile: doing so also wipes
/// `Local Storage`, which holds the Stremio login (`profile` key), logging the user
/// out on every update. Clearing the browsing/service-worker caches is sufficient to
/// drop stale bundles that previously caused black screens, while login and settings
/// survive across updates.
fn clear_webview_cache_if_stale() {
    let current_version = env!("CARGO_PKG_VERSION");
    let current_fingerprint = webui_bundle_fingerprint();
    let (stored_version, stored_fingerprint, stored_cache_repair) = read_runtime_state();

    let version_changed = stored_version != current_version;
    let webui_changed = !stored_fingerprint.is_empty() && stored_fingerprint != current_fingerprint;
    let repair_pending = stored_cache_repair < CACHE_REPAIR_GENERATION;

    if version_changed || webui_changed || repair_pending {
        let cleared = clear_webview_browsing_cache();
        println!(
            "WebView2 browsing cache refresh (version_changed={version_changed}, webui_changed={webui_changed}, repair_pending={repair_pending}, cleared={cleared})"
        );
        if !cleared {
            eprintln!(
                "WebView2 cache repair incomplete — will retry on the next launch before WebView starts"
            );
            return;
        }
    }

    write_runtime_state(current_version, &current_fingerprint);
}

fn remove_dir_all(path: &Path) -> io::Result<()> {
    if !path.exists() {
        return Ok(());
    }

    let mut first_err: Option<io::Error> = None;
    for entry in fs::read_dir(path)? {
        let entry = entry?;
        let entry_path = entry.path();
        let result = if entry_path.is_dir() {
            remove_dir_all(&entry_path)
        } else {
            fs::remove_file(&entry_path)
        };
        if let Err(error) = result {
            if first_err.is_none() {
                first_err = Some(error);
            }
        }
    }

    if let Err(error) = fs::remove_dir(path) {
        if first_err.is_none() {
            first_err = Some(error);
        }
    }

    match first_err {
        Some(error) => Err(error),
        None => Ok(()),
    }
}

fn migrate_legacy_webview_user_data(target: &Path) {
    if dir_has_entries(target) {
        return;
    }

    let Some(exe_dir) = env::current_exe().ok().and_then(|mut path| {
        path.pop();
        Some(path)
    }) else {
        return;
    };

    for legacy in [
        exe_dir.join("mystremio-shell.exe.WebView2"),
        exe_dir.join("stremio-shell.exe.WebView2"),
        exe_dir.join("Stremio.exe.WebView2"),
    ] {
        if legacy.is_dir() {
            let _ = copy_dir_recursive(&legacy, target);
            break;
        }
    }
}

fn dir_has_entries(path: &Path) -> bool {
    fs::read_dir(path)
        .ok()
        .is_some_and(|mut entries| entries.next().is_some())
}

fn copy_dir_recursive(source: &Path, target: &Path) -> std::io::Result<()> {
    if !source.is_dir() {
        return Ok(());
    }

    fs::create_dir_all(target)?;
    for entry in fs::read_dir(source)?.flatten() {
        let from = entry.path();
        let to = target.join(entry.file_name());
        if from.is_dir() {
            copy_dir_recursive(&from, &to)?;
        } else {
            let _ = fs::copy(&from, &to);
        }
    }
    Ok(())
}

pub fn bundled_root() -> PathBuf {
    // The Android shell unpacks the bundle to app storage; an APK has no exe folder.
    if let Some(root) = env::var_os("MYSTREMIO_BUNDLED_ROOT") {
        return PathBuf::from(root);
    }
    env::current_exe()
        .ok()
        .and_then(|mut path| {
            path.pop();
            Some(path)
        })
        .unwrap_or_else(env::temp_dir)
}

pub fn bundled_plugins_dir() -> PathBuf {
    bundled_root().join("plugins")
}

pub fn bundled_themes_dir() -> PathBuf {
    bundled_root().join("themes")
}

pub fn ensure_asset_dirs() {
    let _ = fs::create_dir_all(plugins_dir());
    let _ = fs::create_dir_all(themes_dir());
    // Plugins: respect user deletions (do not restore removed files on update).
    sync_bundled_plugins();
    // Themes: always keep AppData in sync with the install bundle.
    sync_bundled_assets(&bundled_themes_dir(), &themes_dir(), THEME_EXT);
}

fn plugin_sync_state_path() -> PathBuf {
    app_data_dir().join(PLUGIN_SYNC_STATE_FILE)
}

/// Stem key for a plugin asset, e.g. `player/foo.plugin.js` → `player/foo`.
fn plugin_stem(relative: &str) -> String {
    let normalized = relative.replace('\\', "/");
    for suffix in [".plugin.schema.json", ".plugin.json", ".plugin.js"] {
        if let Some(base) = normalized.strip_suffix(suffix) {
            return base.to_string();
        }
    }
    normalized
}

fn read_string_set(value: Option<&serde_json::Value>) -> HashSet<String> {
    value
        .and_then(|v| v.as_array())
        .map(|items| {
            items
                .iter()
                .filter_map(|item| item.as_str())
                .map(|s| s.replace('\\', "/"))
                .collect()
        })
        .unwrap_or_default()
}

fn write_plugin_sync_state(seen: &HashSet<String>, removed: &HashSet<String>) {
    let path = plugin_sync_state_path();
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let mut seen_list: Vec<_> = seen.iter().cloned().collect();
    let mut removed_list: Vec<_> = removed.iter().cloned().collect();
    seen_list.sort();
    removed_list.sort();
    let payload = serde_json::json!({
        "seen": seen_list,
        "removed": removed_list,
    });
    if let Ok(content) = serde_json::to_string_pretty(&payload) {
        let _ = fs::write(path, content);
    }
}

/// Load sync memory. When missing, bootstrap from what is already in AppData.
/// Missing bundled plugins are NOT treated as removed — that wrongly blocked new
/// plugins (e.g. Picture Settings) on upgrades. Removals are recorded only after
/// a plugin was previously present (`seen`) and then deleted by the user.
fn load_plugin_sync_state(_bundled_stems: &HashSet<String>) -> (HashSet<String>, HashSet<String>) {
    let path = plugin_sync_state_path();
    if path.exists() {
        if let Ok(content) = fs::read_to_string(&path) {
            if let Ok(value) = serde_json::from_str::<serde_json::Value>(&content) {
                let seen = read_string_set(value.get("seen"));
                let mut removed = read_string_set(value.get("removed"));
                // Heal early 2.3.4 bootstrap bug: stems marked removed without ever
                // having been seen (new plugins incorrectly blocked on upgrade).
                removed.retain(|stem| seen.contains(stem));
                return (seen, removed);
            }
        }
    }

    let present: HashSet<String> = walk_files(&plugins_dir(), PLUGIN_EXT)
        .into_iter()
        .map(|rel| plugin_stem(&rel))
        .collect();

    // Fresh or existing install without sync state: only remember what is present.
    // Anything bundled but missing will be installed as a new plugin.
    (present, HashSet::new())
}

fn is_plugin_script(relative: &str) -> bool {
    relative.replace('\\', "/").ends_with(PLUGIN_EXT)
}

/// What to do when a bundled plugin file is not in AppData yet.
/// A missing `.plugin.js` can mean the user deleted the plugin.
/// A missing schema next to an installed script does not.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum MissingBundledFile {
    Skip,
    RememberRemoved,
    Install,
}

fn missing_bundled_file(is_script: bool, seen: bool, removed: bool) -> MissingBundledFile {
    if removed {
        return MissingBundledFile::Skip;
    }
    if is_script && seen {
        return MissingBundledFile::RememberRemoved;
    }
    MissingBundledFile::Install
}

fn install_bundled_file(from: &Path, to: &Path) -> bool {
    if to.exists() && files_content_equal(from, to) {
        return true;
    }
    if let Some(parent) = to.parent() {
        let _ = fs::create_dir_all(parent);
    }
    fs::copy(from, to).is_ok()
}

/// Sync install plugins → AppData without restoring plugins the user deleted.
fn sync_bundled_plugins() {
    let source = bundled_plugins_dir();
    let target = plugins_dir();
    if !source.exists() {
        return;
    }
    let _ = fs::create_dir_all(&target);
    for stem in RETIRED_PLUGINS {
        for ext in [PLUGIN_EXT, ".plugin.json", PLUGIN_SCHEMA_EXT] {
            let _ = fs::remove_file(target.join(format!("{stem}{ext}")));
        }
    }

    let bundled_rels = {
        let mut files = walk_files(&source, PLUGIN_EXT);
        files.extend(walk_files(&source, PLUGIN_SCHEMA_EXT));
        files
    };
    let bundled_stems: HashSet<String> = bundled_rels.iter().map(|rel| plugin_stem(rel)).collect();
    let (mut seen, mut removed) = load_plugin_sync_state(&bundled_stems);

    for rel in bundled_rels.iter().filter(|rel| is_plugin_script(rel)) {
        let stem = plugin_stem(rel);
        let from = source.join(rel);
        let to = target.join(rel);

        if to.exists() {
            removed.remove(&stem);
            seen.insert(stem);
            let _ = install_bundled_file(&from, &to);
            continue;
        }

        match missing_bundled_file(true, seen.contains(&stem), removed.contains(&stem)) {
            MissingBundledFile::Skip => {}
            MissingBundledFile::RememberRemoved => {
                removed.insert(stem);
            }
            MissingBundledFile::Install => {
                if install_bundled_file(&from, &to) {
                    seen.insert(stem);
                }
            }
        }
    }

    for rel in bundled_rels.iter().filter(|rel| !is_plugin_script(rel)) {
        let stem = plugin_stem(rel);
        if missing_bundled_file(false, seen.contains(&stem), removed.contains(&stem))
            == MissingBundledFile::Skip
        {
            continue;
        }
        let from = source.join(rel);
        let to = target.join(rel);
        if install_bundled_file(&from, &to) {
            seen.insert(stem);
        }
    }

    write_plugin_sync_state(&seen, &removed);
}

fn sync_bundled_assets(source: &Path, target: &Path, extension: &str) {
    if !source.exists() {
        return;
    }

    let _ = fs::create_dir_all(target);
    copy_tree(source, target, extension);
}

fn copy_tree(source: &Path, target: &Path, extension: &str) {
    let entries = match fs::read_dir(source) {
        Ok(entries) => entries,
        Err(_) => return,
    };

    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            let child_target = target.join(entry.file_name());
            let _ = fs::create_dir_all(&child_target);
            copy_tree(&path, &child_target, extension);
            continue;
        }

        let Some(file_name) = path.file_name().and_then(|name| name.to_str()) else {
            continue;
        };
        if file_name.ends_with(extension) {
            let destination = target.join(file_name);
            // Skip rewrite when the AppData copy already matches the bundled file.
            // Unconditional copy every launch triggers antivirus rescans.
            if files_content_equal(&path, &destination) {
                continue;
            }
            let _ = fs::copy(&path, &destination);
        }
    }
}

/// Fast equality check: size + mtime first, then full byte compare if metadata
/// matches are inconclusive (e.g. destination missing or clocks differ).
fn files_content_equal(source: &Path, destination: &Path) -> bool {
    let Ok(src_meta) = fs::metadata(source) else {
        return false;
    };
    let Ok(dst_meta) = fs::metadata(destination) else {
        return false;
    };
    if src_meta.len() != dst_meta.len() {
        return false;
    }
    // Same size + same modified time → treat as unchanged (avoids reading large themes).
    if let (Ok(src_mtime), Ok(dst_mtime)) = (src_meta.modified(), dst_meta.modified()) {
        if src_mtime == dst_mtime {
            return true;
        }
    }
    match (fs::read(source), fs::read(destination)) {
        (Ok(a), Ok(b)) => a == b,
        _ => false,
    }
}

pub fn walk_files(dir: &Path, extension: &str) -> Vec<String> {
    if !dir.exists() {
        return Vec::new();
    }

    let mut files = Vec::new();
    walk_files_inner(dir, dir, extension, &mut files);
    files.sort();
    files
}

fn walk_files_inner(root: &Path, current: &Path, extension: &str, files: &mut Vec<String>) {
    let entries = match fs::read_dir(current) {
        Ok(entries) => entries,
        Err(_) => return,
    };

    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            walk_files_inner(root, &path, extension, files);
            continue;
        }

        if path
            .extension()
            .and_then(|ext| ext.to_str())
            .is_some_and(|ext| {
                format!(".{ext}") == extension || path.to_string_lossy().ends_with(extension)
            })
        {
            if let Ok(relative) = path.strip_prefix(root) {
                files.push(relative.to_string_lossy().replace('\\', "/"));
            }
        }
    }
}

fn is_safe_relative_asset(relative_path: &str) -> bool {
    let normalized = relative_path.replace('\\', "/");
    if normalized.is_empty() || Path::new(relative_path).is_absolute() {
        return false;
    }
    !normalized.split('/').any(|segment| {
        segment.is_empty() || segment == "." || segment == ".." || segment.contains(':')
    })
}

fn is_path_inside(root: &Path, candidate: &Path) -> bool {
    let Ok(root) = fs::canonicalize(root) else {
        return false;
    };
    let candidate = match fs::canonicalize(candidate) {
        Ok(path) => path,
        Err(_) => return false,
    };
    candidate.starts_with(&root)
}

pub fn resolve_asset_path(relative_path: &str) -> Option<PathBuf> {
    let normalized = relative_path.replace('\\', "/");
    if !is_safe_relative_asset(&normalized) {
        return None;
    }

    let plugins = plugins_dir();
    let themes = themes_dir();

    let direct = plugins.join(&normalized);
    if direct.exists() && is_path_inside(&plugins, &direct) {
        return Some(direct);
    }

    let theme_direct = themes.join(&normalized);
    if theme_direct.exists() && is_path_inside(&themes, &theme_direct) {
        return Some(theme_direct);
    }

    let file_name = Path::new(&normalized)
        .file_name()
        .map(|name| name.to_string_lossy().to_string())?;

    for file in walk_files(&plugins, PLUGIN_EXT) {
        if file.rsplit('/').next() == Some(file_name.as_str()) {
            let path = plugins.join(&file);
            if is_path_inside(&plugins, &path) {
                return Some(path);
            }
        }
    }

    for file in walk_files(&themes, THEME_EXT) {
        if file.rsplit('/').next() == Some(file_name.as_str()) {
            let path = themes.join(&file);
            if is_path_inside(&themes, &path) {
                return Some(path);
            }
        }
    }

    None
}

pub fn is_allowed_open_folder(path: &str) -> bool {
    if path.is_empty() {
        return false;
    }
    let candidate = PathBuf::from(path);
    if !candidate.is_dir() {
        return false;
    }
    let Ok(canon) = fs::canonicalize(&candidate) else {
        return false;
    };
    let roots = [
        app_data_dir(),
        bundled_root(),
        bundled_plugins_dir(),
        bundled_themes_dir(),
        bundled_root().join("shaders"),
    ];
    roots.iter().any(|root| {
        fs::canonicalize(root)
            .ok()
            .is_some_and(|root| canon.starts_with(&root))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolve_asset_path_rejects_traversal() {
        assert!(resolve_asset_path("../secret.plugin.js").is_none());
        assert!(resolve_asset_path("foo/../../bar.plugin.js").is_none());
        assert!(resolve_asset_path(r"C:\Windows\notepad.exe").is_none());
        assert!(resolve_asset_path("").is_none());
    }

    #[test]
    fn open_folder_rejects_empty_and_files() {
        assert!(!is_allowed_open_folder(""));
        assert!(!is_allowed_open_folder(r"C:\Windows\System32\cmd.exe"));
    }

    #[test]
    fn missing_schema_is_installed_when_plugin_stays() {
        assert_eq!(
            missing_bundled_file(false, true, false),
            MissingBundledFile::Install
        );
        assert_eq!(
            missing_bundled_file(true, true, false),
            MissingBundledFile::RememberRemoved
        );
        assert_eq!(
            missing_bundled_file(false, true, true),
            MissingBundledFile::Skip
        );
    }
}
