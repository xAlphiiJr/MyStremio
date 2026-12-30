mod aniskip_proxy;
mod api_keys;
// Android keeps its downloads in Downloads.kt.
#[cfg(not(target_os = "android"))]
pub mod downloads;
mod imdb_suggest;
mod introdb_proxy;
pub(crate) mod paths;
mod ratings_proxy;
// Android has no second libmpv for hover stills.
#[cfg(not(target_os = "android"))]
mod seek_preview;
mod storage;
mod theintrodb_proxy;

use crate::stremio_app::discord_presence;
use paths::{
    bundled_plugins_dir, bundled_root, bundled_themes_dir, ensure_asset_dirs,
    ensure_webview_user_data_dir, is_allowed_open_folder, plugins_dir, themes_dir,
};
use serde_json::{json, Value};
use std::sync::{Mutex, OnceLock};
use storage::{
    clear_registered_schema, get_plugin_config, get_plugin_setting, get_registered_schema,
    list_plugin_files, list_theme_files, load_registered_schemas, mark_ui_scale_user_bind,
    read_asset_metadata, read_autoskip_settings, read_player_volume, read_plugin_source,
    read_theme_css, read_ui_scale_percent, read_user_preferences_public, register_plugin_schema,
    save_autoskip_settings, save_player_volume, save_plugin_setting, save_ui_scale_percent,
    save_user_preferences,
};

static REGISTERED_SCHEMAS: OnceLock<Mutex<storage::RegisteredSchemas>> = OnceLock::new();
static PIP_RESPONSE_TX: OnceLock<Mutex<Option<flume::Sender<bool>>>> = OnceLock::new();
static UI_SCALE_APPLY_TX: OnceLock<Mutex<Option<flume::Sender<()>>>> = OnceLock::new();
static POWER_RESUME_TX: OnceLock<Mutex<Option<flume::Sender<()>>>> = OnceLock::new();
const RATINGS_WORKERS: usize = 8;

struct RatingsJob {
    message: Value,
    tx: flume::Sender<String>,
}

struct RatingsQueues {
    interactive: flume::Sender<RatingsJob>,
    background: flume::Sender<RatingsJob>,
}

fn dispatch_ratings_job(job: RatingsJob) {
    if let Some(response) = handle_request(&job.message) {
        job.tx.send(response).ok();
    }
}

fn ratings_queues() -> &'static RatingsQueues {
    static QUEUES: OnceLock<RatingsQueues> = OnceLock::new();
    QUEUES.get_or_init(|| {
        let (interactive_tx, interactive_rx) = flume::unbounded::<RatingsJob>();
        let (background_tx, background_rx) = flume::unbounded::<RatingsJob>();
        for _ in 0..RATINGS_WORKERS {
            let interactive_rx = interactive_rx.clone();
            let background_rx = background_rx.clone();
            // Interactive jobs first. When both queues are empty, block on both instead of
            // polling: the old 40 ms recv_timeout woke 8 idle threads 200 times a second.
            std::thread::spawn(move || loop {
                let job = match interactive_rx.try_recv() {
                    Ok(job) => job,
                    Err(_) => match background_rx.try_recv() {
                        Ok(job) => job,
                        Err(_) => match flume::Selector::new()
                            .recv(&interactive_rx, |job| job)
                            .recv(&background_rx, |job| job)
                            .wait()
                        {
                            Ok(job) => job,
                            Err(_) => return,
                        },
                    },
                };
                dispatch_ratings_job(job);
            });
        }
        RatingsQueues {
            interactive: interactive_tx,
            background: background_tx,
        }
    })
}

fn ratings_is_background(message: &Value) -> bool {
    message
        .get("params")
        .and_then(|params| params.get("background"))
        .and_then(|value| value.as_bool())
        .unwrap_or(false)
}

fn is_disk_method(method: &str) -> bool {
    matches!(
        method,
        "list-plugins"
            | "read-plugin"
            | "register-plugin-settings"
            | "get-metadata"
            | "get-registered-settings"
            | "get-plugin-config"
            | "downloads-list"
            | "downloads-start"
            | "downloads-retry"
            | "downloads-remove"
            | "downloads-poster"
    )
}

fn is_discord_method(method: &str) -> bool {
    matches!(method, "update-discord-presence" | "clear-discord-presence")
}

