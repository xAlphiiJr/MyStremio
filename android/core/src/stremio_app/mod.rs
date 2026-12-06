//! Upstream modules, compiled from the Windows app in ../windows as they are (custom_api carries its own Android cfgs).

#[path = "../../../../windows/stremio-shell/stremio-shell-ng-main/src/stremio_app/constants.rs"]
pub mod constants;

#[path = "../../../../windows/stremio-shell/stremio-shell-ng-main/src/stremio_app/custom_api/mod.rs"]
pub mod custom_api;

/// Discord has no Rich Presence IPC on Android.
pub mod discord_presence {
    pub fn update_presence(_payload: &serde_json::Value) -> Result<(), String> {
        Ok(())
    }
    pub fn clear_presence() -> Result<(), String> {
        Ok(())
    }
}
