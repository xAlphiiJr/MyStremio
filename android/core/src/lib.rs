#![allow(dead_code)]
//! JNI entry points for com.xalphiijr.mystremio.Core.
//! The real work is the Windows shell's custom_api, compiled from the submodule.

pub mod stremio_app;

use jni::objects::{JClass, JString};
use jni::sys::jstring;
use jni::JNIEnv;
use std::panic::{catch_unwind, AssertUnwindSafe};
use stremio_app::custom_api;

fn read(env: &mut JNIEnv, value: &JString) -> String {
    env.get_string(value).map(Into::into).unwrap_or_default()
}

fn to_java(env: &mut JNIEnv, value: Option<String>) -> jstring {
    match value.and_then(|v| env.new_string(v).ok()) {
        Some(s) => s.into_raw(),
        None => std::ptr::null_mut(),
    }
}

#[no_mangle]
pub extern "system" fn Java_com_xalphiijr_mystremio_Core_init(
    mut env: JNIEnv,
    _class: JClass,
    app_data: JString,
    bundled_root: JString,
) {
    // Upstream resolves %APPDATA%\MyStremio and the install folder from these.
    std::env::set_var("APPDATA", read(&mut env, &app_data));
    std::env::set_var("MYSTREMIO_BUNDLED_ROOT", read(&mut env, &bundled_root));
    let _ = catch_unwind(custom_api::init);
}

/// One custom-api request (JSON with stremioCustom:true) in, its JSON reply out (or null).
/// Blocking: the caller runs it off the UI thread.
#[no_mangle]
pub extern "system" fn Java_com_xalphiijr_mystremio_Core_handle(
    mut env: JNIEnv,
    _class: JClass,
    request: JString,
) -> jstring {
    let raw = read(&mut env, &request);
    let reply = catch_unwind(AssertUnwindSafe(|| {
        serde_json::from_str::<serde_json::Value>(&raw)
            .ok()
            .and_then(|value| custom_api::handle_request(&value))
    }))
    .unwrap_or(None);
    to_java(&mut env, reply)
}

/// Startup scripts the Windows shell injects: "early" (storage restore) or "plugins".
#[no_mangle]
pub extern "system" fn Java_com_xalphiijr_mystremio_Core_script(
    mut env: JNIEnv,
    _class: JClass,
    kind: JString,
) -> jstring {
    let kind = read(&mut env, &kind);
    let script = catch_unwind(|| match kind.as_str() {
        "early" => custom_api::build_early_storage_restore_script(),
        "plugins" => custom_api::build_enabled_plugins_refresh_script(),
        _ => String::new(),
    })
    .unwrap_or_default();
    to_java(&mut env, Some(script))
}

#[cfg(test)]
mod tests {
    use super::custom_api;
    use serde_json::{json, Value};

    #[test]
    fn upstream_api_reads_android_paths_and_bundled_plugins() {
        let root = std::env::temp_dir().join("mystremio-core-test");
        let bundled = root.join("bundled");
        std::fs::create_dir_all(bundled.join("plugins/player")).unwrap();
        std::fs::write(bundled.join("plugins/player/x.plugin.js"), "//x").unwrap();
        std::env::set_var("APPDATA", root.join("data"));
        std::env::set_var("MYSTREMIO_BUNDLED_ROOT", &bundled);

        let reply = custom_api::handle_request(&json!({"stremioCustom": true, "id": 7, "method": "get-paths"})).unwrap();
        let reply: Value = serde_json::from_str(&reply).unwrap();
        assert_eq!(reply["id"], 7);
        assert!(reply["result"]["shadersPath"].as_str().unwrap().starts_with(bundled.to_str().unwrap()));
        assert!(reply["result"]["pluginsPath"].as_str().unwrap().contains("data"));
    }
}
