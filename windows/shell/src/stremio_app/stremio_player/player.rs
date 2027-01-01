use crate::stremio_app::custom_api;
use crate::stremio_app::ipc;
use crate::stremio_app::mpv_config;
use crate::stremio_app::RPCResponse;
use flume::{Receiver, Sender};
use libmpv2::{events::Event, events::EventContext, events::PropertyData, Format, Mpv, SetData};
use native_windows_gui::{self as nwg, PartialUi};
use std::{
    cell::RefCell,
    ffi::CString,
    os::raw::c_char,
    sync::{Arc, Mutex},
    thread::{self, JoinHandle},
};
use winapi::shared::windef::HWND;

use super::audio_profile::AudioProfile;
use crate::stremio_app::stremio_player::{
    CmdVal, InMsg, InMsgArgs, InMsgFn, MpvCmd, PlayerEnded, PlayerEvent, PlayerProprChange,
    PlayerResponse, PropKey, PropVal, StrProp,
};

/// Last `glsl-shaders` value applied via `mpv-set-prop` (re-applied after each loadfile).
static LAST_GLSL_SHADERS: Mutex<String> = Mutex::new(String::new());
/// Last `glsl-shader-opts` (dim factor) re-applied after each loadfile.
static LAST_GLSL_SHADER_OPTS: Mutex<String> = Mutex::new(String::new());

/// Last native subtitle style props. React does not re-send unchanged values
/// after the next `loadfile`, so MPV would otherwise snap back to defaults.
#[derive(Clone)]
struct LastSubtitleStyles {
    override_mode: Option<String>,
    scale: Option<f64>,
    pos: Option<f64>,
    delay: Option<f64>,
    color: Option<String>,
    back_color: Option<String>,
    border_color: Option<String>,
}

impl LastSubtitleStyles {
    const fn new() -> Self {
        Self {
            override_mode: None,
            scale: None,
            pos: None,
            delay: None,
            color: None,
            back_color: None,
            border_color: None,
        }
    }
}

static LAST_SUBTITLE_STYLES: Mutex<LastSubtitleStyles> = Mutex::new(LastSubtitleStyles::new());

struct ObserveProperty {
    name: String,
    format: Format,
}

#[derive(Default)]
pub struct Player {
    pub channel: ipc::Channel,
    mpv: RefCell<Option<Arc<Mpv>>>,
}

impl Player {
    /// Re-apply the D3D11 VO after sleep / GPU reset so video can paint again.
    pub fn recover_after_resume(&self) {
        let Ok(channel) = self.channel.try_borrow() else {
            return;
        };
        let Some((tx, _)) = channel.as_ref() else {
            return;
        };
        if let Ok(payload) = serde_json::to_string(&InMsg(
            InMsgFn::MpvSetProp,
            InMsgArgs::StProp(
                PropKey::Str(StrProp::Vo),
                PropVal::Str("gpu-next,gpu,".to_string()),
            ),
        )) {
            tx.send(payload).ok();
        }
    }

    pub fn mpv(&self) -> Option<Arc<Mpv>> {
        self.mpv.try_borrow().ok().and_then(|slot| slot.clone())
    }

    /// Point the video (and mpv subtitles) at another HWND.
    /// A live `wid` change stays black until the VO is created again.
    pub fn set_video_window(&self, hwnd: HWND) -> bool {
        let Some(mpv) = self.mpv() else {
            return false;
        };
        retarget_window(&mpv, hwnd)
    }
}

pub(crate) fn retarget_window(mpv: &Mpv, hwnd: HWND) -> bool {
    if let Err(error) = mpv.set_property("wid", hwnd as isize as i64) {
        eprintln!("cannot retarget MPV window: {error:#}");
        return false;
    }
    // Same list the resume `mpv-set-prop` path produces after its gpu-next suffix.
    if let Err(error) = mpv.set_property("vo", "gpu-next,gpu,gpu-next,") {
        eprintln!("cannot reinit MPV vo: {error:#}");
    }
    true
}

