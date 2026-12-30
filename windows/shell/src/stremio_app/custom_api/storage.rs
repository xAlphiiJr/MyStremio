use super::paths::{plugins_dir, resolve_asset_path, themes_dir, walk_files};
use serde_json::{json, Map, Value};
use std::{
    collections::{BTreeMap, HashMap},
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::{Mutex, MutexGuard},
    time::{SystemTime, UNIX_EPOCH},
};

const PLUGIN_CONFIG_EXT: &str = ".plugin.json";
const PLUGIN_SCHEMA_EXT: &str = ".plugin.schema.json";
const THEME_EXT: &str = ".theme.css";
const PLUGIN_EXT: &str = ".plugin.js";
const PREFERENCES_FILE: &str = "mystremio-settings.json";
const AUTOSKIP_FILE: &str = "mystremio-autoskip.json";
const PLAYER_VOLUME_FILE: &str = "mystremio-player-volume.json";

static PREFERENCES_LOCK: Mutex<()> = Mutex::new(());
/// Saving one plugin setting rewrites the whole config file, and Android runs requests in parallel.
static PLUGIN_CONFIG_LOCK: Mutex<()> = Mutex::new(());
/// Last read or saved preferences, keyed by file path. Only touched while holding
/// `PREFERENCES_LOCK`; a ratings request asked for API keys ~11 times, each a file read + parse.
static PREFERENCES_CACHE: Mutex<Option<(PathBuf, Value)>> = Mutex::new(None);

fn preferences_cache() -> MutexGuard<'static, Option<(PathBuf, Value)>> {
    PREFERENCES_CACHE
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

pub type RegisteredSchemas = HashMap<String, Value>;

fn lock_preferences() -> MutexGuard<'static, ()> {
    PREFERENCES_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn lock_plugin_configs() -> MutexGuard<'static, ()> {
    PLUGIN_CONFIG_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

pub fn list_plugin_files() -> Vec<String> {
    walk_files(&plugins_dir(), PLUGIN_EXT)
}

pub fn list_theme_files() -> Vec<String> {
    walk_files(&themes_dir(), THEME_EXT)
}

pub fn read_theme_css(file_name: &str) -> Option<String> {
    let path = resolve_asset_path(file_name)?;
    if !path
        .file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| name.ends_with(THEME_EXT))
    {
        return None;
    }
    fs::read_to_string(path).ok()
}

pub fn read_plugin_source(file_ref: &str) -> Option<String> {
    let path = resolve_asset_path(file_ref)?;
    if !path
        .file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| name.ends_with(PLUGIN_EXT))
    {
        return None;
    }
    fs::read_to_string(path).ok()
}

pub fn read_asset_metadata(relative_path: &str) -> Value {
    let Some(path) = resolve_asset_path(relative_path) else {
        return json!(null);
    };

    let content = match fs::read_to_string(&path) {
        Ok(content) => content,
        Err(_) => return json!(null),
    };

    let read_tag = |tag: &str| -> Option<String> {
        let marker = format!("@{tag} ");
        for line in content.lines().take(40) {
            let trimmed = line.trim();
            for candidate in [
                trimmed,
                trimmed.strip_prefix("// ").unwrap_or(trimmed),
                trimmed.strip_prefix("* ").unwrap_or(trimmed),
            ] {
                if let Some(value) = candidate.strip_prefix(&marker) {
                    return Some(value.trim().to_string());
                }
            }
        }
        None
    };

    json!({
        "name": read_tag("name").unwrap_or_else(|| path.file_name().unwrap_or_default().to_string_lossy().to_string()),
        "description": read_tag("description").unwrap_or_default(),
        "version": read_tag("version").unwrap_or_else(|| "0.0.0".to_string()),
        "author": read_tag("author").unwrap_or_else(|| "Unknown".to_string()),
        "category": read_tag("category").unwrap_or_default(),
    })
}

pub fn read_user_preferences() -> Value {
    let _guard = lock_preferences();
    read_user_preferences_unlocked().unwrap_or_else(|error| {
        eprintln!("[MyStremio] cannot read preferences: {error}");
        default_preferences()
    })
}

/// Changes the saved preferences in one step. When the file cannot be read, nothing is written:
/// saving defaults over it would erase the API keys and the login.
pub fn update_user_preferences(change: impl FnOnce(&mut Map<String, Value>)) {
    let _guard = lock_preferences();
    match read_user_preferences_unlocked() {
        Ok(mut prefs) => {
            if let Some(obj) = prefs.as_object_mut() {
                let before = obj.clone();
                change(obj);
                if *obj != before {
                    save_user_preferences_unlocked(&prefs);
                }
            }
        }
        Err(error) => eprintln!("[MyStremio] preferences not changed, cannot read them: {error}"),
    }
}

/// Public IPC view: never returns the stored Stremio session blob.
pub fn read_user_preferences_public() -> Value {
    let mut prefs = read_user_preferences();
    if let Some(obj) = prefs.as_object_mut() {
        obj.remove("authProfile");
    }
    prefs
}

/// A read error is returned and never cached, so the next call tries the file again.
fn read_user_preferences_unlocked() -> std::io::Result<Value> {
    let path = preferences_path();
    if let Some((cached_path, value)) = preferences_cache().as_ref() {
        if *cached_path == path {
            return Ok(value.clone());
        }
    }
    let value = match read_text_or_bak(&path)? {
        None => default_preferences(),
        Some(content) => match serde_json::from_str::<Value>(&content) {
            Ok(value) => normalize_preferences(value),
            Err(error) => {
                backup_corrupt_preferences(&content);
                eprintln!(
                    "[MyStremio] preferences file was corrupt ({error}); backed up and reset to defaults"
                );
                default_preferences()
            }
        },
    };
    *preferences_cache() = Some((path, value.clone()));
    Ok(value)
}

