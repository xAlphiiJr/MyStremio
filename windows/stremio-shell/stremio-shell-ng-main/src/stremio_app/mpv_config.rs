use std::{fs, io};

use crate::stremio_app::custom_api::paths::app_data_dir;

const STORED_PATH_FILE: &str = "mpv-config.txt";

/// Path of the user-chosen mpv config file, if one is set.
pub fn path() -> Option<String> {
    fs::read_to_string(app_data_dir().join(STORED_PATH_FILE))
        .ok()
        .filter(|path| !path.is_empty())
}

/// Stores the mpv config path; an empty path means mpv defaults.
pub fn set(path: &str) -> io::Result<()> {
    let dir = app_data_dir();
    fs::create_dir_all(&dir)?;
    fs::write(dir.join(STORED_PATH_FILE), path)
}