impl PartialUi for Player {
    fn build_partial<W: Into<nwg::ControlHandle>>(
        // @TODO replace with `&mut self`?
        data: &mut Self,
        parent: Option<W>,
    ) -> Result<(), nwg::NwgError> {
        // @TODO replace all `expect`s with proper error handling?

        let window_handle = parent
            .expect("no parent window")
            .into()
            .hwnd()
            .expect("cannot obtain window handle");

        let (in_msg_sender, in_msg_receiver) = flume::unbounded();
        let (rpc_response_sender, rpc_response_receiver) = flume::unbounded();
        let (observe_property_sender, observe_property_receiver) = flume::unbounded();
        data.channel = ipc::Channel::new(Some((in_msg_sender, rpc_response_receiver)));

        let mpv = create_shareable_mpv(window_handle);
        *data.mpv.borrow_mut() = Some(Arc::clone(&mpv));

        let _event_thread = create_event_thread(
            Arc::clone(&mpv),
            observe_property_receiver,
            rpc_response_sender,
        );
        let _message_thread = create_message_thread(mpv, observe_property_sender, in_msg_receiver);
        // @TODO implement a mechanism to stop threads on `Player` drop if needed

        Ok(())
    }
}

fn create_shareable_mpv(window_handle: HWND) -> Arc<Mpv> {
    let mpv = Mpv::with_initializer(|initializer| {
        macro_rules! set_property {
            ($name:literal, $value:expr) => {
                initializer
                    .set_property($name, $value)
                    .expect(concat!("failed to set ", $name));
            };
        }
        set_property!("wid", window_handle as i64);
        set_property!("title", "MyStremio");
        set_property!("audio-client-name", "MyStremio");
        set_property!("media-controls", "yes");
        set_property!("audio-fallback-to-null", "yes");
        set_property!("terminal", "yes");
        // Optional VO hardeners — must NOT use expect(); invalid/unsupported
        // options panic the whole shell before a window appears.
        let _ = initializer.set_property("border", "no");
        let _ = initializer.set_property("force-window", "no");
        let _ = initializer.set_property("background", "#000000");
        #[cfg(debug_assertions)]
        set_property!("msg-level", "all=no,cplayer=debug");
        #[cfg(not(debug_assertions))]
        set_property!("msg-level", "all=no");
        set_property!("quiet", "yes");
        let _ = initializer.set_property("osd-bar", "no");
        let _ = initializer.set_property("osd-level", 0i64);
        // Draws the lines of typeset subtitles once (see the script).
        let script = custom_api::paths::bundled_root().join("shaders").join("mystremio-subtitles.lua");
        if script.is_file() {
            let _ = initializer.set_property("scripts", script.to_string_lossy().as_ref());
        }
        set_property!("hwdec", "auto");
        #[cfg(windows)]
        set_property!("gpu-api", "d3d11");
        set_property!("cache", "yes");
        let _ = initializer.set_property("volume-max", 200i64);
        // Fast first frame: small startup cache (user preload boost applies after playback starts).
        set_property!("cache-secs", "12");
        set_property!("demuxer-readahead-secs", "12");
        set_property!("demuxer-max-bytes", "200MiB");
        set_property!("cache-pause-initial", "no");
        // Stock Stremio quality path (shell-ng PR #73): prefer gpu-next, fall back to gpu.
        set_property!("vo", "gpu-next,gpu,");
        // Soft-fail quality / D3D11 colorspace defaults — unsupported opts must not panic the shell.
        for (name, value) in [
            ("gpu-context", "d3d11"),
            ("d3d11-output-format", "auto"),
            ("d3d11-output-csp", "auto"),
            ("target-colorspace-hint", "auto"),
            ("target-colorspace-hint-mode", "target"),
            ("tone-mapping", "bt.2390"),
            ("dither-depth", "auto"),
            ("deband", "yes"),
            ("scale", "spline36"),
            ("cscale", "spline36"),
        ] {
            if let Err(error) = initializer.set_property(name, value) {
                eprintln!("mpv: cannot set {name}={value}: {error:?}");
            }
        }
        Ok(())
    });
    let mpv = Arc::new(mpv.expect("cannot build MPV"));
    // libmpv2 4.x only loads config files after init; no file is loaded yet, so all options apply.
    if let Some(path) = mpv_config::path() {
        if let Err(error) = mpv.load_config(&path) {
            eprintln!("mpv: cannot load {path}: {error:?}");
        }
        // A user config must not break the web player's end-of-file handling.
        let _ = mpv.set_property("keep-open", "no");
        let _ = mpv.set_property("loop-file", "no");
    }
    apply_stored_player_volume(&mpv);
    mpv
}