fn backup_corrupt_preferences(content: &str) {
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .unwrap_or(0);
    let backup = preferences_path().with_file_name(format!("{PREFERENCES_FILE}.corrupt-{ts}"));
    if let Err(error) = fs::write(&backup, content) {
        eprintln!(
            "[MyStremio] cannot write preferences backup {}: {error}",
            backup.display()
        );
    }
}

/// Windows cannot rename onto an existing file. Move the live file to `.json.bak`
/// first so a crash never leaves the settings missing.
pub(super) fn write_text_atomic(path: &Path, content: &str) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = path.with_extension("json.tmp");
    let bak = path.with_extension("json.bak");
    let mut file = fs::File::create(&tmp)?;
    file.write_all(content.as_bytes())?;
    // On disk before it replaces the old file: a power cut would otherwise leave an empty one.
    file.sync_all()?;
    drop(file);
    if path.exists() {
        let _ = fs::remove_file(&bak);
        fs::rename(path, &bak)?;
    }
    if let Err(error) = fs::rename(&tmp, path) {
        if !path.exists() && bak.exists() {
            let _ = fs::rename(&bak, path);
        }
        return Err(error);
    }
    let _ = fs::remove_file(&bak);
    Ok(())
}

pub(super) fn read_text_or_bak(path: &Path) -> std::io::Result<Option<String>> {
    if path.exists() {
        // A virus scanner or backup tool may hold the file for a moment.
        for _ in 0..5 {
            if let Ok(content) = fs::read_to_string(path) {
                return Ok(Some(content));
            }
            std::thread::sleep(std::time::Duration::from_millis(40));
        }
        return fs::read_to_string(path).map(Some);
    }
    let bak = path.with_extension("json.bak");
    if !bak.exists() {
        return Ok(None);
    }
    let content = fs::read_to_string(&bak)?;
    let _ = fs::rename(&bak, path);
    Ok(Some(content))
}

pub fn save_user_preferences(preferences: &Value) {
    let _guard = lock_preferences();
    save_user_preferences_unlocked(preferences);
}

fn save_user_preferences_unlocked(preferences: &Value) {
    // Many JS callers (persistUserPreferences) omit apiKeys / uiScaleByMonitor /
    // uiScaleAdaptedMonitors. Preserve those from disk whenever the key is absent.
    let mut merged = preferences.clone();
    if let Some(obj) = merged.as_object_mut() {
        const KEPT: [&str; 4] = [
            "apiKeys",
            "authProfile",
            "uiScaleByMonitor",
            "uiScaleAdaptedMonitors",
        ];
        if KEPT.iter().any(|field| obj.get(*field).is_none()) {
            // One disk read for all kept fields (was one read and parse per field).
            let existing = match read_text_or_bak(&preferences_path()) {
                Ok(content) => content.and_then(|text| serde_json::from_str::<Value>(&text).ok()),
                Err(error) => {
                    eprintln!(
                        "[MyStremio] preferences not saved, cannot read the old ones: {error}"
                    );
                    return;
                }
            };
            if let Some(existing) = existing {
                for field in KEPT {
                    if obj.get(field).is_none() {
                        if let Some(value) = existing.get(field) {
                            obj.insert(field.to_string(), value.clone());
                        }
                    }
                }
            }
        }
    }
    let normalized = normalize_preferences(merged);
    // Drop the cache first: if the write fails, the next read goes back to disk.
    *preferences_cache() = None;
    if let Ok(content) = serde_json::to_string_pretty(&normalized) {
        let path = preferences_path();
        match write_text_atomic(&path, &content) {
            Ok(()) => *preferences_cache() = Some((path, normalized)),
            Err(error) => eprintln!("[MyStremio] cannot save preferences: {error}"),
        }
    }
}

pub fn read_autoskip_settings() -> Value {
    let path = autoskip_path();
    if !path.exists() {
        let defaults = default_autoskip_preferences();
        save_autoskip_settings(&defaults);
        return defaults;
    }

    fs::read_to_string(path)
        .ok()
        .and_then(|content| serde_json::from_str::<Value>(&content).ok())
        .map(|value| normalize_autoskip_preferences(Some(&value)))
        .unwrap_or_else(default_autoskip_preferences)
}

pub fn save_autoskip_settings(settings: &Value) {
    let normalized = normalize_autoskip_preferences(Some(settings));
    if let Some(parent) = autoskip_path().parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(content) = serde_json::to_string_pretty(&normalized) {
        let _ = fs::write(autoskip_path(), content);
    }
}

pub fn read_player_volume() -> Value {
    let path = player_volume_path();
    if !path.exists() {
        return default_player_volume();
    }

    fs::read_to_string(path)
        .ok()
        .and_then(|content| serde_json::from_str::<Value>(&content).ok())
        .map(normalize_player_volume)
        .unwrap_or_else(default_player_volume)
}

pub fn save_player_volume(settings: &Value) {
    let normalized = normalize_player_volume(settings.clone());
    if let Some(parent) = player_volume_path().parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(content) = serde_json::to_string_pretty(&normalized) {
        let _ = fs::write(player_volume_path(), content);
    }
}

/// The name becomes part of a file path, so it must be a plain file name.
fn is_plugin_base_name(name: &str) -> bool {
    !name.is_empty() && !name.contains(['/', '\\', ':', '\0'])
}

pub fn get_plugin_config(plugin_base_name: &str) -> Value {
    if !is_plugin_base_name(plugin_base_name) {
        return json!({});
    }
    let _guard = lock_plugin_configs();
    let path = plugin_config_path(plugin_base_name);
    let config = read_json_object(&path);
    if plugin_base_name == "data-enrichment" {
        return repair_data_enrichment_config(config, &path);
    }
    config
}

