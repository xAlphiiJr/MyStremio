//! Downloads for watching without internet, the Windows twin of Android's Downloads.kt. The page side is
//! `patches/stremio-web/overlay/src/routes/Downloads` and `src/common/mystremioDownloads.ts`.
//!
//! Files and `downloads.json` live in `%APPDATA%\MyStremio\downloads`. Every file of a download is named
//! `<uid>.<something>` (video, ".poster", subtitles), so deleting a download deletes exactly those. Links can
//! hold account tokens: never print them (`reqwest::Error` does, use `without_url`).
//!
//! Playing needs no page of its own: an entry keeps the player link of its stream, the web UI opens it like
//! any stream, and [`play`] hands mpv the file in place of the address.

use super::{
    paths::app_data_dir,
    storage::{read_text_or_bak, write_text_atomic},
};
use base64::Engine;
use reqwest::{blocking::Client, header, StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, OnceLock};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use url::Url;

const MAX_ACTIVE: usize = 3;
const MAX_SUBTITLES: usize = 8;
const MAX_EXTRA_BYTES: u64 = 20 << 20;
const RESERVED_SPACE: u64 = 500 << 20;
const SPACE_CHECK_INTERVAL: u64 = 64 << 20;
/// Answers like "503" in a row, without a byte in between, before a download counts as failed.
const MAX_SERVER_ERRORS: u32 = 5;

#[derive(Serialize, Deserialize, Clone, Default)]
struct Subtitle {
    #[serde(default)]
    url: String,
    #[serde(default)]
    lang: String,
}

/// Why a download stopped. The page has the words for it (`noteText` in mystremioDownloads.ts).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
struct Failure {
    note: String,
    code: Option<u16>,
}

fn failure(note: &str) -> Failure {
    Failure {
        note: note.to_string(),
        code: None,
    }
}

/// One download: what the page sent to [`start`], plus what the shell keeps about it.
#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase", default)]
struct Entry {
    url: String,
    headers: HashMap<String, String>,
    title: String,
    detail: String,
    season: Option<i64>,
    episode: Option<i64>,
    episode_title: String,
    year: String,
    stream: String,
    /// The size the server named, else the one the addon named.
    size: u64,
    filename: String,
    poster: String,
    route: String,
    #[serde(rename = "type")]
    kind: String,
    meta_id: String,
    subtitles: Vec<Subtitle>,
    uid: String,
    added: u64,
    file: String,
    done: bool,
    failure: Option<Failure>,
    position: f64,
    duration: f64,
}

/// A download with a worker thread. Without one an unfinished download is queued.
struct Live {
    bytes: u64,
    waiting: bool,
}

struct State {
    entries: Vec<Entry>,
    live: HashMap<String, Live>,
    /// Where the list is saved. None when the saved one could not be read: saving would replace it, and the next
    /// start would delete every video.
    index: Option<PathBuf>,
}

fn dir() -> PathBuf {
    app_data_dir().join("downloads")
}

fn uid_of(file_name: &str) -> &str {
    file_name.split('.').next().unwrap_or("")
}

fn load(dir: &Path) -> State {
    let path = dir.join("downloads.json");
    let mut entries = Vec::new();
    let mut readable = true;
    match read_text_or_bak(&path) {
        Ok(Some(text)) => match serde_json::from_str::<Vec<Entry>>(&text) {
            Ok(saved) => {
                entries = saved;
                sweep(dir, &entries);
            }
            Err(error) => {
                eprintln!("[MyStremio] downloads.json is damaged, kept as .broken: {error}");
                let _ = fs::rename(&path, path.with_extension("json.broken"));
            }
        },
        Ok(None) => {}
        Err(error) => {
            readable = false;
            eprintln!("[MyStremio] cannot read downloads.json, changes are not saved until the next start: {error}");
        }
    }
    State {
        entries,
        live: HashMap::new(),
        index: readable.then_some(path),
    }
}

/// Removes files no entry knows: the video of a download that was deleted while mpv still had it open.
fn sweep(dir: &Path, entries: &[Entry]) {
    let known: HashSet<&str> = entries.iter().map(|entry| entry.uid.as_str()).collect();
    for file in files(dir) {
        let name = file.file_name().to_string_lossy().into_owned();
        if uid_of(&name) != "downloads" && !known.contains(uid_of(&name)) {
            let _ = fs::remove_file(file.path());
        }
    }
}

fn files(dir: &Path) -> Vec<fs::DirEntry> {
    fs::read_dir(dir)
        .map(|items| items.flatten().collect())
        .unwrap_or_default()
}