fn cmd_is_loadfile(cmd: &CmdVal) -> bool {
    matches!(
        cmd,
        CmdVal::Single((MpvCmd::Loadfile,))
            | CmdVal::Double(MpvCmd::Loadfile, _)
            | CmdVal::Tripple(MpvCmd::Loadfile, _, _)
            | CmdVal::Quadruple(MpvCmd::Loadfile, _, _, _)
            | CmdVal::Quintuple(MpvCmd::Loadfile, _, _, _, _)
    )
}

fn apply_stored_player_volume(mpv: &Mpv) {
    let stored = custom_api::player_volume();
    if let Some(level) = stored.get("level").and_then(|value| value.as_f64()) {
        let _ = mpv.set_property("volume", level.clamp(0.0, 200.0));
    }
    if let Some(muted) = stored.get("muted").and_then(|value| value.as_bool()) {
        let _ = mpv.set_property("mute", muted);
    }
}

/// Re-apply the last Anime4K / GLSL shader chain after a new file is loaded.
fn apply_stored_glsl_shaders(mpv: &Mpv) {
    let value = match LAST_GLSL_SHADERS.lock() {
        Ok(guard) => guard.clone(),
        Err(_) => return,
    };
    if let Err(error) = mpv.set_property("glsl-shaders", value) {
        eprintln!("cannot re-apply glsl-shaders after loadfile: '{error:#}'");
    }
    let opts = match LAST_GLSL_SHADER_OPTS.lock() {
        Ok(guard) => guard.clone(),
        Err(_) => String::new(),
    };
    if let Err(error) = mpv.set_property("glsl-shader-opts", opts) {
        eprintln!("cannot re-apply glsl-shader-opts after loadfile: '{error:#}'");
    }
}

/// Remember the last `glsl-shaders` string so loadfile can restore it.
fn remember_glsl_shaders(value: &str) {
    if let Ok(mut guard) = LAST_GLSL_SHADERS.lock() {
        *guard = value.to_string();
    }
}

fn remember_glsl_shader_opts(value: &str) {
    if let Ok(mut guard) = LAST_GLSL_SHADER_OPTS.lock() {
        *guard = value.to_string();
    }
}

fn remember_subtitle_f64(name: &str, value: f64) {
    let Ok(mut guard) = LAST_SUBTITLE_STYLES.lock() else {
        return;
    };
    match name {
        "sub-scale" => guard.scale = Some(value),
        "sub-pos" => guard.pos = Some(value),
        "sub-delay" => guard.delay = Some(value),
        _ => {}
    }
}

fn remember_subtitle_str(name: &str, value: &str) {
    let Ok(mut guard) = LAST_SUBTITLE_STYLES.lock() else {
        return;
    };
    match name {
        "sub-ass-override" => guard.override_mode = Some(value.to_string()),
        "sub-color" => guard.color = Some(value.to_string()),
        "sub-back-color" => guard.back_color = Some(value.to_string()),
        "sub-border-color" => guard.border_color = Some(value.to_string()),
        _ => {}
    }
}