pub fn get_plugin_setting(plugin_base_name: &str, key: &str) -> Value {
    let config = get_plugin_config(plugin_base_name);
    config.get(key).cloned().unwrap_or(Value::Null)
}

pub fn save_plugin_setting(plugin_base_name: &str, key: &str, value: Value) -> Value {
    if !is_plugin_base_name(plugin_base_name) {
        return json!({});
    }
    let _guard = lock_plugin_configs();
    let path = plugin_config_path(plugin_base_name);
    let mut config = read_json_object(&path);
    if let Value::Object(ref mut map) = config {
        map.insert(key.to_string(), value);
    }
    write_json_object(&path, &config);
    config
}

pub fn register_plugin_schema(
    schemas: &std::sync::Mutex<RegisteredSchemas>,
    plugin_base_name: &str,
    schema: Value,
) -> bool {
    if !is_plugin_base_name(plugin_base_name) || !schema.is_array() {
        return false;
    }

    if let Ok(mut guard) = schemas.lock() {
        guard.insert(plugin_base_name.to_string(), schema.clone());
    }

    let path = plugin_schema_path(plugin_base_name);
    if let Ok(content) = serde_json::to_string_pretty(&schema) {
        if let Some(parent) = path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let _ = fs::write(path, content);
    }
    true
}

pub fn get_registered_schema(
    schemas: &std::sync::Mutex<RegisteredSchemas>,
    plugin_base_name: &str,
) -> Value {
    schemas
        .lock()
        .ok()
        .and_then(|guard| guard.get(plugin_base_name).cloned())
        .unwrap_or(Value::Null)
}

pub fn clear_registered_schema(
    schemas: &std::sync::Mutex<RegisteredSchemas>,
    plugin_base_name: &str,
) -> bool {
    schemas
        .lock()
        .ok()
        .and_then(|mut guard| guard.remove(plugin_base_name))
        .is_some()
}

pub fn load_registered_schemas() -> RegisteredSchemas {
    let mut schemas = RegisteredSchemas::new();
    for file in walk_files(&plugins_dir(), PLUGIN_SCHEMA_EXT) {
        let base_name = Path::new(&file)
            .file_name()
            .and_then(|name| name.to_str())
            .map(|name| name.trim_end_matches(PLUGIN_SCHEMA_EXT).to_string());
        let Some(base_name) = base_name else {
            continue;
        };
        let path = plugins_dir().join(&file);
        if let Ok(content) = fs::read_to_string(path) {
            let normalized = content.trim_start_matches('\u{feff}');
            if let Ok(schema) = serde_json::from_str::<Value>(normalized) {
                schemas.insert(base_name, schema);
            }
        }
    }
    schemas
}

fn repair_data_enrichment_config(config: Value, path: &Path) -> Value {
    if config.get("tmdbApiKey").and_then(|v| v.as_str()).is_some() {
        // Respect explicit user choice, including an intentionally empty key.
        return config;
    }

    let mistaken_path = plugins_dir().join("tmdbApiKey.plugin.json");
    let mistaken = read_json_object(&mistaken_path);
    let Some(mistaken_map) = mistaken.as_object() else {
        return config;
    };

    for (key, value) in mistaken_map {
        let candidate = value
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| key.trim());
        if !looks_like_api_key(candidate) {
            continue;
        }
        let mut repaired = config;
        if let Value::Object(ref mut map) = repaired {
            map.insert(
                "tmdbApiKey".to_string(),
                Value::String(candidate.to_string()),
            );
            write_json_object(path, &repaired);
        }
        return repaired;
    }

    config
}

fn looks_like_api_key(value: &str) -> bool {
    value.len() >= 16 && value.chars().all(|c| c.is_ascii_hexdigit())
}

fn preferences_path() -> std::path::PathBuf {
    super::paths::app_data_dir().join(PREFERENCES_FILE)
}

fn autoskip_path() -> std::path::PathBuf {
    super::paths::app_data_dir().join(AUTOSKIP_FILE)
}

fn player_volume_path() -> std::path::PathBuf {
    super::paths::app_data_dir().join(PLAYER_VOLUME_FILE)
}

fn default_player_volume() -> Value {
    json!({
        "level": Value::Null,
        "muted": Value::Null
    })
}

fn normalize_player_volume(value: Value) -> Value {
    let Some(volume) = value.as_object() else {
        return default_player_volume();
    };

    let level = volume
        .get("level")
        .and_then(|v| v.as_f64())
        .map(|level| level.clamp(0.0, 200.0).round());

    json!({
        "level": level,
        "muted": volume.get("muted").and_then(|v| v.as_bool())
    })
}

fn plugin_config_path(plugin_base_name: &str) -> std::path::PathBuf {
    if let Some(existing) = find_plugin_config_path(plugin_base_name) {
        return existing;
    }
    if let Some(js_path) = find_plugin_js_path(plugin_base_name) {
        return js_path.with_file_name(format!("{plugin_base_name}{PLUGIN_CONFIG_EXT}"));
    }
    // No matching plugin.js yet — keep writes out of the plugins root by using player/.
    plugins_dir()
        .join("player")
        .join(format!("{plugin_base_name}{PLUGIN_CONFIG_EXT}"))
}

fn plugin_schema_path(plugin_base_name: &str) -> std::path::PathBuf {
    if let Some(config_path) = find_plugin_config_path(plugin_base_name) {
        return config_path.with_file_name(format!("{plugin_base_name}{PLUGIN_SCHEMA_EXT}"));
    }
    if let Some(js_path) = find_plugin_js_path(plugin_base_name) {
        return js_path.with_file_name(format!("{plugin_base_name}{PLUGIN_SCHEMA_EXT}"));
    }
    plugins_dir()
        .join("player")
        .join(format!("{plugin_base_name}{PLUGIN_SCHEMA_EXT}"))
}

