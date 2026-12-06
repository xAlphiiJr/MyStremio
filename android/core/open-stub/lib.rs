//! Android stand-in for the `open` crate. The Kotlin shell handles
//! open-external-url / open-folder itself before they reach Rust.
pub fn that<T: AsRef<std::ffi::OsStr>>(_path: T) -> std::io::Result<()> {
    Err(std::io::Error::new(std::io::ErrorKind::Unsupported, "handled by the Android shell"))
}