fn state() -> MutexGuard<'static, State> {
    static STATE: OnceLock<Mutex<State>> = OnceLock::new();
    STATE
        .get_or_init(|| Mutex::new(load(&dir())))
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

impl State {
    fn entry(&mut self, uid: &str) -> Option<&mut Entry> {
        self.entries.iter_mut().find(|entry| entry.uid == uid)
    }

    fn save(&self) {
        let Some(index) = &self.index else {
            return;
        };
        let result = serde_json::to_string(&self.entries)
            .map_err(std::io::Error::from)
            .and_then(|text| write_text_atomic(index, &text));
        if let Err(error) = result {
            eprintln!("[MyStremio] cannot save downloads.json: {error}");
        }
    }

    /// Gives waiting downloads a worker, oldest first.
    fn pump(&mut self) {
        while self.live.len() < MAX_ACTIVE {
            let live = &self.live;
            let next = self
                .entries
                .iter()
                .find(|entry| !entry.done && entry.failure.is_none() && !live.contains_key(&entry.uid));
            let Some(uid) = next.map(|entry| entry.uid.clone()) else {
                return;
            };
            self.live.insert(
                uid.clone(),
                Live {
                    bytes: 0,
                    waiting: false,
                },
            );
            thread::spawn(move || work(&uid));
        }
    }
}

/// At app start: picks up what the last run did not finish.
pub fn init() {
    state().pump();
}

fn client() -> &'static Client {
    static CLIENT: OnceLock<Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        Client::builder()
            .user_agent(concat!("MyStremio/", env!("CARGO_PKG_VERSION")))
            .connect_timeout(Duration::from_secs(20))
            // For the answer and for each read, not for the whole file.
            .timeout(Duration::from_secs(60))
            .build()
            .unwrap_or_default()
    })
}

fn is_http(url: &str) -> bool {
    Url::parse(url).is_ok_and(|url| matches!(url.scheme(), "http" | "https"))
}

/// Free bytes for downloads. A full system drive breaks Windows and every other app, so some stay free.
fn free_space(path: &Path) -> Option<u64> {
    use std::os::windows::ffi::OsStrExt;
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    let mut free = 0u64;
    let ok = unsafe {
        winapi::um::fileapi::GetDiskFreeSpaceExW(
            wide.as_ptr(),
            &mut free as *mut u64 as *mut _,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
        )
    };
    (ok != 0).then_some(free.saturating_sub(RESERVED_SPACE))
}

/// Starts the download the page describes. `status`: started, exists, space (with needed and free) or failed.
pub fn start(request: &Value) -> Value {
    let Ok(mut entry) = serde_json::from_value::<Entry>(request.clone()) else {
        return json!({ "status": "failed" });
    };
    if !is_http(&entry.url) || fs::create_dir_all(dir()).is_err() {
        return json!({ "status": "failed" });
    }
    let mut state = state();
    if state.entries.iter().any(|known| known.url == entry.url) {
        return json!({ "status": "exists" });
    }
    // What the unfinished downloads still need is taken.
    let pending: u64 = state
        .entries
        .iter()
        .filter(|known| !known.done && known.failure.is_none())
        .map(|known| {
            let have = fs::metadata(dir().join(&known.file)).map_or(0, |file| file.len());
            known.size.saturating_sub(have)
        })
        .sum();
    let free = free_space(&dir()).map(|free| free.saturating_sub(pending));
    if let Some(free) = free.filter(|free| entry.size > *free) {
        return json!({ "status": "space", "needed": entry.size, "free": free });
    }
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |time| time.as_millis() as u64);
    let id = (now..)
        .find(|id| state.entries.iter().all(|known| known.uid != format!("{id:x}")))
        .unwrap_or(now);
    entry.uid = format!("{id:x}");
    entry.added = now;
    entry.file = format!("{}.{}", entry.uid, video_ext(&entry.filename, &entry.url));
    entry.done = false;
    entry.failure = None;
    entry.position = 0.0;
    entry.duration = 0.0;
    state.entries.push(entry.clone());
    state.save();
    state.pump();
    thread::spawn(move || fetch_extras(&entry));
    json!({ "status": "started" })
}

/// A failed download again. What is already on the disk is kept.
pub fn retry(uid: &str) {
    let mut state = state();
    if let Some(entry) = state.entry(uid) {
        // Finished but deleted from outside the app: from the start.
        entry.done = false;
        entry.failure = None;
        state.save();
        state.pump();
    }
}