fn find_plugin_config_path(plugin_base_name: &str) -> Option<std::path::PathBuf> {
    let expected = format!("{plugin_base_name}{PLUGIN_CONFIG_EXT}");
    let mut root_hit: Option<PathBuf> = None;
    for file in walk_files(&plugins_dir(), PLUGIN_CONFIG_EXT) {
        if Path::new(&file).file_name().and_then(|name| name.to_str()) != Some(expected.as_str()) {
            continue;
        }
        let full = plugins_dir().join(&file);
        if file.contains('/') {
            return Some(full);
        }
        root_hit = Some(full);
    }
    root_hit
}

/// Resolves the AppData path of `{name}.plugin.js` (category-aware).
fn find_plugin_js_path(plugin_base_name: &str) -> Option<std::path::PathBuf> {
    let expected = format!("{plugin_base_name}{PLUGIN_EXT}");
    for file in walk_files(&plugins_dir(), PLUGIN_EXT) {
        if Path::new(&file).file_name().and_then(|name| name.to_str()) == Some(expected.as_str()) {
            return Some(plugins_dir().join(file));
        }
    }
    None
}

fn default_preferences() -> Value {
    json!({
        "enabledPlugins": [],
        "currentTheme": "liquid-glass.theme.css",
        "autoskip": default_autoskip_preferences(),
        "metadataAddon": "",
        "disabledAddonUrls": [],
        "preload": "10",
        "volume": {
            "level": null,
            "muted": null
        },
        "discordPresence": {
            "enabled": false,
            "showPaused": true,
            "showMenu": true
        },
        "library": {
            "foldersRaw": "[]",
            "activeFolderId": ""
        },
        "language": {
            "favAudio": [],
            "activeAudio": "",
            "favSubs": [],
            "activeSubs": "",
            "subsOrder": {}
        },
        "onboarding": {
            "tmdbNoticeShown": false,
            "defaultsApplied": false,
            "playerInfoApplied": false
        },
        "uiScale": 100,
        "uiScaleByMonitor": {},
        "uiScaleAdaptedMonitors": [],
        "apiKeys": {}
    })
}

fn default_autoskip_preferences() -> Value {
    json!({
        "intro": false,
        "credits": false,
        "recap": false,
        "preview": false
    })
}

fn normalize_autoskip_preferences(value: Option<&Value>) -> Value {
    let Some(autoskip) = value.and_then(|v| v.as_object()) else {
        return default_autoskip_preferences();
    };

    let mut out = json!({
        "intro": autoskip.get("intro").and_then(|v| v.as_bool()).unwrap_or(false),
        "credits": autoskip.get("credits").and_then(|v| v.as_bool()).unwrap_or(false),
        "recap": autoskip.get("recap").and_then(|v| v.as_bool()).unwrap_or(false),
    });
    // Old files have no preview key. Writing false here would beat localStorage on the next launch.
    if let Some(preview) = autoskip.get("preview").and_then(|v| v.as_bool()) {
        out.as_object_mut()
            .expect("autoskip object")
            .insert("preview".to_string(), json!(preview));
    }
    out
}

fn normalize_preferences(value: Value) -> Value {
    let enabled = value
        .get("enabledPlugins")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    let current_theme = value
        .get("currentTheme")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let autoskip = normalize_autoskip_preferences(value.get("autoskip"));
    let metadata_addon = value
        .get("metadataAddon")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let disabled_addon_urls = value
        .get("disabledAddonUrls")
        .and_then(|v| v.as_array())
        .map(|arr| {
            let mut urls = arr
                .iter()
                .filter_map(|item| item.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(|s| {
                    // Soft-disable stores transport bases (no /manifest.json).
                    let trimmed = s.split('?').next().unwrap_or(s).trim_end_matches('/');
                    if let Some(base) = trimmed
                        .strip_suffix("/manifest.json")
                        .or_else(|| trimmed.strip_suffix("/manifest.JSON"))
                    {
                        base.trim_end_matches('/').to_string()
                    } else {
                        trimmed.to_string()
                    }
                })
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>();
            urls.sort();
            urls.dedup();
            urls
        })
        .unwrap_or_default();
    let preload = value
        .get("preload")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "10".to_string());
    let volume = value
        .get("volume")
        .and_then(|v| v.as_object())
        .map(|vol| {
            let level = vol
                .get("level")
                .and_then(|v| v.as_f64())
                .map(|level| level.clamp(0.0, 200.0).round());
            json!({
                "level": level,
                "muted": vol.get("muted").and_then(|v| v.as_bool())
            })
        })
        .unwrap_or_else(|| {
            json!({
                "level": Value::Null,
                "muted": Value::Null
            })
        });
    let discord_presence = value
        .get("discordPresence")
        .and_then(|v| v.as_object())
        .map(|settings| {
            json!({
                "enabled": settings.get("enabled").and_then(|v| v.as_bool()).unwrap_or(false),
                "showPaused": settings.get("showPaused").and_then(|v| v.as_bool()).unwrap_or(true),
                "showMenu": settings.get("showMenu").and_then(|v| v.as_bool()).unwrap_or(true)
            })
        })
        .unwrap_or_else(|| {
            json!({
                "enabled": false,
                "showPaused": true,
                "showMenu": true
            })
        });
    let library = value
        .get("library")
        .and_then(|v| v.as_object())
        .map(|state| {
            json!({
                "foldersRaw": state.get("foldersRaw").and_then(|v| v.as_str()).unwrap_or("[]"),
                "activeFolderId": state.get("activeFolderId").and_then(|v| v.as_str()).unwrap_or("")
            })
        })
        .unwrap_or_else(|| {
            json!({
                "foldersRaw": "[]",
                "activeFolderId": ""
            })
        });
    let language = value
        .get("language")
        .and_then(|v| v.as_object())
        .map(|lang| {
            json!({
                "favAudio": lang.get("favAudio").and_then(|v| v.as_array()).cloned().unwrap_or_default(),
                "activeAudio": lang.get("activeAudio").and_then(|v| v.as_str()).unwrap_or(""),
                "favSubs": lang.get("favSubs").and_then(|v| v.as_array()).cloned().unwrap_or_default(),
                "activeSubs": lang.get("activeSubs").and_then(|v| v.as_str()).unwrap_or(""),
                "subsOrder": lang.get("subsOrder").and_then(|v| v.as_object()).cloned().unwrap_or_default()
            })
        })
        .unwrap_or_else(|| {
            json!({
                "favAudio": [],
                "activeAudio": "",
                "favSubs": [],
                "activeSubs": "",
                "subsOrder": {}
            })
        });
    let onboarding = value
        .get("onboarding")
        .and_then(|v| v.as_object())
        .map(|state| {
            json!({
                "tmdbNoticeShown": state.get("tmdbNoticeShown").and_then(|v| v.as_bool()).unwrap_or(false),
                "defaultsApplied": state.get("defaultsApplied").and_then(|v| v.as_bool()).unwrap_or(false),
                "playerInfoApplied": state.get("playerInfoApplied").and_then(|v| v.as_bool()).unwrap_or(false)
            })
        })
        .unwrap_or_else(|| {
            json!({
                "tmdbNoticeShown": false,
                "defaultsApplied": false,
                "playerInfoApplied": false
            })
        });
    let auth_profile = value
        .get("authProfile")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
        .unwrap_or_default();
    let ui_scale = normalize_ui_scale_percent(value.get("uiScale"));
    let ui_scale_by_monitor = ui_scale_by_monitor_json(&normalize_ui_scale_by_monitor(
        value.get("uiScaleByMonitor"),
    ));
    let ui_scale_adapted_monitors =
        normalize_ui_scale_adapted_monitors(value.get("uiScaleAdaptedMonitors"));
    let api_keys = super::api_keys::normalize_api_keys(value.get("apiKeys"));

    json!({
        "enabledPlugins": enabled,
        "currentTheme": current_theme,
        "autoskip": autoskip,
        "metadataAddon": metadata_addon,
        "disabledAddonUrls": disabled_addon_urls,
        "preload": preload,
        "volume": volume,
        "discordPresence": discord_presence,
        "library": library,
        "language": language,
        "onboarding": onboarding,
        "authProfile": auth_profile,
        "uiScale": ui_scale,
        "uiScaleByMonitor": ui_scale_by_monitor,
        "uiScaleAdaptedMonitors": ui_scale_adapted_monitors,
        "apiKeys": api_keys
    })
}