fn is_ratings_method(method: &str) -> bool {
    matches!(
        method,
        "get-title-ratings"
            | "map-tv-episode-layout"
            | "introdb-get-segments"
            | "introdb-submit"
            | "theintrodb-submit"
            | "aniskip-get-skip-times"
            | "aniskip-resolve-mal-kitsu"
            | "aniskip-resolve-mal-jikan"
            | "aniskip-resolve-mal-kitsu-title"
            | "imdb-suggest"
    )
}

/// Work that must not block the WebView IPC loop.
/// Disk reads run on their own thread so a ratings fetch cannot delay settings.
pub fn is_slow_http_method(method: &str) -> bool {
    is_disk_method(method) || is_discord_method(method) || is_ratings_method(method)
}

/// Whether mpv may open an address a stream names: the network or a file on a drive of this PC. Not the rest
/// mpv knows (`edl://`, `av://`...) and no network share, because Windows sends the login's hash to its server.
#[cfg(not(target_os = "android"))]
pub fn playable_address(address: &str) -> bool {
    let on_drive = |path: &str| {
        matches!(path.as_bytes(), [drive, b':', b'/' | b'\\', ..] if drive.is_ascii_alphabetic())
    };
    match address.split_once("://") {
        Some((scheme, rest)) => match scheme.to_ascii_lowercase().as_str() {
            "file" => on_drive(rest.strip_prefix('/').unwrap_or(rest)),
            "http" | "https" | "rtmp" | "rtmps" | "rtmpt" | "rtmpe" | "rtmpte" | "rtsp" | "rtsps" | "rtp"
            | "srtp" | "udp" | "tcp" | "srt" | "mms" | "mmsh" | "mmst" | "ftp" | "ftps" => true,
            _ => on_drive(address),
        },
        None => on_drive(address),
    }
}

#[cfg(not(target_os = "android"))]
pub fn enqueue_seek_preview(message: Value, tx: flume::Sender<String>) {
    seek_preview::enqueue(message, tx);
}

/// One worker thread: jobs run in the order they were sent.
fn ordered_queue() -> flume::Sender<RatingsJob> {
    let (tx, rx) = flume::unbounded::<RatingsJob>();
    std::thread::spawn(move || {
        while let Ok(job) = rx.recv() {
            dispatch_ratings_job(job);
        }
    });
    tx
}

fn disk_queue() -> &'static flume::Sender<RatingsJob> {
    static TX: OnceLock<flume::Sender<RatingsJob>> = OnceLock::new();
    TX.get_or_init(ordered_queue)
}

/// On its own so a slow Discord cannot delay settings, and a clear cannot overtake an update.
fn discord_queue() -> &'static flume::Sender<RatingsJob> {
    static TX: OnceLock<flume::Sender<RatingsJob>> = OnceLock::new();
    TX.get_or_init(ordered_queue)
}

pub fn enqueue_slow_request(message: Value, tx: flume::Sender<String>) {
    let method = message
        .get("method")
        .and_then(|value| value.as_str())
        .unwrap_or("");
    if is_disk_method(method) {
        let _ = disk_queue().send(RatingsJob { message, tx });
        return;
    }
    if is_discord_method(method) {
        let _ = discord_queue().send(RatingsJob { message, tx });
        return;
    }
    let background = ratings_is_background(&message);
    let job = RatingsJob { message, tx };
    let queues = ratings_queues();
    if background {
        let _ = queues.background.send(job);
    } else {
        let _ = queues.interactive.send(job);
    }
}

fn json_u64(value: &Value) -> Option<u64> {
    value
        .as_u64()
        .or_else(|| {
            value
                .as_i64()
                .and_then(|n| if n >= 0 { Some(n as u64) } else { None })
        })
        .or_else(|| {
            value.as_f64().and_then(|n| {
                if n >= 0.0 && n.fract() == 0.0 {
                    Some(n as u64)
                } else {
                    None
                }
            })
        })
        .or_else(|| value.as_str()?.parse().ok())
}

pub fn register_pip_response_sender(sender: flume::Sender<bool>) {
    let _ = PIP_RESPONSE_TX.set(Mutex::new(Some(sender)));
}

pub fn register_ui_scale_apply_sender(sender: flume::Sender<()>) {
    let _ = UI_SCALE_APPLY_TX.set(Mutex::new(Some(sender)));
}

pub fn register_power_resume_sender(sender: flume::Sender<()>) {
    let _ = POWER_RESUME_TX.set(Mutex::new(Some(sender)));
}