/// Cancels or deletes a download with all its files. Its worker notices and stops.
pub fn remove(uid: &str) {
    let mut state = state();
    // Any other name would match files that are not a download's, like downloads.json.
    if state.entry(uid).is_none() {
        return;
    }
    state.entries.retain(|entry| entry.uid != uid);
    state.live.remove(uid);
    state.save();
    delete_files(uid);
    state.pump();
}

fn delete_files(uid: &str) {
    for file in files(&dir()) {
        if uid_of(&file.file_name().to_string_lossy()) == uid {
            let _ = fs::remove_file(file.path());
        }
    }
}

/// Everything the Downloads page shows: items (newest first), used and free bytes.
pub fn list() -> Value {
    let state = state();
    let sizes: HashMap<String, u64> = files(&dir())
        .iter()
        .filter_map(|file| {
            // Not the directory's own numbers: Windows updates those only when a file is closed.
            let size = fs::metadata(file.path()).ok()?.len();
            Some((file.file_name().to_string_lossy().into_owned(), size))
        })
        .collect();
    let items: Vec<Value> = state
        .entries
        .iter()
        .rev()
        .map(|entry| {
            let on_disk = sizes.get(&entry.file).copied();
            let (status, failure, bytes) = match (&entry.failure, state.live.get(&entry.uid)) {
                _ if entry.done && on_disk.is_some() => ("done", None, on_disk.unwrap_or(0)),
                // Deleted from outside the app.
                _ if entry.done => ("failed", Some(failure("gone")), 0),
                (Some(why), _) => ("failed", Some(why.clone()), on_disk.unwrap_or(0)),
                (None, Some(live)) if live.waiting => {
                    ("paused", Some(failure("lost")), live.bytes)
                }
                (None, Some(live)) => ("running", None, live.bytes),
                (None, None) => ("queued", Some(failure("queued")), on_disk.unwrap_or(0)),
            };
            json!({
                "uid": entry.uid,
                "url": entry.url,
                "title": entry.title,
                "detail": entry.detail,
                "season": entry.season,
                "episode": entry.episode,
                "episodeTitle": entry.episode_title,
                "year": entry.year,
                "stream": entry.stream,
                "route": entry.route,
                "type": entry.kind,
                "metaId": entry.meta_id,
                "added": entry.added,
                "size": entry.size,
                "position": entry.position,
                "duration": entry.duration,
                "poster": sizes.contains_key(&format!("{}.poster", entry.uid)),
                "state": status,
                "bytes": bytes,
                "note": failure.as_ref().map(|failure| failure.note.clone()),
                "code": failure.and_then(|failure| failure.code),
            })
        })
        .collect();
    json!({
        "items": items,
        "used": sizes.values().sum::<u64>(),
        "free": free_space(&dir()).unwrap_or(0),
    })
}

/// The poster kept with a download as a data URL; the browser reads the real image type from the content.
pub fn poster(uid: &str) -> Value {
    if uid.is_empty() || !uid.bytes().all(|byte| byte.is_ascii_alphanumeric()) {
        return Value::Null;
    }
    match fs::read(dir().join(format!("{uid}.poster"))) {
        Ok(bytes) => {
            let data = base64::engine::general_purpose::STANDARD.encode(bytes);
            json!(format!("data:image/jpeg;base64,{data}"))
        }
        Err(_) => Value::Null,
    }
}

/// Poster and the stream's own subtitles: small files, fetched right away while there is a network.
fn fetch_extras(entry: &Entry) {
    let mut wanted = vec![(entry.poster.clone(), format!("{}.poster", entry.uid))];
    // One per language, and not the hundreds some addons list.
    let mut languages = HashSet::new();
    for subtitle in &entry.subtitles {
        let (language, name) = subtitle_file(&entry.uid, &subtitle.lang, &subtitle.url);
        if languages.len() < MAX_SUBTITLES && languages.insert(language) {
            wanted.push((subtitle.url.clone(), name));
        }
    }
    for (url, name) in wanted {
        if !is_http(&url) {
            continue;
        }
        let answer = client().get(&url).send().and_then(|answer| answer.error_for_status());
        let mut bytes = Vec::new();
        let complete = answer.is_ok_and(|answer| {
            answer.take(MAX_EXTRA_BYTES + 1).read_to_end(&mut bytes).is_ok()
                && bytes.len() as u64 <= MAX_EXTRA_BYTES
        });
        if !complete || fs::write(dir().join(&name), bytes).is_err() {
            eprintln!("[MyStremio] download: {name} not fetched");
        }
    }
    // Deleted while this ran: nothing may stay behind.
    if state().entry(&entry.uid).is_none() {
        delete_files(&entry.uid);
    }
}