fn read_json_object(path: &Path) -> Value {
    if !path.exists() {
        // Do not create empty files on read — that littered plugins/ root with {}.
        return Value::Object(Map::new());
    }

    fs::read_to_string(path)
        .ok()
        .and_then(|content| serde_json::from_str::<Value>(&content).ok())
        .unwrap_or_else(|| Value::Object(Map::new()))
}

pub fn read_language_names() -> Value {
    static LANGUAGE_NAMES_CACHE: std::sync::OnceLock<Value> = std::sync::OnceLock::new();
    LANGUAGE_NAMES_CACHE
        .get_or_init(|| {
            const LANGUAGE_NAMES: &str = include_str!("../../../assets/languageNames.json");
            serde_json::from_str(LANGUAGE_NAMES).unwrap_or_else(|_| json!({}))
        })
        .clone()
}

/// localStorage keys mirrored from `mystremio-settings.json`.
///
/// These MUST stay in sync with the constants in `assets/custom_bootstrap.js`. WebView2
/// does not durably flush its localStorage write-ahead log when the app is closed while
/// the shell keeps running in the tray, so any setting written only at runtime is lost on
/// the next launch. Re-injecting every persisted value before `main.js` (put-if-absent)
/// makes settings survive restarts and updates without depending on the async JS hydrate.
fn collect_early_storage_pairs(prefs: &Value) -> Map<String, Value> {
    let mut pairs: Map<String, Value> = Map::new();
    let mut put = |key: &str, value: String| {
        pairs.insert(key.to_string(), Value::String(value));
    };

    if let Some(plugins) = prefs.get("enabledPlugins").and_then(|v| v.as_array()) {
        if let Ok(json) = serde_json::to_string(plugins) {
            put("enabledPlugins", json);
        }
    }
    if let Some(theme) = prefs
        .get("currentTheme")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
    {
        put("currentTheme", theme.to_string());
    }
    if let Some(addon) = prefs
        .get("metadataAddon")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
    {
        put("stremio-custom-metadata-addon", addon.to_string());
    }
    if let Some(disabled) = prefs.get("disabledAddonUrls").and_then(|v| v.as_array()) {
        if let Ok(json) = serde_json::to_string(disabled) {
            put("stremio-custom-disabled-addon-urls", json);
        }
    }
    if let Some(preload) = prefs
        .get("preload")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
    {
        put("stremio-custom-preload-secs", preload.to_string());
    }
    put(
        "stremio-custom-ui-scale-percent",
        read_ui_scale_percent_from_value(&prefs).to_string(),
    );

    if let Some(volume) = prefs.get("volume") {
        if let Some(level) = volume.get("level").and_then(|v| v.as_f64()) {
            put(
                "stremio-custom-player-volume",
                (level.clamp(0.0, 200.0).round() as i64).to_string(),
            );
        }
        if let Some(muted) = volume.get("muted").and_then(|v| v.as_bool()) {
            put("stremio-custom-player-muted", muted.to_string());
        }
    }

    if let Some(autoskip) = prefs.get("autoskip") {
        for (id, key) in [
            ("intro", "stremio-custom-autoskip-intro"),
            ("credits", "stremio-custom-autoskip-credits"),
            ("recap", "stremio-custom-autoskip-recap"),
            ("preview", "stremio-custom-autoskip-preview"),
        ] {
            if let Some(value) = autoskip.get(id).and_then(|v| v.as_bool()) {
                put(key, value.to_string());
            }
        }
    }

    if let Some(discord) = prefs.get("discordPresence") {
        for (id, key) in [
            ("enabled", "stremio-custom-discord-rp-enabled"),
            ("showPaused", "stremio-custom-discord-rp-show-paused"),
            ("showMenu", "stremio-custom-discord-rp-show-menu"),
        ] {
            if let Some(value) = discord.get(id).and_then(|v| v.as_bool()) {
                put(key, value.to_string());
            }
        }
    }

    if let Some(library) = prefs.get("library") {
        if let Some(folders) = library
            .get("foldersRaw")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty() && *s != "[]")
        {
            put("stremio-custom-library-folders", folders.to_string());
        }
        if let Some(active) = library
            .get("activeFolderId")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
        {
            put("stremio-custom-library-active-folder", active.to_string());
        }
    }

    if let Some(language) = prefs.get("language") {
        if let Some(fav) = language.get("favAudio").and_then(|v| v.as_array()) {
            if !fav.is_empty() {
                if let Ok(json) = serde_json::to_string(fav) {
                    put("stremio-custom-fav-audio", json);
                }
            }
        }
        if let Some(fav) = language.get("favSubs").and_then(|v| v.as_array()) {
            if !fav.is_empty() {
                if let Ok(json) = serde_json::to_string(fav) {
                    put("stremio-custom-fav-subs", json);
                }
            }
        }
        if let Some(active) = language
            .get("activeAudio")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
        {
            put("stremio-custom-active-audio", active.to_string());
        }
        if let Some(active) = language
            .get("activeSubs")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
        {
            put("stremio-custom-active-subs", active.to_string());
        }
        if let Some(order) = language
            .get("subsOrder")
            .and_then(|v| v.as_object())
            .filter(|order| !order.is_empty())
        {
            if let Ok(json) = serde_json::to_string(order) {
                put("stremio-custom-subs-order", json);
            }
        }
    }

    if let Some(onboarding) = prefs.get("onboarding") {
        if onboarding
            .get("tmdbNoticeShown")
            .and_then(|v| v.as_bool())
            .unwrap_or(false)
        {
            put("stremio-custom-tmdb-notice-shown-v211d", "true".to_string());
        }
        if onboarding
            .get("defaultsApplied")
            .and_then(|v| v.as_bool())
            .unwrap_or(false)
        {
            put("stremio-custom-defaults-applied-v211a", "true".to_string());
        }
        if onboarding
            .get("playerInfoApplied")
            .and_then(|v| v.as_bool())
            .unwrap_or(false)
        {
            put("stremio-custom-player-info-applied", "true".to_string());
        }
    }

    pairs
}