fn apply_stored_subtitle_styles(mpv: &Mpv) {
    let styles = match LAST_SUBTITLE_STYLES.lock() {
        Ok(guard) => guard.clone(),
        Err(_) => return,
    };
    if let Some(value) = styles.override_mode.as_deref() {
        if let Err(error) = mpv.set_property("sub-ass-override", value) {
            eprintln!("cannot re-apply sub-ass-override after loadfile: '{error:#}'");
        }
    }
    if let Some(value) = styles.scale {
        if let Err(error) = mpv.set_property("sub-scale", value) {
            eprintln!("cannot re-apply sub-scale after loadfile: '{error:#}'");
        }
    }
    if let Some(value) = styles.pos {
        if let Err(error) = mpv.set_property("sub-pos", value) {
            eprintln!("cannot re-apply sub-pos after loadfile: '{error:#}'");
        }
    }
    if let Some(value) = styles.delay {
        if let Err(error) = mpv.set_property("sub-delay", value) {
            eprintln!("cannot re-apply sub-delay after loadfile: '{error:#}'");
        }
    }
    if let Some(value) = styles.color.as_deref() {
        if let Err(error) = mpv.set_property("sub-color", value) {
            eprintln!("cannot re-apply sub-color after loadfile: '{error:#}'");
        }
    }
    if let Some(value) = styles.back_color.as_deref() {
        if let Err(error) = mpv.set_property("sub-back-color", value) {
            eprintln!("cannot re-apply sub-back-color after loadfile: '{error:#}'");
        }
    }
    if let Some(value) = styles.border_color.as_deref() {
        if let Err(error) = mpv.set_property("sub-border-color", value) {
            eprintln!("cannot re-apply sub-border-color after loadfile: '{error:#}'");
        }
    }
}