/// How one attempt to fetch the video ended.
#[derive(Debug, PartialEq)]
enum Outcome {
    Done,
    /// The download was deleted meanwhile.
    Gone,
    /// No connection, or it broke off.
    Lost,
    /// The server is there but busy or broken.
    Unavailable(u16),
    Failed(Failure),
}

/// The thread of one download: attempts until it is finished, failed or deleted.
fn work(uid: &str) {
    let mut lost = 0usize;
    let mut server_errors = 0;
    loop {
        let Some(mut entry) = state().entry(uid).cloned() else {
            delete_files(uid);
            return;
        };
        let path = dir().join(&entry.file);
        let mut moved = false;
        let outcome = fetch(client(), &mut entry, &path, &mut |bytes, size, received| {
            let mut state = state();
            if let Some(known) = state.entry(uid).filter(|known| size > 0 && known.size != size) {
                known.size = size;
                state.save();
            }
            moved |= received;
            match state.live.get_mut(uid) {
                Some(live) => {
                    live.bytes = bytes;
                    live.waiting = false;
                    true
                }
                None => false,
            }
        });
        if moved {
            lost = 0;
            server_errors = 0;
        }
        let failed = match outcome {
            Outcome::Gone => {
                delete_files(uid);
                return;
            }
            // Deleted, so that "try again" does not take it for a finished file.
            Outcome::Done => not_a_video(&path).inspect(|_| {
                let _ = fs::remove_file(&path);
            }),
            Outcome::Failed(why) => Some(why),
            Outcome::Unavailable(code) if server_errors + 1 >= MAX_SERVER_ERRORS => Some(Failure {
                note: "refused".to_string(),
                code: Some(code),
            }),
            Outcome::Lost | Outcome::Unavailable(_) => {
                if outcome != Outcome::Lost {
                    server_errors += 1;
                }
                if let Some(live) = state().live.get_mut(uid) {
                    live.waiting = true;
                }
                // In short steps, so that a deleted download frees its place soon.
                for _ in 0..[5, 10, 20, 40, 60][lost.min(4)] {
                    thread::sleep(Duration::from_secs(1));
                    if !state().live.contains_key(uid) {
                        break;
                    }
                }
                lost += 1;
                continue;
            }
        };
        let mut state = state();
        if let Some(entry) = state.entry(uid) {
            entry.done = failed.is_none();
            entry.failure = failed;
            if entry.done {
                entry.size = fs::metadata(&path).map_or(entry.size, |file| file.len());
            }
            state.save();
        }
        state.live.remove(uid);
        state.pump();
        return;
    }
}

/// Fetches the video, from where the file on the disk ends if the server can do that. `progress` gets the
/// bytes on the disk, the full size (0 = unknown) and whether data arrived; it answers false to stop.
/// shortcut: a resumed file is only compared by its full size, because the hosts behind one link name
/// different versions (ETag) for the same file. Compare a piece of the content if that ever mixes files up.
fn fetch(
    client: &Client,
    entry: &mut Entry,
    path: &Path,
    progress: &mut dyn FnMut(u64, u64, bool) -> bool,
) -> Outcome {
    let mut have = fs::metadata(path).map_or(0, |file| file.len());
    let mut headers = header::HeaderMap::new();
    for (name, value) in &entry.headers {
        if let (Ok(name), Ok(value)) = (
            header::HeaderName::from_bytes(name.as_bytes()),
            header::HeaderValue::from_str(value),
        ) {
            if !matches!(name, header::RANGE | header::ACCEPT_ENCODING) {
                headers.insert(name, value);
            }
        }
    }
    let mut request = client.get(&entry.url).headers(headers);
    if have > 0 {
        request = request.header(header::RANGE, format!("bytes={have}-"));
    }
    let mut answer = match request.send() {
        Ok(answer) => answer,
        Err(error) if error.is_builder() || error.is_redirect() => {
            return Outcome::Failed(failure("failed"))
        }
        Err(_) => return Outcome::Lost,
    };
    let text = |name: header::HeaderName| {
        answer
            .headers()
            .get(name)
            .and_then(|value| value.to_str().ok())
            .unwrap_or("")
            .to_ascii_lowercase()
    };
    let content_type = text(header::CONTENT_TYPE);
    let range = parse_range(&text(header::CONTENT_RANGE));
    let size = match answer.status() {
        StatusCode::PARTIAL_CONTENT => match range {
            Some((from, size)) if from == have && (entry.size == size || have == 0) => size,
            // Another file than the one begun, or a size only the addon named: from the start.
            _ => return restart(path),
        },
        StatusCode::RANGE_NOT_SATISFIABLE if have > 0 => {
            return if have == entry.size { Outcome::Done } else { restart(path) };
        }
        status if status.is_success() => {
            have = 0;
            text(header::CONTENT_LENGTH).parse().unwrap_or(0)
        }
        status if status.is_server_error() || matches!(status.as_u16(), 408 | 429) => {
            return Outcome::Unavailable(status.as_u16())
        }
        status => {
            return Outcome::Failed(Failure {
                note: "refused".to_string(),
                code: Some(status.as_u16()),
            })
        }
    };
    if content_type.starts_with("text/html") {
        return Outcome::Failed(failure("not-video"));
    }
    if content_type.contains("mpegurl") || content_type.contains("dash+xml") {
        return Outcome::Failed(failure("live"));
    }
    if size > 0 && path.parent().and_then(free_space).is_some_and(|free| size - have > free) {
        return Outcome::Failed(failure("space"));
    }
    let opened = if have > 0 {
        OpenOptions::new().append(true).open(path)
    } else {
        File::create(path)
    };
    let Ok(mut file) = opened else {
        return Outcome::Failed(failure("write"));
    };
    if !progress(have, size, false) {
        return Outcome::Gone;
    }
    if size > 0 {
        entry.size = size;
    }
    let mut buffer = vec![0; 256 * 1024];
    loop {
        let count = match answer.read(&mut buffer) {
            Ok(0) if size > 0 && have < size => return Outcome::Lost,
            Ok(0) => return Outcome::Done,
            Ok(count) => count,
            Err(_) => return Outcome::Lost,
        };
        if let Err(error) = file.write_all(&buffer[..count]) {
            return Outcome::Failed(write_failure(&error));
        }
        let checked = have / SPACE_CHECK_INTERVAL;
        have += count as u64;
        // The size can be unknown, and other downloads and apps fill the drive too.
        if have / SPACE_CHECK_INTERVAL > checked && path.parent().and_then(free_space) == Some(0) {
            return Outcome::Failed(failure("space"));
        }
        if !progress(have, size, true) {
            return Outcome::Gone;
        }
    }
}