/// Injected before bundled main.js so login and all settings survive restarts and updates.
/// DocumentCreated scripts also run in child frames (e.g. the YouTube trailer iframe), so the
/// script returns there: the auth key must never land in a third-party origin's storage.
pub fn build_early_storage_restore_script() -> String {
    let prefs = read_user_preferences();
    let auth_profile = prefs
        .get("authProfile")
        .and_then(|value| value.as_str())
        .unwrap_or("");

    let auth_json = serde_json::to_string(auth_profile).unwrap_or_else(|_| "\"\"".to_string());
    let restore_json = serde_json::to_string(&collect_early_storage_pairs(&prefs))
        .unwrap_or_else(|_| "{}".to_string());

    format!(
        r#"(function(){{try{{
if(window.self!==window.top||window.__stremioEarlyStorageRestore)return;
window.__stremioEarlyStorageRestore=true;
function hasAuthProfile(){{try{{var raw=localStorage.getItem('profile');if(!raw)return false;var p=JSON.parse(raw);return Boolean(p&&p.auth&&p.auth.key);}}catch(_){{return false;}}}}
var authProfile={auth_json};
if(authProfile&&!hasAuthProfile()){{try{{localStorage.setItem('profile',authProfile);}}catch(_){{}}}}
var restore={restore_json};
/* Do NOT force-restore enabledPlugins: DocumentCreated snapshot is frozen at
   WebView create time and would undo a just-saved plugin toggle on Ctrl+R. */
var forceRestoreKeys={{"stremio-custom-ui-scale-percent":true}};
Object.keys(restore).forEach(function(key){{try{{
  var disk=restore[key];
  var cur=localStorage.getItem(key);
  if(forceRestoreKeys[key]||cur===null){{localStorage.setItem(key,disk);}}
}}catch(_){{}}}});
}}catch(e){{console.warn('[StremioCustom] early storage restore failed',e);}}}})();"#
    )
}

/// Sync disk → localStorage on content load (fresh read; DocumentCreated is stale).
/// Only overwrites when disk has a list — never clobber a newer in-page toggle with [].
pub fn build_enabled_plugins_refresh_script() -> String {
    let prefs = read_user_preferences();
    let enabled = prefs
        .get("enabledPlugins")
        .cloned()
        .unwrap_or_else(|| serde_json::json!([]));
    let enabled_json = serde_json::to_string(&enabled).unwrap_or_else(|_| "[]".to_string());

    format!(
        r#"(function(){{try{{
var disk={enabled_json};
if(!Array.isArray(disk))return;
var cur=null;
try{{cur=JSON.parse(localStorage.getItem('enabledPlugins')||'null');}}catch(_){{}}
/* Prefer disk when it has entries, or when localStorage has no valid array yet. */
if(disk.length>0||!Array.isArray(cur)){{
  localStorage.setItem('enabledPlugins',JSON.stringify(disk));
}}
}}catch(e){{console.warn('[StremioCustom] enabledPlugins refresh failed',e);}}}})();"#
    )
}