fn create_event_thread(
    mpv: Arc<Mpv>,
    observe_property_receiver: Receiver<ObserveProperty>,
    rpc_response_sender: Sender<String>,
) -> JoinHandle<()> {
    thread::spawn(move || {
        let mut event_context = EventContext::new(mpv.ctx);
        event_context
            .disable_deprecated_events()
            .expect("failed to disable deprecated MPV events");

        for (name, format) in [
            ("time-pos", Format::Double),
            ("duration", Format::Double),
            ("demuxer-cache-time", Format::Double),
        ] {
            event_context
                .observe_property(name, format, 0)
                .expect("failed to observe default MPV property");
        }
        event_context
            .observe_property("audio-device-list", Format::String, 0)
            .expect("failed to observe MPV audio devices");
        event_context
            .observe_property("current-ao", Format::String, 0)
            .expect("failed to observe the MPV audio output");
        event_context
            .observe_property("current-tracks/audio/decoder", Format::String, 0)
            .expect("failed to observe the MPV audio decoder");

        // -- Event handler loop --

        let mut duration = 0.0;
        let mut passthrough_pending = false;
        loop {
            for ObserveProperty { name, format } in observe_property_receiver.drain() {
                if let Err(error) = event_context.observe_property(&name, format, 0) {
                    eprintln!("cannot observe MPV property {name}: '{error:#}'");
                }
            }

            // -1.0 means to block and wait for an event.
            let event = match event_context.wait_event(-1.) {
                Some(Ok(event)) => event,
                Some(Err(error)) => {
                    eprintln!("Event errored: {error:?}");
                    continue;
                }
                // dummy event received (may be created on a wake up call or on timeout)
                None => continue,
            };

            // A returning device (headset, HDMI) must replace the null output chosen while it was gone.
            if matches!(
                &event,
                Event::PropertyChange {
                    name: "audio-device-list",
                    ..
                }
            ) {
                if matches!(mpv.get_property::<String>("current-ao").as_deref(), Ok("null")) {
                    if let Err(error) = mpv.command("ao-reload", &[]) {
                        eprintln!("failed to reload MPV audio output: '{error:#}'");
                    }
                }
                continue;
            }

            match &event {
                Event::PropertyChange {
                    name: "duration",
                    change: PropertyData::Double(value),
                    ..
                } => duration = *value,
                Event::PropertyChange {
                    name: "time-pos",
                    change: PropertyData::Double(value),
                    ..
                } => custom_api::downloads::position(*value, duration),
                _ => {}
            }

            // An output that refuses undecoded sound makes mpv decode it, but mpv then stays silent (or never
            // starts the video) until the next seek. While a video plays it does not report the new decoder.
            if let Event::PropertyChange {
                name: name @ ("current-tracks/audio/decoder" | "time-pos"),
                ..
            } = &event
            {
                if passthrough_pending || *name != "time-pos" {
                    let read = |name: &str| mpv.get_property::<String>(name).unwrap_or_default();
                    let decoder = read("current-tracks/audio/decoder");
                    let undecoded = decoder.starts_with("spdif");
                    // The refusal can come before the first event is read, so compare with what was asked for.
                    let codec = read("audio-codec-name");
                    let refused = !undecoded && !decoder.is_empty() && read("audio-spdif").split(',').any(|format| format == codec);
                    if refused {
                        if let Err(error) = mpv.command("seek", &["0", "relative+exact"]) {
                            eprintln!("failed to restart the MPV audio: '{error:#}'");
                        }
                    }
                    passthrough_pending = undecoded;
                }
                if *name != "time-pos" {
                    continue;
                }
            }

            if let Event::PropertyChange {
                name: "current-ao",
                change,
                ..
            } = &event
            {
                if matches!(change, PropertyData::Str(_)) {
                    passthrough_pending = false;
                }
                // Another program holds the device or it refuses exclusive use: sound beats silence.
                if matches!(change, PropertyData::Str(output) if *output != "wasapi")
                    && mpv.get_property::<bool>("audio-exclusive") == Ok(true)
                {
                    let _ = mpv.set_property("audio-exclusive", false);
                    if let Err(error) = mpv.command("ao-reload", &[]) {
                        eprintln!("failed to reload MPV audio output: '{error:#}'");
                    }
                }
                continue;
            }

            // even if you don't do anything with the events, it is still necessary to empty the event loop
            let player_response = match event {
                Event::PropertyChange { name, change, .. } => PlayerResponse(
                    "mpv-prop-change",
                    PlayerEvent::PropChange(PlayerProprChange::from_name_value(
                        name.to_string(),
                        change,
                    )),
                ),
                Event::EndFile(reason) => PlayerResponse(
                    "mpv-event-ended",
                    PlayerEvent::End(PlayerEnded::from_end_reason(reason)),
                ),
                Event::Shutdown => {
                    break;
                }
                _ => continue,
            };

            if rpc_response_sender
                .send(RPCResponse::response_message(player_response.to_value()))
                .is_err()
            {
                break;
            }
        }
    })
}

/// Sends the arguments as an array. `Mpv::command` joins them into one string that mpv parses,
/// so a quote in a URL or subtitle name could end the argument and start another command.
pub(super) fn run_command(mpv: &Mpv, args: Vec<String>) -> Result<(), String> {
    let owned = args
        .into_iter()
        .map(CString::new)
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string())?;
    let mut ptrs: Vec<*const c_char> = owned.iter().map(|arg| arg.as_ptr()).collect();
    ptrs.push(std::ptr::null());
    match unsafe { libmpv2_sys::mpv_command(mpv.ctx.as_ptr(), ptrs.as_mut_ptr()) } {
        code if code < 0 => Err(format!("mpv error {code}")),
        _ => Ok(()),
    }
}

/// Swaps an address mpv must not open for one it cannot open, so the player shows its usual error.
fn refuse_address(args: &mut [String]) {
    if let [command, address, ..] = args {
        if matches!(command.as_str(), "loadfile" | "sub-add") && !custom_api::playable_address(address) {
            eprintln!("mpv: address of this kind refused");
            *address = "refused://".to_string();
        }
    }
}