/// A playlist or an error message the server sent as if it was the video: they are text, videos are not.
/// mpv trusts a playlist from the disk with every address in it, network shares too.
fn not_a_video(path: &Path) -> Option<Failure> {
    let mut head = Vec::new();
    File::open(path).ok()?.take(1024).read_to_end(&mut head).ok()?;
    let start = head.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(&head).trim_ascii_start();
    let utf16 = head.starts_with(b"\xFF\xFE") || head.starts_with(b"\xFE\xFF");
    let text = start.iter().take(8).all(|byte| matches!(byte, b' '..=b'~' | b'\t' | b'\r' | b'\n'));
    // An AVI file whose size happens to look like letters.
    if !(utf16 || text) || start.starts_with(b"RIFF") {
        return None;
    }
    Some(failure(if start.starts_with(b"#EXTM3U") { "live" } else { "not-video" }))
}

fn write_failure(error: &std::io::Error) -> Failure {
    // ERROR_HANDLE_DISK_FULL, ERROR_DISK_FULL
    let full = matches!(error.raw_os_error(), Some(39 | 112));
    failure(if full { "space" } else { "write" })
}

fn restart(path: &Path) -> Outcome {
    match fs::remove_file(path) {
        Ok(()) => Outcome::Lost,
        Err(_) => Outcome::Failed(failure("write")),
    }
}

/// `bytes 100-199/200` -> (100, 200)
fn parse_range(value: &str) -> Option<(u64, u64)> {
    let (range, size) = value.strip_prefix("bytes ")?.split_once('/')?;
    Some((range.split_once('-')?.0.parse().ok()?, size.parse().ok()?))
}

const VIDEO_TYPES: [&str; 18] = [
    "mkv", "mp4", "m4v", "webm", "avi", "mov", "ts", "m2ts", "mts", "mpg", "mpeg", "vob", "wmv", "asf", "flv", "ogv",
    "3gp", "divx",
];

/// The video's file extension, from the stream's file name or else its address. mpv reads the format from
/// the content anyway. Only video types: an addon must not put an .exe or .lnk on the disk.
fn video_ext(filename: &str, url: &str) -> String {
    let path = url.split(['?', '#']).next().unwrap_or("");
    [filename, path.rsplit('/').next().unwrap_or("")]
        .iter()
        .filter_map(|name| name.rsplit_once('.'))
        .map(|(_, ext)| ext.to_ascii_lowercase())
        .find(|ext| VIDEO_TYPES.contains(&ext.as_str()))
        .unwrap_or_else(|| "mkv".to_string())
}