fn write_json_object(path: &Path, value: &Value) {
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(content) = serde_json::to_string_pretty(value) {
        let _ = fs::write(path, content);
    }
}

const ALLOWED_UI_SCALE_PERCENTS: [u32; 9] = [75, 100, 125, 150, 175, 200, 250, 300, 400];

/// Snaps a UI scale percentage to the nearest supported 25% step.
pub fn normalize_ui_scale_percent(value: Option<&Value>) -> u32 {
    let raw = value
        .and_then(|v| {
            v.as_u64()
                .or_else(|| v.as_i64().map(|n| if n < 0 { 0 } else { n as u64 }))
                .or_else(|| v.as_str().and_then(|s| s.parse::<u64>().ok()))
        })
        .unwrap_or(100) as u32;
    ALLOWED_UI_SCALE_PERCENTS
        .iter()
        .copied()
        .min_by_key(|allowed| allowed.abs_diff(raw))
        .unwrap_or(100)
}

fn read_ui_scale_percent_from_value(prefs: &Value) -> u32 {
    normalize_ui_scale_percent(prefs.get("uiScale"))
}

/// Returns the persisted UI scale percentage (75–200 in 25% steps, default 100).
pub fn read_ui_scale_percent() -> u32 {
    read_ui_scale_percent_from_value(&read_user_preferences())
}

/// Persists the UI scale percentage and returns the normalized value.
pub fn save_ui_scale_percent(percent: u32) -> u32 {
    let normalized = normalize_ui_scale_percent(Some(&json!(percent)));
    update_user_preferences(|prefs| {
        prefs.insert("uiScale".to_string(), json!(normalized));
    });
    normalized
}

fn normalize_ui_scale_by_monitor(value: Option<&Value>) -> BTreeMap<String, u32> {
    let mut out = BTreeMap::new();
    let Some(obj) = value.and_then(|v| v.as_object()) else {
        return out;
    };
    for (key, raw) in obj {
        let trimmed = key.trim();
        if trimmed.is_empty() {
            continue;
        }
        out.insert(trimmed.to_string(), normalize_ui_scale_percent(Some(raw)));
    }
    out
}

fn ui_scale_by_monitor_json(map: &BTreeMap<String, u32>) -> Value {
    let mut obj = Map::new();
    for (key, percent) in map {
        obj.insert(key.clone(), json!(*percent));
    }
    Value::Object(obj)
}

static UI_SCALE_USER_BIND: Mutex<Option<u32>> = Mutex::new(None);

/// Next `apply_ui_scale` should write this slider value onto the window's monitor.
pub fn mark_ui_scale_user_bind(percent: u32) {
    if let Ok(mut pending) = UI_SCALE_USER_BIND.lock() {
        *pending = Some(normalize_ui_scale_percent(Some(&json!(percent))));
    }
}

pub fn take_ui_scale_user_bind() -> Option<u32> {
    UI_SCALE_USER_BIND
        .lock()
        .ok()
        .and_then(|mut pending| pending.take())
}

/// Resolve UI scale for the monitor hosting the window.
///
/// - Slider bind: store current `uiScale` for `monitor_key` only.
/// - Known monitor: restore map entry.
/// - Empty map (first launch after upgrade): bind current global `uiScale` to this monitor.
/// - Unknown monitor: seed from Windows DPI %, never copy another monitor's value.
pub fn resolve_ui_scale_for_monitor(
    monitor_key: &str,
    windows_percent: u32,
    pending_user: Option<u32>,
) -> u32 {
    let key = monitor_key.trim();
    if key.is_empty() {
        return read_ui_scale_percent();
    }

    // Kept when the preferences cannot be read right now.
    let mut percent = pending_user.unwrap_or(100);
    update_user_preferences(|prefs| {
        let mut map = normalize_ui_scale_by_monitor(prefs.get("uiScaleByMonitor"));
        percent = if let Some(user) = pending_user {
            user
        } else if let Some(&stored) = map.get(key) {
            stored
        } else if map.is_empty() {
            normalize_ui_scale_percent(prefs.get("uiScale"))
        } else {
            normalize_ui_scale_percent(Some(&json!(windows_percent)))
        };
        map.insert(key.to_string(), percent);
        prefs.insert("uiScale".to_string(), json!(percent));
        prefs.insert(
            "uiScaleByMonitor".to_string(),
            ui_scale_by_monitor_json(&map),
        );
    });
    percent
}

/// Normalizes the list of monitor device keys that already received one-shot UI scale adapt.
fn normalize_ui_scale_adapted_monitors(value: Option<&Value>) -> Vec<String> {
    let Some(arr) = value.and_then(|v| v.as_array()) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for entry in arr {
        let Some(raw) = entry.as_str() else {
            continue;
        };
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        if !out.iter().any(|existing| existing == trimmed) {
            out.push(trimmed.to_string());
        }
    }
    out
}