fn create_message_thread(
    mpv: Arc<Mpv>,
    observe_property_sender: Sender<ObserveProperty>,
    in_msg_receiver: Receiver<String>,
) -> JoinHandle<()> {
    thread::spawn(move || {
        // -- Helpers --

        let observe_property = |name: String, format: Format| {
            observe_property_sender
                .send(ObserveProperty { name, format })
                .expect("cannot send ObserveProperty");
            mpv.wake_up();
        };

        let send_command = |cmd: &CmdVal| {
            let is_loadfile = cmd_is_loadfile(cmd);
            if is_loadfile {
                apply_stored_player_volume(&mpv);
                apply_stored_subtitle_styles(&mpv);
            }
            let mut args: Vec<String> = cmd.clone().into();
            refuse_address(&mut args);
            if is_loadfile {
                args = custom_api::downloads::play(args);
            }
            if let Err(error) = run_command(&mpv, args) {
                eprintln!("failed to execute MPV command: '{error}'")
            }
            if is_loadfile {
                apply_stored_glsl_shaders(&mpv);
                apply_stored_subtitle_styles(&mpv);
            }
        };

        fn set_property(name: impl ToString, value: impl SetData, mpv: &Mpv) {
            if let Err(error) = mpv.set_property(&name.to_string(), value) {
                eprintln!("cannot set MPV property: '{error:#}'")
            }
        }

        let mut audio_profile = AudioProfile::new(&mpv);

        // -- InMsg handler loop --

        for msg in in_msg_receiver.iter() {
            let in_msg: InMsg = match serde_json::from_str(&msg) {
                Ok(in_msg) => in_msg,
                Err(error) => {
                    eprintln!("cannot parse InMsg:{:?} {error:#}", &msg);
                    continue;
                }
            };

            match in_msg {
                InMsg(InMsgFn::MpvObserveProp, InMsgArgs::ObProp(PropKey::Bool(prop))) => {
                    observe_property(prop.to_string(), Format::Flag);
                }
                InMsg(InMsgFn::MpvObserveProp, InMsgArgs::ObProp(PropKey::Int(prop))) => {
                    observe_property(prop.to_string(), Format::Int64);
                }
                InMsg(InMsgFn::MpvObserveProp, InMsgArgs::ObProp(PropKey::Fp(prop))) => {
                    observe_property(prop.to_string(), Format::Double);
                }
                InMsg(InMsgFn::MpvObserveProp, InMsgArgs::ObProp(PropKey::Str(prop))) => {
                    observe_property(prop.to_string(), Format::String);
                }
                InMsg(InMsgFn::MpvSetProp, InMsgArgs::StProp(name, PropVal::Bool(value))) => {
                    set_property(name, value, &mpv);
                }
                InMsg(InMsgFn::MpvSetProp, InMsgArgs::StProp(name, PropVal::Num(value))) => {
                    remember_subtitle_f64(&name.to_string(), value);
                    set_property(name, value, &mpv);
                }
                InMsg(InMsgFn::MpvSetProp, InMsgArgs::StProp(name, PropVal::Str(value))) => {
                    let name_str = name.to_string();
                    let value = if name_str == "vo" {
                        let mut value = value;
                        if !value.is_empty() && !value.ends_with(',') {
                            value.push(',');
                        }
                        value.push_str("gpu-next,");
                        value
                    } else if name_str == "sub-ass-override" && value == "no" {
                        // "no" (ASS styling on) also ignores size and position for picture subtitles (PGS). Styled
                        // tracks look the same with "scale": stremio-video sends size 1 and position 100 for them.
                        "scale".to_string()
                    } else {
                        value
                    };
                    if name_str == "glsl-shaders" {
                        remember_glsl_shaders(&value);
                    }
                    if name_str == "glsl-shader-opts" {
                        remember_glsl_shader_opts(&value);
                    }
                    remember_subtitle_str(&name_str, &value);
                    if name_str == "sub-back-color" {
                        // mpv only draws a box behind subtitles in this style; the colour ("#AARRGGBB") alone changes nothing.
                        let style = if value.starts_with("#00") { "outline-and-shadow" } else { "background-box" };
                        set_property("sub-border-style", style, &mpv);
                    }
                    if name_str == "audio-spdif" {
                        audio_profile.set_passthrough(&mpv, value);
                        continue;
                    }
                    set_property(name, value, &mpv);
                }
                InMsg(InMsgFn::MpvSetAudioProfile, InMsgArgs::AudioProfile(profile, gains)) => {
                    audio_profile.set(&mpv, &profile, &gains);
                }
                InMsg(InMsgFn::MpvCommand, InMsgArgs::Cmd(cmd)) => {
                    send_command(&cmd);
                }
                msg => {
                    eprintln!("MPV unsupported message: '{msg:?}'");
                }
            }
        }
    })
}