/// Language and file name `<video name>.<language>.<type>`: mpv loads subtitle files named like the video by
/// itself and takes the language from the name.
/// shortcut: the language is the first three letters of what the addon calls it ("English" -> "eng"), which
/// is only a label in the menu.
fn subtitle_file(uid: &str, lang: &str, url: &str) -> (String, String) {
    let mut language: String = lang
        .to_lowercase()
        .chars()
        .filter(char::is_ascii_lowercase)
        .take(3)
        .collect();
    if language.len() < 2 {
        language = "und".to_string();
    }
    let path = url.split('?').next().unwrap_or("");
    let ext = path
        .rsplit_once('.')
        .map(|(_, ext)| ext.to_ascii_lowercase())
        .filter(|ext| matches!(ext.as_str(), "srt" | "vtt" | "ass" | "ssa" | "sub"))
        .unwrap_or_else(|| "srt".to_string());
    let name = format!("{uid}.{language}.{ext}");
    (language, name)
}

/// The download mpv is playing, and the position last written to its entry.
static PLAYING: Mutex<Option<(String, f64)>> = Mutex::new(None);

fn playing() -> MutexGuard<'static, Option<(String, f64)>> {
    PLAYING.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Called with every loadfile command: a stream that is downloaded plays from its file, from where it was
/// left. The web UI only knows that place while it can load the title's details, so not without internet.
pub fn play(args: Vec<String>) -> Vec<String> {
    let found = args.get(1).and_then(|address| {
        let address = direct_url(address)?;
        let state = state();
        let entry = state
            .entries
            .iter()
            .find(|entry| entry.done && Url::parse(&entry.url).is_ok_and(|url| url == address))?;
        let path = dir().join(&entry.file);
        path.exists().then(|| (entry.uid.clone(), path, entry.position))
    });
    let Some((uid, path, position)) = found else {
        *playing() = None;
        return args;
    };
    *playing() = Some((uid, position));
    file_command(&args, &path.to_string_lossy(), position)
}

fn file_command(args: &[String], path: &str, position: f64) -> Vec<String> {
    let asked = args
        .iter()
        .find_map(|arg| arg.strip_prefix("start=+")?.parse::<u64>().ok())
        .unwrap_or(0);
    let mut command = vec!["loadfile".to_string(), path.to_string()];
    let from = asked.max(position as u64);
    if from > 0 {
        command.extend(["replace".to_string(), "-1".to_string(), format!("start=+{from}")]);
    }
    command
}

/// The stream's own address. A stream with request headers reaches mpv as a link to the streaming server's
/// proxy: `http://127.0.0.1:11470/proxy/d=<origin>&h=<header>/<path>?<query>`.
fn direct_url(address: &str) -> Option<Url> {
    let url = Url::parse(address).ok()?;
    let proxied = matches!(url.host_str(), Some("127.0.0.1" | "localhost"))
        .then(|| url.path().strip_prefix("/proxy/")?.split_once('/'))
        .flatten();
    let Some((options, path)) = proxied else {
        return Some(url);
    };
    let origin = url::form_urlencoded::parse(options.as_bytes())
        .find(|(name, _)| name == "d")?
        .1
        .into_owned();
    let query = url.query().map_or(String::new(), |query| format!("?{query}"));
    Url::parse(&format!("{origin}/{path}{query}")).ok()
}