/// Moves loose plugins-root `*.plugin.json` / orphan schemas into category folders
/// beside their `.plugin.js`, and deletes known junk (empty configs, brightness, tmdbApiKey).
///
/// Safe to call on every launch; no-ops when the plugins root is already tidy.
pub fn migrate_root_plugin_litter() {
    let root = plugins_dir();
    let Ok(entries) = fs::read_dir(&root) else {
        return;
    };

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(file_name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };

        if file_name == "tmdbApiKey.plugin.json" || file_name == "brightness.plugin.json" {
            let _ = fs::remove_file(&path);
            continue;
        }

        if file_name.ends_with(PLUGIN_SCHEMA_EXT) {
            let base = file_name.trim_end_matches(PLUGIN_SCHEMA_EXT);
            if let Some(js_path) = find_plugin_js_path(base) {
                let dest = js_path.with_file_name(file_name);
                if dest != path && dest.exists() {
                    let _ = fs::remove_file(&path);
                } else if dest != path {
                    let _ = fs::rename(&path, &dest);
                }
            } else {
                let _ = fs::remove_file(&path);
            }
            continue;
        }

        if !file_name.ends_with(PLUGIN_CONFIG_EXT) {
            continue;
        }

        let base = file_name.trim_end_matches(PLUGIN_CONFIG_EXT);
        let content = fs::read_to_string(&path).unwrap_or_default();
        let trimmed = content.trim().trim_start_matches('\u{feff}');
        let is_empty_obj = trimmed.is_empty()
            || trimmed == "{}"
            || serde_json::from_str::<Value>(trimmed)
                .ok()
                .and_then(|v| v.as_object().map(|o| o.is_empty()))
                .unwrap_or(false);

        let Some(js_path) = find_plugin_js_path(base) else {
            if is_empty_obj {
                let _ = fs::remove_file(&path);
            }
            continue;
        };

        let dest = js_path.with_file_name(file_name);
        if dest == path {
            continue;
        }

        if is_empty_obj {
            let _ = fs::remove_file(&path);
            continue;
        }

        if dest.exists() {
            let dest_empty = fs::read_to_string(&dest)
                .ok()
                .map(|c| {
                    let t = c.trim().trim_start_matches('\u{feff}');
                    t.is_empty()
                        || t == "{}"
                        || serde_json::from_str::<Value>(t)
                            .ok()
                            .and_then(|v| v.as_object().map(|o| o.is_empty()))
                            .unwrap_or(false)
                })
                .unwrap_or(true);
            if dest_empty {
                let _ = fs::copy(&path, &dest);
            }
            let _ = fs::remove_file(&path);
        } else if let Some(parent) = dest.parent() {
            let _ = fs::create_dir_all(parent);
            if fs::rename(&path, &dest).is_err() {
                let _ = fs::copy(&path, &dest);
                let _ = fs::remove_file(&path);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn autoskip_keeps_preview_and_does_not_invent_it() {
        let saved = normalize_autoskip_preferences(Some(&json!({
            "intro": true,
            "preview": true
        })));
        assert_eq!(
            saved.get("preview").and_then(|value| value.as_bool()),
            Some(true)
        );
        assert_eq!(
            saved.get("intro").and_then(|value| value.as_bool()),
            Some(true)
        );

        let old = normalize_autoskip_preferences(Some(&json!({ "intro": true })));
        assert!(old.get("preview").is_none());
    }

    #[test]
    fn missing_settings_file_reads_bak() {
        let dir = std::env::temp_dir().join(format!("mystremio-prefs-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("mystremio-settings.json");
        fs::write(path.with_extension("json.bak"), "{\"ok\":true}").unwrap();

        let text = read_text_or_bak(&path).unwrap().unwrap();
        assert_eq!(text, "{\"ok\":true}");
        assert_eq!(fs::read_to_string(&path).unwrap(), "{\"ok\":true}");

        fs::write(&path, "live").unwrap();
        fs::write(path.with_extension("json.bak"), "stale").unwrap();
        assert_eq!(read_text_or_bak(&path).unwrap().unwrap(), "live");

        let _ = fs::remove_dir_all(&dir);
    }

    /// One test for both cases: they share the process-wide APPDATA folder.
    #[cfg(windows)]
    #[test]
    fn settings_survive_parallel_saves_and_a_locked_file() {
        use std::os::windows::fs::OpenOptionsExt;
        let dir = std::env::temp_dir().join(format!("mystremio-settings-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        std::env::set_var("APPDATA", &dir);

        // Android saves the settings of a plugin at the same time.
        save_plugin_setting("sleep-timer", "older", json!("kept"));
        for round in 0..50 {
            let saves: Vec<_> = ["action", "trigger", "hours", "minutes", "running"]
                .iter()
                .map(|key| {
                    std::thread::spawn(move || {
                        save_plugin_setting("sleep-timer", key, json!(round))
                    })
                })
                .collect();
            for save in saves {
                save.join().unwrap();
            }
            let config = get_plugin_config("sleep-timer");
            assert_eq!(config["older"], "kept");
            for key in ["action", "trigger", "hours", "minutes", "running"] {
                assert_eq!(config[key], json!(round), "{key}");
            }
        }

        // The plugin name must not lead out of the plugins folder.
        for name in ["", "../../outside", r"..\..\outside", r"C:\outside"] {
            assert_eq!(save_plugin_setting(name, "key", json!("x")), json!({}));
            assert_eq!(get_plugin_config(name), json!({}));
            assert!(!register_plugin_schema(
                &Default::default(),
                name,
                json!([])
            ));
        }
        assert!(!dir.join("outside.plugin.json").exists());
        assert!(read_plugin_source("player/sleep-timer.plugin.json").is_none());

        // Another program holds the settings file while the app starts.
        save_user_preferences(&json!({ "apiKeys": { "tmdb": "key" }, "authProfile": "login" }));
        *preferences_cache() = None;
        let held = fs::OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(preferences_path())
            .unwrap();
        read_user_preferences();
        resolve_ui_scale_for_monitor("MONITOR", 100, None);
        drop(held);
        resolve_ui_scale_for_monitor("MONITOR", 100, Some(125));
        let prefs = read_user_preferences();
        assert_eq!(prefs["apiKeys"]["tmdb"], "key");
        assert_eq!(prefs["authProfile"], "login");
        assert_eq!(prefs["uiScale"], 125);

        // Held only for a moment: the read waits for it.
        *preferences_cache() = None;
        let held = fs::OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(preferences_path())
            .unwrap();
        let release = std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(60));
            drop(held);
        });
        assert_eq!(read_user_preferences()["apiKeys"]["tmdb"], "key");
        release.join().unwrap();

        let _ = fs::remove_dir_all(&dir);
    }
}