trait MpvExt {
    fn wake_up(&self);
}

impl MpvExt for Mpv {
    // @TODO create a PR to the `libmpv` crate and then remove `libmpv-sys` from Cargo.toml?
    fn wake_up(&self) {
        unsafe { libmpv2_sys::mpv_wakeup(self.ctx.as_ptr()) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn command_arguments_stay_one_argument() {
        let mpv = Mpv::with_initializer(|init| {
            init.set_property("vo", "null")?;
            init.set_property("ao", "null")?;
            init.set_property("volume", 50i64)
        })
        .unwrap();
        let name = r#"missing" ; set volume 11 ; show-text "${volume} \n ü"#;
        let cmd = CmdVal::Double(MpvCmd::Loadfile, name.to_string());
        run_command(&mpv, cmd.into()).unwrap();
        assert_eq!(
            mpv.get_property::<String>("playlist/0/filename").unwrap(),
            name
        );
        assert_eq!(mpv.get_property::<i64>("volume").unwrap(), 50);
    }

    #[test]
    fn only_network_and_drive_addresses_reach_mpv() {
        let opened = |command: &str, address: &str| {
            let mut args = vec![command.to_string(), address.to_string()];
            refuse_address(&mut args);
            args[1] == address
        };
        for address in [
            "https://host.example/a.mkv?x=://",
            "HTTP://127.0.0.1:11470/hash/0",
            "rtmp://host.example/live",
            "file:///C:/Videos/a.mkv",
            r"file://D:\Videos\a.mkv",
            r"C:\Videos\a.mkv",
        ] {
            assert!(opened("loadfile", address) && opened("sub-add", address), "{}", address);
        }
        for address in [
            r"\\host\share\a.mkv",
            "//host/share/a.mkv",
            "file://host/share/a.mkv",
            "file:////host/share/a.mkv",
            r"file://\\host\share\a.mkv",
            "smb://host/share/a.mkv",
            "edl://C:/a.mkv",
            "memory://#EXTM3U",
            "av://lavfi:sine",
            "a.mkv",
            "",
        ] {
            assert!(!opened("loadfile", address) && !opened("sub-add", address), "{}", address);
        }
        assert!(opened("sub-remove", "1"));
    }

    #[test]
    fn a_refused_address_ends_with_an_error() {
        let mpv = Mpv::with_initializer(|init| {
            init.set_property("vo", "null")?;
            init.set_property("ao", "null")
        })
        .unwrap();
        let mut args = vec!["loadfile".to_string(), "av://lavfi:sine".to_string()];
        refuse_address(&mut args);
        run_command(&mpv, args).unwrap();
        let mut events = EventContext::new(mpv.ctx);
        let failed = (0..50).any(|_| matches!(events.wait_event(0.1), Some(Err(_))));
        assert!(failed);
    }
}