/// Playback position of the download that is playing, kept in its entry every 5 s.
pub fn position(seconds: f64, duration: f64) {
    let mut playing = playing();
    let Some((uid, saved)) = playing.as_mut() else {
        return;
    };
    // Below 1 s is mpv opening the file, before it jumps to where playback resumes.
    if duration <= 0.0 || seconds < 1.0 || (seconds - *saved).abs() < 5.0 {
        return;
    }
    *saved = seconds;
    let uid = uid.clone();
    drop(playing);
    let mut state = state();
    if let Some(entry) = state.entry(&uid) {
        // In the credits = watched: the next time starts from the beginning.
        entry.position = if seconds > duration * 0.95 { 0.0 } else { seconds };
        entry.duration = duration;
        state.save();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    /// Answers one request per item and returns what was asked.
    fn serve(answers: Vec<Vec<u8>>) -> (String, thread::JoinHandle<Vec<String>>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/film.mkv?token=1", listener.local_addr().unwrap());
        let server = thread::spawn(move || {
            answers
                .into_iter()
                .map(|answer| {
                    let (mut stream, _) = listener.accept().unwrap();
                    let mut request = Vec::new();
                    let mut byte = [0];
                    while !request.ends_with(b"\r\n\r\n") {
                        stream.read_exact(&mut byte).unwrap();
                        request.push(byte[0]);
                    }
                    stream.write_all(&answer).unwrap();
                    String::from_utf8(request).unwrap().to_ascii_lowercase()
                })
                .collect()
        });
        (url, server)
    }

    fn answer(status: &str, headers: &str, body: &str) -> Vec<u8> {
        format!("HTTP/1.1 {status}\r\nconnection: close\r\n{headers}\r\n{body}").into_bytes()
    }

    fn scratch(name: &str) -> PathBuf {
        let path = std::env::temp_dir().join(format!("mystremio-dl-{}-{name}", std::process::id()));
        let _ = fs::remove_file(&path);
        path
    }

    fn entry(url: String) -> Entry {
        Entry {
            url,
            headers: [("X-Key", "abc"), ("Range", "bytes=5-")]
                .map(|(name, value)| (name.to_string(), value.to_string()))
                .into(),
            ..Entry::default()
        }
    }

    #[cfg(windows)]
    #[test]
    fn a_locked_list_never_costs_the_videos() {
        use std::os::windows::fs::OpenOptionsExt;
        let dir = std::env::temp_dir().join(format!("mystremio-dl-{}-locked", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let (list, film, stray) = (dir.join("downloads.json"), dir.join("a.mkv"), dir.join("b.mkv"));
        fs::write(&film, "film").unwrap();
        fs::write(&stray, "deleted while it played").unwrap();
        let film_entry = Entry { uid: "a".into(), ..Entry::default() };
        fs::write(&list, serde_json::to_string(&[film_entry]).unwrap()).unwrap();

        // Another program holds the list while the app starts, and lets go before the app saves.
        let held = fs::OpenOptions::new().read(true).share_mode(0).open(&list).unwrap();
        let state = load(&dir);
        drop(held);
        assert!(state.entries.is_empty());
        state.save();

        assert_eq!(load(&dir).entries.len(), 1);
        assert!(film.exists());
        assert!(!stray.exists());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn full_drive_is_reported_as_missing_space() {
        let path = scratch("full");
        let free = free_space(&std::env::temp_dir()).unwrap() + RESERVED_SPACE;
        let error = File::create(&path).unwrap().set_len(free + (1 << 40)).unwrap_err();
        assert_eq!(write_failure(&error).note, "space");

        let (url, server) = serve(vec![answer("200 OK", &format!("content-length: {}\r\n", free + 1), "0")]);
        let outcome = fetch(&Client::new(), &mut entry(url), &path, &mut |_, _, _| true);
        assert_eq!(outcome, Outcome::Failed(failure("space")));
        server.join().unwrap();
        fs::remove_file(&path).unwrap();
    }

    #[test]
    fn broken_download_resumes_where_it_stopped() {
        let (url, server) = serve(vec![
            answer("200 OK", "content-length: 10\r\n", "01234"),
            answer("206 Partial Content", "content-length: 5\r\ncontent-range: bytes 5-9/10\r\n", "56789"),
            answer("416 Range Not Satisfiable", "content-range: bytes */10\r\n", ""),
        ]);
        let path = scratch("resume");
        let mut entry = entry(url);
        let client = Client::new();
        let mut run = || fetch(&client, &mut entry, &path, &mut |_, _, _| true);
        assert_eq!(run(), Outcome::Lost);
        assert_eq!(run(), Outcome::Done);
        assert_eq!(fs::read_to_string(&path).unwrap(), "0123456789");
        assert_eq!(run(), Outcome::Done);
        let requests = server.join().unwrap();
        assert!(requests[0].contains("x-key: abc") && !requests[0].contains("range:"));
        assert!(requests[1].contains("range: bytes=5-\r\n"));
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn changed_or_unresumable_file_starts_over() {
        let (url, server) = serve(vec![
            answer("206 Partial Content", "content-length: 5\r\ncontent-range: bytes 5-19/20\r\n", "xxxxx"),
            answer("200 OK", "content-length: 4\r\n", "full"),
            answer("200 OK", "content-length: 3\r\n", "new"),
        ]);
        let path = scratch("restart");
        fs::write(&path, "01234").unwrap();
        let mut entry = entry(url);
        entry.size = 10;
        let client = Client::new();
        let mut run = || fetch(&client, &mut entry, &path, &mut |_, _, _| true);
        assert_eq!(run(), Outcome::Lost);
        assert!(!path.exists());
        assert_eq!(run(), Outcome::Done);
        // A server without ranges sends everything again.
        assert_eq!(run(), Outcome::Done);
        assert_eq!(fs::read_to_string(&path).unwrap(), "new");
        assert!(!server.join().unwrap()[1].contains("range:"));
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn answers_without_a_video_fail() {
        let (url, server) = serve(vec![
            answer("404 Not Found", "", ""),
            answer("503 Service Unavailable", "", ""),
            answer("200 OK", "content-type: text/html; charset=utf-8\r\n", "<p>expired"),
            answer("200 OK", "content-type: application/x-mpegURL\r\n", "#EXTM3U"),
            answer("200 OK", "content-length: 900000000000000000\r\n", ""),
            answer("200 OK", "content-length: 10\r\n", "01234"),
        ]);
        let path = scratch("fail");
        let mut entry = entry(url);
        let client = Client::new();
        let mut run = |go: bool| fetch(&client, &mut entry, &path, &mut |_, _, _| go);
        let refused = Failure { note: "refused".to_string(), code: Some(404) };
        assert_eq!(run(true), Outcome::Failed(refused));
        assert_eq!(run(true), Outcome::Unavailable(503));
        assert_eq!(run(true), Outcome::Failed(failure("not-video")));
        assert_eq!(run(true), Outcome::Failed(failure("live")));
        assert_eq!(run(true), Outcome::Failed(failure("space")));
        assert!(!path.exists());
        assert_eq!(run(false), Outcome::Gone);
        server.join().unwrap();
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn text_is_not_kept_as_a_video() {
        let path = scratch("text");
        let note = |content: &[u8]| {
            fs::write(&path, content).unwrap();
            not_a_video(&path).map(|failure| failure.note)
        };
        for text in [&b"\xEF\xBB\xBF\r\n#EXTM3U\n\\\\host\\share\\a.mkv"[..], b"#EXTM3U"] {
            assert_eq!(note(text).as_deref(), Some("live"));
        }
        for text in [&b"{\"error\":\"expired\"}"[..], b"# mpv EDL v0\nC:/a", b"[playlist]", b"\xFF\xFE#\0E\0", b""] {
            assert_eq!(note(text).as_deref(), Some("not-video"));
        }
        let ts = [&[0x47, 0x40, 0x11, 0x10, 0x00][..], &[0xFF; 20]].concat();
        for video in [
            &b"\x1A\x45\xDF\xA3\x01\0\0\0"[..],
            b"\0\0\0\x20ftypisom",
            b"RIFFabcdAVI LIST",
            b"OggS\0\x02\0\0\0",
            b"FLV\x01\x05\0\0\0\x09",
            &ts,
        ] {
            assert_eq!(note(video), None);
        }
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn loadfile_plays_the_file_from_the_later_position() {
        let args = |list: &[&str]| list.iter().map(|arg| arg.to_string()).collect::<Vec<_>>();
        let asked = args(&["loadfile", "http://a/b", "replace", "-1", "start=+90"]);
        assert_eq!(file_command(&asked, "C:/v.mkv", 0.0)[4], "start=+90");
        assert_eq!(file_command(&asked, "C:/v.mkv", 120.7)[4], "start=+120");
        assert_eq!(
            file_command(&args(&["loadfile", "http://a/b"]), "C:/v.mkv", 0.0),
            args(&["loadfile", "C:/v.mkv"])
        );
    }

    #[test]
    fn proxied_address_is_the_stream_address() {
        let direct = "https://host.example:8443/a%20b/film.mkv?x=1&y=2";
        let proxied = "http://127.0.0.1:11470/proxy/d=https%3A%2F%2Fhost.example%3A8443&h=Referer%3Ahttps%3A%2F%2Fa%2F/a%20b/film.mkv?x=1&y=2";
        assert_eq!(direct_url(proxied), direct_url(direct));
        assert_eq!(direct_url(direct).unwrap().as_str(), direct);
        assert!(direct_url("C:/video.mkv").is_some_and(|url| url.scheme() == "c"));
    }

    #[test]
    fn file_names() {
        assert_eq!(video_ext("Film.2020.MP4", ""), "mp4");
        assert_eq!(video_ext("", "https://a/b/film.avi?name=x.txt"), "avi");
        assert_eq!(video_ext("no extension", "https://a.example/play"), "mkv");
        assert_eq!(video_ext("Film.mkv.exe", "https://a.example/film.lnk"), "mkv");
        assert_eq!(video_ext("Film.url", "https://a.example/film.mp4"), "mp4");
        assert_eq!(subtitle_file("u", "English", "https://a/x.vtt?k=1").1, "u.eng.vtt");
        assert_eq!(subtitle_file("u", "1", "https://a/x").1, "u.und.srt");
    }
}