/// Saves a user-chosen UI scale, binds it to the current monitor and applies it.
pub fn set_ui_scale(percent: u32) -> u32 {
    let normalized = save_ui_scale_percent(percent);
    mark_ui_scale_user_bind(normalized);
    request_ui_scale_apply();
    normalized
}

pub fn request_ui_scale_apply() {
    if let Some(lock) = UI_SCALE_APPLY_TX.get() {
        if let Ok(guard) = lock.lock() {
            if let Some(sender) = guard.as_ref() {
                sender.send(()).ok();
            }
        }
    }
}

pub fn request_power_resume() {
    if let Some(lock) = POWER_RESUME_TX.get() {
        if let Ok(guard) = lock.lock() {
            if let Some(sender) = guard.as_ref() {
                sender.send(()).ok();
            }
        }
    }
}

pub fn read_ui_scale() -> u32 {
    read_ui_scale_percent()
}

pub use storage::{resolve_ui_scale_for_monitor, take_ui_scale_user_bind};

pub fn complete_pip_toggle(active: bool) {
    if let Some(lock) = PIP_RESPONSE_TX.get() {
        if let Ok(guard) = lock.lock() {
            if let Some(sender) = guard.as_ref() {
                sender.send(active).ok();
            }
        }
    }
}

fn schemas() -> &'static Mutex<storage::RegisteredSchemas> {
    REGISTERED_SCHEMAS.get_or_init(|| Mutex::new(storage::load_registered_schemas()))
}

/**
 * Lightweight startup init. WebView user-data is prepared in WebView `build_partial`
 * before EnvironmentBuilder; this only syncs plugins/themes off the UI thread.
 */
pub fn init() {
    ensure_webview_user_data_dir();
    std::thread::spawn(|| {
        ensure_asset_dirs();
        storage::migrate_root_plugin_litter();
        reload_registered_schemas();
        #[cfg(not(target_os = "android"))]
        downloads::init();
    });
}

/// Settings UI reads the in-memory schema map. Plugin sync can copy a schema
/// after that map was first loaded, so replace it from disk when sync finishes.
fn reload_registered_schemas() {
    let Some(lock) = REGISTERED_SCHEMAS.get() else {
        return;
    };
    if let Ok(mut guard) = lock.lock() {
        *guard = load_registered_schemas();
    }
}

pub fn webview_user_data_dir() -> std::path::PathBuf {
    paths::webview_user_data_dir()
}

pub fn prepare_webview_user_data_before_environment() {
    paths::prepare_webview_user_data_before_environment();
}

pub fn build_early_storage_restore_script() -> String {
    storage::build_early_storage_restore_script()
}

pub fn build_enabled_plugins_refresh_script() -> String {
    storage::build_enabled_plugins_refresh_script()
}

pub fn handle_request(message: &Value) -> Option<String> {
    let method = message.get("method")?.as_str()?;
    let id = message.get("id").cloned().unwrap_or(Value::Null);
    let params = message.get("params").cloned().unwrap_or(Value::Null);

    let result = match method {
        "get-paths" => json!({
            "pluginsPath": plugins_dir().to_string_lossy(),
            "themesPath": themes_dir().to_string_lossy(),
            "bundledPluginsPath": bundled_plugins_dir().to_string_lossy(),
            "bundledThemesPath": bundled_themes_dir().to_string_lossy(),
            "shadersPath": bundled_root().join("shaders").to_string_lossy(),
        }),
        "open-folder" => {
            let folder = params.get("path").and_then(|v| v.as_str()).unwrap_or("");
            if is_allowed_open_folder(folder) {
                open::that(folder).ok();
            } else if !folder.is_empty() {
                eprintln!("[MyStremio] refused open-folder outside allowlisted dirs: {folder}");
            }
            json!(true)
        }
        "list-plugins" => json!(list_plugin_files()),
        "list-themes" => json!(list_theme_files()),
        "read-theme" => {
            let file_name = params
                .get("fileName")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            json!(read_theme_css(file_name))
        }
        "read-plugin" => {
            let file_ref = params.get("fileRef").and_then(|v| v.as_str()).unwrap_or("");
            json!(read_plugin_source(file_ref))
        }
        "get-metadata" => {
            let relative_path = params.get("path").and_then(|v| v.as_str()).unwrap_or("");
            json!(read_asset_metadata(relative_path))
        }
        "get-user-preferences" => json!(read_user_preferences_public()),
        "save-user-preferences" => {
            save_user_preferences(&params);
            json!(true)
        }
        "get-autoskip-settings" => json!(read_autoskip_settings()),
        "save-autoskip-settings" => {
            save_autoskip_settings(&params);
            json!(true)
        }
        "get-player-volume" => json!(read_player_volume()),
        "save-player-volume" => {
            save_player_volume(&params);
            json!(true)
        }
        "get-plugin-setting" => {
            let plugin = params
                .get("pluginBaseName")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let key = params.get("key").and_then(|v| v.as_str()).unwrap_or("");
            if let Some(shared) = api_keys::resolve_plugin_setting(plugin, key, schemas()) {
                json!(shared)
            } else {
                json!(get_plugin_setting(plugin, key))
            }
        }
        "get-plugin-config" => {
            let plugin = params
                .get("pluginBaseName")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let mut config = get_plugin_config(plugin);
            // Overlay shared API keys so plugins that read full config still see vault values.
            let registered = get_registered_schema(schemas(), plugin);
            let schema = match registered {
                Value::Array(ref fields) if !fields.is_empty() => registered,
                _ => load_registered_schemas()
                    .get(plugin)
                    .cloned()
                    .unwrap_or_else(|| Value::Array(Vec::new())),
            };
            let fields = if let Value::Array(fields) = schema {
                fields
            } else {
                Vec::new()
            };
            if let Some(obj) = config.as_object_mut() {
                for field in fields {
                    let Some(key) = field.get("key").and_then(|v| v.as_str()) else {
                        continue;
                    };
                    if !api_keys::is_api_key_field(key) {
                        continue;
                    }
                    let service = api_keys::service_id_for_field_key(key);
                    let value = api_keys::get_api_key(&service);
                    obj.insert(
                        key.to_string(),
                        if value.is_empty() {
                            Value::Null
                        } else {
                            json!(value)
                        },
                    );
                }
            }
            json!(config)
        }
        "save-plugin-setting" => {
            let plugin = params
                .get("pluginBaseName")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let key = params.get("key").and_then(|v| v.as_str()).unwrap_or("");
            let value = params.get("value").cloned().unwrap_or(Value::Null);
            let config = if let Some(saved) = api_keys::save_shared_plugin_setting(key, &value) {
                ratings_proxy::clear_ratings_cache();
                // Keep plugin JSON free of secrets; return overlayed config for listeners.
                let mut config = get_plugin_config(plugin);
                if let Some(obj) = config.as_object_mut() {
                    obj.insert(key.to_string(), json!(saved));
                }
                config
            } else {
                save_plugin_setting(plugin, key, value)
            };
            return Some(
                json!({
                    "stremioCustom": true,
                    "id": id,
                    "result": true,
                    "event": "on-settings-saved",
                    "pluginBaseName": plugin,
                    "payload": config,
                })
                .to_string(),
            );
        }
        "list-api-key-services" => api_keys::list_api_key_services(schemas()),
        "get-api-key" => {
            let service_id = params
                .get("serviceId")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            json!(api_keys::get_api_key(service_id))
        }
        "set-api-key" => {
            let service_id = params
                .get("serviceId")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let value = params.get("value").and_then(|v| v.as_str()).unwrap_or("");
            let saved = api_keys::set_api_key(service_id, value);
            ratings_proxy::clear_ratings_cache();
            // Collect plugin bases that use this service so the UI can refresh listeners.
            let mut plugin_bases = Vec::new();
            if let Ok(guard) = schemas().lock() {
                for (plugin_base, schema) in guard.iter() {
                    let Value::Array(fields) = schema else {
                        continue;
                    };
                    let uses = fields.iter().any(|field| {
                        field
                            .get("key")
                            .and_then(|v| v.as_str())
                            .map(|key| {
                                api_keys::is_api_key_field(key)
                                    && api_keys::service_id_for_field_key(key) == service_id
                            })
                            .unwrap_or(false)
                    });
                    if uses {
                        plugin_bases.push(plugin_base.clone());
                    }
                }
            }
            return Some(
                json!({
                    "stremioCustom": true,
                    "id": id,
                    "result": saved,
                    "event": "on-api-key-saved",
                    "serviceId": service_id,
                    "pluginBaseNames": plugin_bases,
                    "payload": saved,
                })
                .to_string(),
            );
        }
        "get-plugin-api-key-status" => {
            let plugin = params
                .get("pluginBaseName")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            api_keys::plugin_api_key_status(plugin, schemas())
        }
        "register-plugin-settings" => {
            let plugin = params
                .get("pluginBaseName")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let schema = params.get("schema").cloned().unwrap_or(Value::Null);
            let ok = register_plugin_schema(schemas(), plugin, schema);
            json!(ok)
        }
        "get-registered-settings" => {
            let plugin = params
                .get("pluginBaseName")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            json!(get_registered_schema(schemas(), plugin))
        }
        "read-language-names" => json!(storage::read_language_names()),
        "clear-registered-settings" => {
            let plugin = params
                .get("pluginBaseName")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            json!(clear_registered_schema(schemas(), plugin))
        }
        "open-external-url" => {
            let url = params.get("url").and_then(|v| v.as_str()).unwrap_or("");
            let opened = if url.starts_with("https://") || url.starts_with("http://") {
                open::that(url).is_ok()
            } else {
                false
            };
            json!(opened)
        }
        "update-discord-presence" => match discord_presence::update_presence(&params) {
            Ok(()) => json!(true),
            Err(error) => return Some(error_response(id, &error)),
        },
        "clear-discord-presence" => match discord_presence::clear_presence() {
            Ok(()) => json!(true),
            Err(error) => return Some(error_response(id, &error)),
        },
        "imdb-suggest" => {
            let query = params.get("query").and_then(|v| v.as_str()).unwrap_or("");
            match imdb_suggest::suggest(query) {
                Ok(payload) => json!(payload),
                Err(error) => return Some(error_response(id, &error)),
            }
        }
        "introdb-get-segments" => {
            let imdb_id = params.get("imdbId").and_then(|v| v.as_str()).unwrap_or("");
            let season = params.get("season").and_then(json_u64).unwrap_or(0);
            let episode = params.get("episode").and_then(json_u64).unwrap_or(0);
            match introdb_proxy::get_segments(imdb_id, season, episode) {
                Ok(payload) => json!(payload),
                Err(error) => return Some(error_response(id, &error)),
            }
        }
        "introdb-submit" => {
            let api_key = params.get("apiKey").and_then(|v| v.as_str()).unwrap_or("");
            let body = params.get("body").cloned().unwrap_or(Value::Null);
            match introdb_proxy::submit_segment(api_key, &body) {
                Ok(payload) => json!(payload),
                Err(error) => return Some(error_response(id, &error)),
            }
        }
        "theintrodb-submit" => {
            let api_key = params.get("apiKey").and_then(|v| v.as_str()).unwrap_or("");
            let body = params.get("body").cloned().unwrap_or(Value::Null);
            match theintrodb_proxy::submit_segment(api_key, &body) {
                Ok(payload) => json!(payload),
                Err(error) => return Some(error_response(id, &error)),
            }
        }
        "aniskip-get-skip-times" => {
            let mal_id = params.get("malId").and_then(|v| v.as_u64()).unwrap_or(0);
            let episode = params.get("episode").and_then(|v| v.as_u64()).unwrap_or(0);
            let episode_length = params
                .get("episodeLength")
                .and_then(|v| v.as_f64())
                .filter(|v| *v > 0.0);
            match aniskip_proxy::get_skip_times(mal_id, episode, episode_length) {
                Ok(payload) => json!(payload),
                Err(error) => return Some(error_response(id, &error)),
            }
        }
        "aniskip-resolve-mal-kitsu" => {
            let kitsu_id = params.get("kitsuId").and_then(|v| v.as_u64()).unwrap_or(0);
            match aniskip_proxy::resolve_mal_from_kitsu(kitsu_id) {
                Ok(mal_id) => json!({ "malId": mal_id }),
                Err(error) => return Some(error_response(id, &error)),
            }
        }
        "aniskip-resolve-mal-jikan" => {
            let title = params.get("title").and_then(|v| v.as_str()).unwrap_or("");
            let year = params.get("year").and_then(json_u64).map(|n| n as u32);
            match aniskip_proxy::resolve_mal_from_jikan(title, year) {
                Ok(mal_id) => json!({ "malId": mal_id }),
                Err(error) => return Some(error_response(id, &error)),
            }
        }
        "aniskip-resolve-mal-kitsu-title" => {
            let title = params.get("title").and_then(|v| v.as_str()).unwrap_or("");
            match aniskip_proxy::resolve_mal_from_kitsu_title(title) {
                Ok(mal_id) => json!({ "malId": mal_id }),
                Err(error) => return Some(error_response(id, &error)),
            }
        }
        "get-title-ratings" => {
            let imdb_id = params.get("imdbId").and_then(|v| v.as_str()).unwrap_or("");
            let media_type = params
                .get("type")
                .and_then(|v| v.as_str())
                .unwrap_or("movie");
            let season = params
                .get("season")
                .and_then(|v| v.as_u64().or_else(|| v.as_str()?.parse().ok()))
                .map(|n| n as u32);
            let episode = params
                .get("episode")
                .and_then(|v| v.as_u64().or_else(|| v.as_str()?.parse().ok()))
                .map(|n| n as u32);
            let mode = params
                .get("mode")
                .and_then(|v| v.as_str())
                .unwrap_or("full");
            let exact_cinemeta = params.get("exactCinemeta").and_then(|v| v.as_bool());
            let episode_layout = params.get("episodeLayout").and_then(|v| v.as_str());
            let kitsu_id = params.get("kitsuId").and_then(json_u64);
            match ratings_proxy::get_title_ratings(
                imdb_id,
                media_type,
                season,
                episode,
                mode,
                exact_cinemeta,
                episode_layout,
                kitsu_id,
            ) {
                Ok(payload) => json!(payload),
                Err(error) => return Some(error_response(id, &error)),
            }
        }
        "map-tv-episode-layout" => {
            let imdb_id = params.get("imdbId").and_then(|v| v.as_str()).unwrap_or("");
            let season = params.get("season").and_then(json_u64).unwrap_or(0) as u32;
            let episode = params.get("episode").and_then(json_u64).unwrap_or(0) as u32;
            let tmdb_lengths: Option<Vec<u32>> = params.get("tmdbLengths").and_then(|value| {
                value.as_array().map(|items| {
                    items
                        .iter()
                        .filter_map(|item| json_u64(item).map(|n| n as u32))
                        .collect()
                })
            });
            match ratings_proxy::map_tv_episode_layout(
                imdb_id,
                season,
                episode,
                tmdb_lengths.as_deref(),
            ) {
                Ok(payload) => json!(payload),
                Err(error) => return Some(error_response(id, &error)),
            }
        }
        "get-ui-scale" => json!(read_ui_scale_percent()),
        "apply-ui-scale" => {
            request_ui_scale_apply();
            json!(read_ui_scale_percent())
        }
        "set-ui-scale" => {
            let percent = params
                .get("percent")
                .and_then(|v| {
                    v.as_u64()
                        .or_else(|| v.as_i64().map(|n| if n < 0 { 0 } else { n as u64 }))
                })
                .unwrap_or(100) as u32;
            json!(set_ui_scale(percent))
        }
        #[cfg(not(target_os = "android"))]
        "downloads-list" => downloads::list(),
        #[cfg(not(target_os = "android"))]
        "downloads-start" => downloads::start(&params),
        #[cfg(not(target_os = "android"))]
        "downloads-retry" | "downloads-remove" | "downloads-poster" => {
            let uid = params.get("uid").and_then(|v| v.as_str()).unwrap_or("");
            match method {
                "downloads-poster" => downloads::poster(uid),
                "downloads-retry" => {
                    downloads::retry(uid);
                    json!(true)
                }
                _ => {
                    downloads::remove(uid);
                    json!(true)
                }
            }
        }
        "recover-streaming-server" => {
            request_power_resume();
            json!(true)
        }
        _ => return None,
    };

    Some(
        json!({
            "stremioCustom": true,
            "id": id,
            "result": result,
        })
        .to_string(),
    )
}

fn error_response(id: Value, message: &str) -> String {
    json!({
        "stremioCustom": true,
        "id": id,
        "error": message,
    })
    .to_string()
}

pub fn player_volume() -> Value {
    read_player_volume()
}

#[cfg(test)]
mod tests {
    use super::is_disk_method;

    #[test]
    fn settings_reads_stay_off_the_ratings_pool() {
        assert!(is_disk_method("get-plugin-config"));
        assert!(is_disk_method("list-plugins"));
        assert!(!is_disk_method("get-title-ratings"));
    }
}
