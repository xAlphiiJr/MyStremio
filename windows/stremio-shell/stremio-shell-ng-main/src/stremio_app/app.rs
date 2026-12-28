use native_windows_derive::NwgUi;
use native_windows_gui as nwg;
use std::{
    cell::RefCell,
    io::Read,
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::Command,
    str,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    thread, time,
};
use winapi::um::{winbase::CREATE_BREAKAWAY_FROM_JOB, winuser::WS_EX_TOPMOST};

use crate::stremio_app::{
    constants::{
        APP_NAME, ENABLE_AUTOUPDATER, UPDATE_INTERVAL, WINDOW_MIN_HEIGHT, WINDOW_MIN_WIDTH,
    },
    custom_api, external_player,
    ipc::{CacheDirectoryRequest, RPCRequest, RPCResponse, LOCAL_SERVER_URL},
    mpv_config,
    splash::SplashImage,
    stremio_player::Player,
    stremio_wevbiew::{apply_ui_scale, WebView},
    systray::SystemTray,
    updater,
    window_helper::{WindowStyle, OLED_BLACK},
    window_settings::WindowSettings,
    PipeServer,
};

/// Sleep+close hides the window, then blocks in `SetSuspendState` until wake.
/// The resume handler must not show the window again before quit.
static QUIT_AFTER_SLEEP: AtomicBool = AtomicBool::new(false);

/// Starts the downloaded installer (not silent); the caller quits right after.
/// No hidden PowerShell in between: antivirus kills that as a dropper, which
/// looked like a crash. The installer's wizard and CloseApplications cover the exit.
fn start_installer(file_path: &Path) -> bool {
    println!("Running the setup at {file_path:?}");
    let command = Command::new(file_path)
        // MERGE keeps the previous tasks (.torrent association, desktop icon); the Defender help stays off.
        .arg("/MERGETASKS=runapp,!defenderexclude")
        .creation_flags(CREATE_BREAKAWAY_FROM_JOB)
        .spawn();
    match command {
        Ok(process) => {
            println!("Updater started. (PID {:?})", process.id());
            true
        }
        Err(err) => {
            eprintln!("Updater couldn't be started: {err}");
            false
        }
    }
}

use super::stremio_server::StremioServer;

#[derive(Default, NwgUi)]
pub struct MainWindow {
    pub command: String,
    pub commands_server: RefCell<Option<PipeServer>>,
    pub webui_url: String,
    pub no_splash: bool,
    pub dev_tools: bool,
    pub start_hidden: bool,
    pub force_update: bool,
    pub release_candidate: bool,
    pub autoupdater_setup_file: Arc<Mutex<Option<PathBuf>>>,
    pub requested_fullscreen: Arc<Mutex<Option<bool>>>,
    pub requested_borderless: Arc<Mutex<Option<bool>>>,
    /// Pending in-app window chrome action: "min" | "max" | "close".
    pub requested_window_chrome: Arc<Mutex<Option<String>>>,
    /// Pending WebView2 DefaultBackgroundColor transparency (MPV punch-through).
    pub requested_webview_transparent: Arc<Mutex<Option<bool>>>,
    /// Pending allowlisted power action, canonical: "sleep", "close", "sleep,close", …
    pub requested_power: Arc<Mutex<Option<String>>>,
    pub requested_cache_directory: Arc<Mutex<Option<CacheDirectoryRequest>>>,
    pub requested_mpv_config: Arc<Mutex<Option<u64>>>,
    pub saved_window_style: RefCell<WindowStyle>,
    /// Not owned by the main window: an owned window hides when the main window is minimized.
    pub pip: RefCell<Option<crate::stremio_app::pip::Session>>,
    #[nwg_resource]
    pub embed: nwg::EmbedResource,
    #[nwg_resource(source_embed: Some(&data.embed), source_embed_str: Some("MAINICON"))]
    pub window_icon: nwg::Icon,
    #[nwg_resource(title: "Choose cache folder", action: nwg::FileDialogAction::OpenDirectory)]
    pub cache_directory_picker: nwg::FileDialog,
    #[nwg_resource(
        title: "Choose mpv configuration file",
        action: nwg::FileDialogAction::Open,
        filters: "mpv config(*.conf)|Any(*.*)"
    )]
    pub mpv_config_picker: nwg::FileDialog,
    #[nwg_control(icon: Some(&data.window_icon), title: APP_NAME, flags: "MAIN_WINDOW")]
    #[nwg_events(
        OnWindowClose: [Self::on_quit(SELF, EVT_DATA)],
        OnInit: [Self::on_init],
        OnPaint: [Self::on_paint],
        OnMinMaxInfo: [Self::on_min_max(SELF, EVT_DATA)],
        OnWindowMinimize: [Self::transmit_window_state_change],
        OnWindowMaximize: [Self::on_window_state_changed],
        OnWindowFocus: [Self::on_window_focus],
        OnResize: [Self::on_resize],
        OnResizeEnd: [Self::save_window_settings],
    )]
    pub window: nwg::Window,
    #[nwg_partial(parent: window)]
    #[nwg_events(
        (tray, MousePressLeftUp): [Self::on_show],
        (tray_exit, OnMenuItemSelected): [Self::on_exit],
        (tray_show_hide, OnMenuItemSelected): [Self::on_show_hide],
        (tray_topmost, OnMenuItemSelected): [Self::on_toggle_topmost],
    )]
    pub tray: SystemTray,
    #[nwg_partial(parent: window)]
    pub splash_screen: SplashImage,
    #[nwg_partial(parent: window)]
    pub server: StremioServer,
    #[nwg_partial(parent: window)]
    pub player: Player,
    #[nwg_partial(parent: window)]
    pub webview: WebView,
    #[nwg_control]
    #[nwg_events(OnNotice: [Self::on_toggle_fullscreen_notice] )]
    pub toggle_fullscreen_notice: nwg::Notice,
    #[nwg_control]
    #[nwg_events(OnNotice: [Self::on_toggle_borderless_notice] )]
    pub toggle_borderless_notice: nwg::Notice,
    #[nwg_control]
    #[nwg_events(OnNotice: [Self::on_window_chrome_notice] )]
    pub window_chrome_notice: nwg::Notice,
    #[nwg_control]
    #[nwg_events(OnNotice: [Self::on_webview_background_notice] )]
    pub webview_background_notice: nwg::Notice,
    #[nwg_control]
    #[nwg_events(OnNotice: [nwg::stop_thread_dispatch()] )]
    pub quit_notice: nwg::Notice,
    #[nwg_control]
    #[nwg_events(OnNotice: [Self::on_hide_splash_notice] )]
    pub hide_splash_notice: nwg::Notice,
    #[nwg_control]
    #[nwg_events(OnNotice: [Self::on_focus_notice] )]
    pub focus_notice: nwg::Notice,
    #[nwg_control]
    #[nwg_events(OnNotice: [Self::on_toggle_pip_notice] )]
    pub toggle_pip_notice: nwg::Notice,
    #[nwg_control]
    #[nwg_events(OnNotice: [Self::on_pip_close_notice] )]
    pub pip_close_notice: nwg::Notice,
    #[nwg_control]
    #[nwg_events(OnNotice: [Self::on_apply_ui_scale_notice] )]
    pub apply_ui_scale_notice: nwg::Notice,
    #[nwg_control]
    #[nwg_events(OnNotice: [Self::on_power_action_notice] )]
    pub power_action_notice: nwg::Notice,
    #[nwg_control]
    #[nwg_events(OnNotice: [Self::on_power_resume_notice] )]
    pub power_resume_notice: nwg::Notice,
    #[nwg_control]
    #[nwg_events(OnNotice: [Self::on_streaming_server_ready_notice] )]
    pub streaming_server_ready_notice: nwg::Notice,
    #[nwg_control]
    #[nwg_events(OnNotice: [Self::on_cache_directory_notice] )]
    pub cache_directory_notice: nwg::Notice,
    #[nwg_control]
    #[nwg_events(OnNotice: [Self::on_mpv_config_notice] )]
    pub mpv_config_notice: nwg::Notice,
}

impl MainWindow {
    fn transmit_window_visibility_change(&self) {
        if let (Ok(web_channel), Ok(style)) = (
            self.webview.channel.try_borrow(),
            self.saved_window_style.try_borrow(),
        ) {
            let (web_tx, _) = web_channel
                .as_ref()
                .expect("Cannont obtain communication channel for the Web UI");
            let web_tx_app = web_tx.clone();
            web_tx_app
                .send(RPCResponse::visibility_change(
                    self.window.visible(),
                    style.full_screen as u32,
                    style.full_screen,
                ))
                .ok();
        } else {
            eprintln!("Cannot obtain communication channel or window style");
        }
    }
    fn transmit_window_state_change(&self) {
        if let (Some(hwnd), Ok(web_channel), Ok(style)) = (
            self.window.handle.hwnd(),
            self.webview.channel.try_borrow(),
            self.saved_window_style.try_borrow(),
        ) {
            let state = style.clone().get_window_state(hwnd);
            drop(style);
            let (web_tx, _) = web_channel
                .as_ref()
                .expect("Cannont obtain communication channel for the Web UI");
            let web_tx_app = web_tx.clone();
            web_tx_app.send(RPCResponse::state_change(state)).ok();
        } else {
            eprintln!("Cannot obtain window handle or communication channel");
        }
    }

    fn on_init(&self) {
        // Zaarrg/Community-style: never present a white HWND client before splash paints.
        // 1) dark class brush  2) geometry while hidden  3) splash topmost + UpdateWindow
        // 4) then ShowWindow. WebView stays visible under splash (dark bg) so Board LoadRange works.
        let mut intended_show = winapi::um::winuser::SW_SHOWNORMAL as u32;
        if let Some(hwnd) = self.window.handle.hwnd() {
            if let Ok(mut saved_style) = self.saved_window_style.try_borrow_mut() {
                saved_style.set_dark_window_background(hwnd);
                saved_style.set_title_bar_color(hwnd);
                if let Some(window_settings) = WindowSettings::load() {
                    intended_show = saved_style.restore_window_placement_hidden(
                        hwnd,
                        window_settings.to_window_placement(),
                    );
                } else {
                    saved_style.center_window(hwnd, WINDOW_MIN_WIDTH, WINDOW_MIN_HEIGHT);
                }
                saved_style.update_window_now(hwnd);
                if let Some(splash_hwnd) = self.splash_screen.hwnd() {
                    saved_style.bring_child_to_top(splash_hwnd);
                }
                if !self.start_hidden {
                    saved_style.show_window_after_splash(hwnd, intended_show);
                    if let Some(splash_hwnd) = self.splash_screen.hwnd() {
                        saved_style.bring_child_to_top(splash_hwnd);
                    }
                    saved_style.update_window_now(hwnd);
                }
                if let Some(splash_hwnd) = self.splash_screen.hwnd() {
                    self.splash_screen.cover_client(hwnd);
                    saved_style.bring_child_to_top(splash_hwnd);
                }
            }
        }

        self.tray.tray_show_hide.set_checked(!self.start_hidden);

        // Bounded wait after the splash is visible (servers were spawned during UI build).
        // Only the local web UI must be up to navigate; the web app reconnects to EngineFS
        // itself (custom_bootstrap ensureStreamingServerConnected). A launch file/magnet
        // still waits for EngineFS so open-media does not hit a booting server.
        self.server.wait_webui(time::Duration::from_secs(5));
        if !self.command.is_empty() {
            self.server.wait_ready(time::Duration::from_secs(15));
        }

        custom_api::init();
        self.webview.endpoint.set(self.webui_url.clone()).ok();
        self.webview.dev_tools.set(self.dev_tools).ok();
        if self.no_splash {
            // Controller may not exist yet; hide notice reveals WebView when ready.
            self.hide_splash_notice.sender().notice();
        } else {
            // Safety net only — normal hide is mystremio-ui-ready (~2.5s JS deadline).
            let hide_splash_sender = self.hide_splash_notice.sender();
            thread::spawn(move || {
                thread::sleep(time::Duration::from_secs(3));
                hide_splash_sender.notice();
            });
        }

        let player_channel = self.player.channel.borrow();
        let (player_tx, player_rx) = player_channel
            .as_ref()
            .expect("Cannont obtain communication channel for the Player");
        let player_tx = player_tx.clone();
        let player_rx = player_rx.clone();

        let web_channel = self.webview.channel.borrow();
        let (web_tx, web_rx) = web_channel
            .as_ref()
            .expect("Cannont obtain communication channel for the Web UI");
        let web_tx_player = web_tx.clone();
        let web_tx_web = web_tx.clone();
        let web_tx_arg = web_tx.clone();
        let web_tx_upd = web_tx.clone();
        let web_rx = web_rx.clone();

        let (updater_tx, updater_rx) = flume::unbounded::<String>();
        let updater_tx_web = updater_tx.clone();

        let command_clone = self.command.clone();

        let force_update = self.force_update;
        let release_candidate = self.release_candidate;
        let autoupdater_setup_file = self.autoupdater_setup_file.clone();

        if ENABLE_AUTOUPDATER {
            thread::spawn(move || {
                loop {
                    match updater_rx.recv() {
                        Ok(msg) if msg == "check_for_update" => break,
                        Ok(_) => {}
                        Err(_) => return,
                    }
                }

                loop {
                    let current_version = env!("CARGO_PKG_VERSION")
                        .parse()
                        .expect("Should always be valid");

                    let updater =
                        updater::Updater::new(current_version, force_update, release_candidate);
                    match updater.check_for_update() {
                        Ok(Some(update)) => {
                            println!("New version ready to install v{}", update.version);
                            let mut autoupdater_setup_file = autoupdater_setup_file.lock().unwrap();
                            *autoupdater_setup_file = Some(update.file.clone());
                            web_tx_upd.send(RPCResponse::update_available()).ok();
                        }
                        Ok(None) => println!("No new updates found"),
                        Err(e) => eprintln!("Failed to fetch updates: {e}"),
                    }

                    thread::sleep(time::Duration::from_secs(UPDATE_INTERVAL));
                }
            });
        }

        // Single application IPC
        if let Some(mut listener) = self.commands_server.borrow_mut().take() {
            let focus_sender = self.focus_notice.sender();
            thread::spawn(move || loop {
                match listener.accept() {
                    Ok(stream) => {
                        let mut buf = vec![];
                        stream.take(64 * 1024).read_to_end(&mut buf).ok();
                        if let Ok(s) = str::from_utf8(&buf) {
                            focus_sender.notice();
                            // ['open-media', url]
                            web_tx_arg.send(RPCResponse::open_media(s.to_string())).ok();
                            println!("{s}");
                        }
                    }
                    Err(_) => {
                        thread::sleep(time::Duration::from_millis(100));
                    }
                }
            });
        }

        // Read message from player
        thread::spawn(move || {
            while let Ok(msg) = player_rx.recv() {
                if web_tx_player.send(msg).is_err() {
                    break;
                }
            }
        }); // thread

        let toggle_fullscreen_sender = self.toggle_fullscreen_notice.sender();
        let toggle_borderless_sender = self.toggle_borderless_notice.sender();
        let window_chrome_sender = self.window_chrome_notice.sender();
        let webview_background_sender = self.webview_background_notice.sender();
        let toggle_pip_sender = self.toggle_pip_notice.sender();
        let power_action_sender = self.power_action_notice.sender();
        let (pip_response_tx, pip_response_rx) = flume::bounded::<bool>(1);
        custom_api::register_pip_response_sender(pip_response_tx);
        let (ui_scale_tx, ui_scale_rx) = flume::unbounded::<()>();
        custom_api::register_ui_scale_apply_sender(ui_scale_tx);
        let apply_ui_scale_sender = self.apply_ui_scale_notice.sender();
        thread::spawn(move || {
            while ui_scale_rx.recv().is_ok() {
                apply_ui_scale_sender.notice();
            }
        });
        let (power_resume_tx, power_resume_rx) = flume::unbounded::<()>();
        custom_api::register_power_resume_sender(power_resume_tx);
        let power_resume_notice_sender = self.power_resume_notice.sender();
        thread::spawn(move || {
            while power_resume_rx.recv().is_ok() {
                power_resume_notice_sender.notice();
            }
        });
        let quit_sender = self.quit_notice.sender();
        let hide_splash_sender = self.hide_splash_notice.sender();
        let focus_sender = self.focus_notice.sender();
        let autoupdater_setup_mutex = self.autoupdater_setup_file.clone();
        let requested_fullscreen = self.requested_fullscreen.clone();
        let requested_borderless = self.requested_borderless.clone();
        let requested_window_chrome = self.requested_window_chrome.clone();
        let requested_webview_transparent = self.requested_webview_transparent.clone();
        let requested_power = self.requested_power.clone();
        let requested_cache_directory = self.requested_cache_directory.clone();
        let cache_directory_sender = self.cache_directory_notice.sender();
        let requested_mpv_config = self.requested_mpv_config.clone();
        let mpv_config_sender = self.mpv_config_notice.sender();
        // The web UI sends its synced profile scale on every start; only later changes are user choices.
        let mut interface_scale_received = false;
        thread::spawn(move || loop {
            let Ok(raw) = web_rx.recv() else {
                break;
            };

            // Fast-path: only parse as generic Value when the message carries `stremioCustom`.
            let custom = if raw.contains("\"stremioCustom\"") {
                serde_json::from_str::<serde_json::Value>(&raw)
                    .ok()
                    .filter(|value| {
                        value.get("stremioCustom").and_then(|v| v.as_bool()) == Some(true)
                    })
            } else {
                None
            };
            if let Some(value) = custom {
                {
                    if value.get("method").and_then(|method| method.as_str())
                        == Some("toggle-player-pip")
                    {
                        let id = value.get("id").cloned().unwrap_or(serde_json::Value::Null);
                        let _ = pip_response_rx.try_recv();
                        toggle_pip_sender.notice();
                        let active = pip_response_rx
                            .recv_timeout(time::Duration::from_millis(1500))
                            .unwrap_or(false);
                        web_tx_web
                            .send(
                                serde_json::json!({
                                    "stremioCustom": true,
                                    "id": id,
                                    "result": active,
                                })
                                .to_string(),
                            )
                            .ok();
                        continue;
                    }
                    if value.get("method").and_then(|method| method.as_str())
                        == Some("power-action")
                    {
                        let id = value.get("id").cloned().unwrap_or(serde_json::Value::Null);
                        let requested = value
                            .get("params")
                            .and_then(|params| params.get("action"))
                            .and_then(|v| v.as_str())
                            .unwrap_or("");
                        let action = crate::stremio_app::power_actions::parse_actions(requested);
                        let allowed = action.is_some();
                        if let Some(action) = action {
                            *requested_power.lock().unwrap() = Some(action);
                            power_action_sender.notice();
                        }
                        web_tx_web
                            .send(
                                serde_json::json!({
                                    "stremioCustom": true,
                                    "id": id,
                                    "result": allowed,
                                })
                                .to_string(),
                            )
                            .ok();
                        continue;
                    }
                    // HTTP fan-out (ratings, intro submit, AniSkip, layout) must not
                    // block the WebView IPC loop — a hung IntroDB POST used to time out
                    // every other custom-api call, including the submit itself.
                    if value.get("method").and_then(|method| method.as_str())
                        == Some("seek-preview")
                    {
                        custom_api::enqueue_seek_preview(value, web_tx_web.clone());
                        continue;
                    }
                    if value
                        .get("method")
                        .and_then(|method| method.as_str())
                        .is_some_and(custom_api::is_slow_http_method)
                    {
                        custom_api::enqueue_slow_request(value, web_tx_web.clone());
                        continue;
                    }
                    if let Some(response) = custom_api::handle_request(&value) {
                        web_tx_web.send(response).ok();
                    }
                }
                continue;
            }

            if let Some(msg) = serde_json::from_str::<RPCRequest>(&raw).ok() {
                match msg.get_method() {
                    // The handshake. Here we send some useful data to the WEB UI
                    None if msg.is_handshake() => {
                        web_tx_web
                            .send(RPCResponse::get_handshake(mpv_config::path().as_deref()))
                            .ok();
                    }
                    Some("pick-cache-directory") => {
                        if let Some(request) = msg.get_params().and_then(|params| {
                            serde_json::from_value::<CacheDirectoryRequest>(params.clone()).ok()
                        }) {
                            let mut pending = requested_cache_directory.lock().unwrap();
                            let error = if request.server_url != LOCAL_SERVER_URL {
                                Some("The folder picker is only available for the shell's local server")
                            } else if pending.is_some() {
                                Some("A folder picker is already open")
                            } else {
                                None
                            };
                            if let Some(error) = error {
                                web_tx_web
                                    .send(RPCResponse::cache_directory_selected(
                                        request.request_id,
                                        Err(error.to_owned()),
                                    ))
                                    .ok();
                            } else {
                                *pending = Some(request);
                                cache_directory_sender.notice();
                            }
                        }
                    }
                    Some("pick-mpv-config") => {
                        if let Some(request_id) = msg
                            .get_params()
                            .and_then(|params| params.get("requestId"))
                            .and_then(|value| value.as_u64())
                        {
                            let mut pending = requested_mpv_config.lock().unwrap();
                            if pending.is_some() {
                                web_tx_web
                                    .send(RPCResponse::mpv_config_selected(
                                        request_id,
                                        Err("A file picker is already open".to_owned()),
                                    ))
                                    .ok();
                            } else {
                                *pending = Some(request_id);
                                mpv_config_sender.notice();
                            }
                        }
                    }
                    Some("reset-mpv-config") => {
                        if let Some(request_id) = msg
                            .get_params()
                            .and_then(|params| params.get("requestId"))
                            .and_then(|value| value.as_u64())
                        {
                            let result = mpv_config::set("")
                                .map(|_| mpv_config::path())
                                .map_err(|error| error.to_string());
                            web_tx_web
                                .send(RPCResponse::mpv_config_selected(request_id, result))
                                .ok();
                        }
                    }
                    Some("win-set-interface-scale") => {
                        if let Some(scale) = msg
                            .get_params()
                            .and_then(|params| params.get("scale"))
                            .and_then(|value| value.as_u64())
                        {
                            // Keep the per-monitor scale at startup; bind later changes to this monitor.
                            if interface_scale_received {
                                custom_api::set_ui_scale(scale as u32);
                            }
                            interface_scale_received = true;
                        }
                    }
                    Some("win-set-visibility") => {
                        if let Some(fullscreen) = msg
                            .get_params()
                            .and_then(|params| params.get("fullscreen"))
                            .and_then(|value| value.as_bool())
                        {
                            *requested_fullscreen.lock().unwrap() = Some(fullscreen);
                            toggle_fullscreen_sender.notice();
                        }
                    }
                    Some("win-set-borderless") => {
                        if let Some(enabled) = msg
                            .get_params()
                            .and_then(|params| params.get("enabled"))
                            .and_then(|value| value.as_bool())
                        {
                            *requested_borderless.lock().unwrap() = Some(enabled);
                            toggle_borderless_sender.notice();
                        }
                    }
                    Some("win-set-oled") => {
                        let enabled = msg
                            .get_params()
                            .and_then(|params| params.get("enabled"))
                            .and_then(|value| value.as_bool());
                        if let Some(enabled) = enabled {
                            OLED_BLACK.store(enabled, std::sync::atomic::Ordering::Relaxed);
                            *requested_window_chrome.lock().unwrap() = Some("color".to_string());
                            window_chrome_sender.notice();
                        }
                    }
                    Some("win-minimize") => {
                        *requested_window_chrome.lock().unwrap() = Some("min".to_string());
                        window_chrome_sender.notice();
                    }
                    Some("win-maximize") => {
                        *requested_window_chrome.lock().unwrap() = Some("max".to_string());
                        window_chrome_sender.notice();
                    }
                    Some("win-close") => quit_sender.notice(),
                    Some("webview-set-background") => {
                        if let Some(transparent) = msg
                            .get_params()
                            .and_then(|params| params.get("transparent"))
                            .and_then(|value| value.as_bool())
                        {
                            *requested_webview_transparent.lock().unwrap() = Some(transparent);
                            webview_background_sender.notice();
                        }
                    }
                    Some("quit") => quit_sender.notice(),
                    Some("app-ready") => {
                        // Do NOT hide splash here — stock/web can fire this before plugins
                        // load (BAD cold-start). Splash drops on mystremio-ui-ready instead.
                        web_tx_web
                            .send(RPCResponse::visibility_change(true, 1, false))
                            .ok();
                        if ENABLE_AUTOUPDATER {
                            updater_tx_web
                                .send("check_for_update".to_owned())
                                .expect("Failed to send value to updater channel");
                        }

                        let command_ref = command_clone.clone();
                        if !command_ref.is_empty() {
                            web_tx_web.send(RPCResponse::open_media(command_ref)).ok();
                        }
                    }
                    Some("mystremio-ui-ready") => {
                        hide_splash_sender.notice();
                    }
                    Some("app-error") => {
                        hide_splash_sender.notice();
                        if let Some(arg) = msg.get_params() {
                            // TODO: Make this modal dialog
                            eprintln!("Web App Error: {arg}");
                        }
                    }
                    Some("open-external") => {
                        if let Some(arg) = msg.get_params() {
                            // FIXME: THIS IS NOT SAFE BY ANY MEANS
                            // open::that("calc").ok(); does exactly that
                            let arg = arg.as_str().unwrap_or("");
                            let arg_lc = arg.to_lowercase();
                            if arg_lc.starts_with("http://")
                                || arg_lc.starts_with("https://")
                                || arg_lc.starts_with("rtp://")
                                || arg_lc.starts_with("rtps://")
                                || arg_lc.starts_with("ftp://")
                                || arg_lc.starts_with("ipfs://")
                            {
                                open::that(arg).ok();
                            }
                        }
                    }
                    Some("play-external") => {
                        if let Some(arg) = msg.get_params().and_then(|value| value.as_str()) {
                            if let Err(error) = external_player::play(arg) {
                                eprintln!("External player request failed: {error}");
                            }
                        }
                    }
                    Some("win-focus") => {
                        focus_sender.notice();
                    }
                    Some("autoupdater-notif-clicked") => {
                        // We've shown the "Update Available" notification
                        // and the user clicked on "Restart And Update"
                        let autoupdater_setup_file =
                            autoupdater_setup_mutex.lock().unwrap().clone();
                        match autoupdater_setup_file {
                            Some(file_path) => {
                                if start_installer(&file_path) {
                                    quit_sender.notice();
                                }
                            }
                            _ => {
                                println!("Cannot obtain the setup file path");
                            }
                        }
                    }
                    Some("mystremio-update-now") => {
                        // Settings "Update now": check GitHub right away and install
                        // without the updater banner.
                        static UPDATE_IN_FLIGHT: std::sync::atomic::AtomicBool =
                            std::sync::atomic::AtomicBool::new(false);
                        if UPDATE_IN_FLIGHT
                            .compare_exchange(
                                false,
                                true,
                                std::sync::atomic::Ordering::SeqCst,
                                std::sync::atomic::Ordering::SeqCst,
                            )
                            .is_err()
                        {
                            continue;
                        }
                        let web_tx = web_tx_web.clone();
                        let setup_file = autoupdater_setup_mutex.clone();
                        thread::spawn(move || {
                            struct ResetGuard;
                            impl Drop for ResetGuard {
                                fn drop(&mut self) {
                                    UPDATE_IN_FLIGHT
                                        .store(false, std::sync::atomic::Ordering::SeqCst);
                                }
                            }
                            let _guard = ResetGuard;
                            let status = |s: &str| {
                                web_tx.send(RPCResponse::update_status(s)).ok();
                            };
                            let ready = setup_file.lock().unwrap().clone();
                            let file = match ready {
                                Some(file) => Some(file),
                                None => {
                                    let current_version = env!("CARGO_PKG_VERSION")
                                        .parse()
                                        .expect("Should always be valid");
                                    match updater::Updater::new(
                                        current_version,
                                        false,
                                        release_candidate,
                                    )
                                    .check_for_update()
                                    {
                                        Ok(update) => update.map(|update| update.file),
                                        Err(e) => {
                                            eprintln!("Failed to fetch updates: {e}");
                                            status("error");
                                            return;
                                        }
                                    }
                                }
                            };
                            match file {
                                None => status("latest"),
                                Some(file) => {
                                    status("installing");
                                    if start_installer(&file) {
                                        quit_sender.notice();
                                    } else {
                                        status("error");
                                    }
                                }
                            }
                        });
                    }
                    Some(player_command) if player_command.starts_with("mpv-") => {
                        let resp_json = serde_json::to_string(
                            &msg.args.expect("Cannot have method without args"),
                        )
                        .expect("Cannot build response");
                        player_tx.send(resp_json).ok();
                    }
                    Some(unknown) => {
                        eprintln!("Unsupported command {}({:?})", unknown, msg.get_params())
                    }
                    None => {}
                }
            } // parsed shell RPC
        }); // thread
    }
    fn on_min_max(&self, data: &nwg::EventData) {
        let data = data.on_min_max();
        // nwg scales by the system DPI, but per-monitor v2 needs the window's monitor DPI.
        let system_dpi = unsafe { nwg::dpi() };
        let dpi = self.window.handle.hwnd().map_or(system_dpi, |hwnd| unsafe {
            winapi::um::winuser::GetDpiForWindow(hwnd) as i32
        });
        data.set_min_size(
            WINDOW_MIN_WIDTH * dpi / system_dpi,
            WINDOW_MIN_HEIGHT * dpi / system_dpi,
        );
    }
    fn on_paint(&self) {
        // Splash only. Never put_bounds from paint — each put can white-flash WebView2
        // and SPA route paints would re-trigger it on every transition.
        if self.splash_screen.visible() {
            if let Some(hwnd) = self.window.handle.hwnd() {
                self.splash_screen.cover_client(hwnd);
            }
        }
    }
    fn on_resize(&self) {
        if let Some(hwnd) = self.window.handle.hwnd() {
            if self.splash_screen.visible() {
                self.splash_screen.cover_client(hwnd);
                return;
            }
            self.webview.fit_to_window(Some(hwnd));
        }
    }
    /// Fit WebView2 while paint is still locked, then unlock. Gaps never paint white.
    fn finish_chrome_with_webview(&self, hwnd: winapi::shared::windef::HWND) {
        if let Ok(style) = self.saved_window_style.try_borrow() {
            style.set_dark_window_background(hwnd);
        }
        self.webview.force_fit_to_window(Some(hwnd));
        if let Some(controller) = self.webview.controller.get() {
            controller.notify_parent_window_position_changed().ok();
        }
        WindowStyle::finish_chrome_transition(hwnd);
    }
    fn on_window_state_changed(&self) {
        self.save_window_settings();
        self.transmit_window_state_change();
        // Bounds: OnResize. Do not force_fit here — maximize-after-FS would
        // re-put WebView2 bounds over a punched video and flash a dark sheet.
    }
    fn on_window_focus(&self) {
        self.transmit_window_state_change();
        self.transmit_window_visibility_change();
    }
    fn save_window_settings(&self) {
        if self
            .saved_window_style
            .try_borrow()
            .map(|style| style.full_screen)
            .unwrap_or(false)
        {
            return;
        }
        if let Some(hwnd) = self.window.handle.hwnd() {
            if let Err(err) = WindowSettings::save(hwnd) {
                eprintln!("Cannot save window settings: {err}");
            }
        }
    }
    fn on_toggle_fullscreen_notice(&self) {
        if !self.webview.is_background_transparent() {
            self.webview.set_background_transparent(false);
        }
        if let Some(hwnd) = self.window.handle.hwnd() {
            let mut changed = false;
            if let Ok(mut saved_style) = self.saved_window_style.try_borrow_mut() {
                // Coalesce to the latest explicit target. Never toggle on empty notice —
                // a second notice after take() used to invert FS and cancel the click.
                let target = self.requested_fullscreen.lock().unwrap().take();
                if let Some(target) = target {
                    changed = saved_style.set_full_screen(hwnd, target);
                    self.tray.tray_topmost.set_enabled(!saved_style.full_screen);
                    self.tray.tray_topmost.set_checked(
                        (saved_style.ex_style as u32 & WS_EX_TOPMOST) == WS_EX_TOPMOST,
                    );
                }
            }
            if changed {
                self.webview.force_fit_to_window(Some(hwnd));
                if let Some(controller) = self.webview.controller.get() {
                    controller.notify_parent_window_position_changed().ok();
                }
            }
        }
        self.webview.execute_script(
            "requestAnimationFrame(function(){try{window.__stremioCustomRepunchMpvViewport&&window.__stremioCustomRepunchMpvViewport();}catch(e){}});"
        );
        self.transmit_window_visibility_change();
    }

    /**
     * Applies a pending `win-set-borderless` request on the UI thread.
     *
     * Strips or restores window chrome without changing window size so MPV
     * video cannot flash framed borders during player load.
     */
    fn on_toggle_borderless_notice(&self) {
        if !self.webview.is_background_transparent() {
            self.webview.set_background_transparent(false);
        }
        if let Some(hwnd) = self.window.handle.hwnd() {
            let mut paint_locked = false;
            if let Ok(mut saved_style) = self.saved_window_style.try_borrow_mut() {
                if let Some(enabled) = self.requested_borderless.lock().unwrap().take() {
                    paint_locked = saved_style.set_borderless(hwnd, enabled);
                }
            }
            if paint_locked {
                self.finish_chrome_with_webview(hwnd);
            }
        }
        self.webview.execute_script(
            "requestAnimationFrame(function(){try{window.__stremioCustomRepunchMpvViewport&&window.__stremioCustomRepunchMpvViewport();}catch(e){}});"
        );
    }

    /// Applies pending in-app min/max from player nav chrome (borderless has no OS caption).
    fn on_window_chrome_notice(&self) {
        let action = self.requested_window_chrome.lock().unwrap().take();
        let Some(hwnd) = self.window.handle.hwnd() else {
            return;
        };
        if let Ok(style) = self.saved_window_style.try_borrow() {
            match action.as_deref() {
                Some("color") => {
                    style.set_dark_window_background(hwnd);
                    style.set_title_bar_color(hwnd);
                }
                Some("min") => style.minimize_window(hwnd),
                Some("max") => {
                    style.toggle_maximize_window(hwnd);
                    self.webview.force_fit_to_window(Some(hwnd));
                }
                _ => {}
            }
        }
    }

    /// Apply pending WebView2 background opacity on the UI thread.
    fn on_webview_background_notice(&self) {
        if let Some(transparent) = self.requested_webview_transparent.lock().unwrap().take() {
            self.webview.set_background_transparent(transparent);
        }
    }
    fn dismiss_startup_overlays_in_webview(&self) {
        // Splash hide and safety timeout MUST clear boot seal — otherwise a hung
        // bootstrap leaves a permanent black screen that survives tray hide/show.
        self.webview.execute_script(
            r#"try{window.__stremioCustomDismissStartupOverlays&&window.__stremioCustomDismissStartupOverlays();window.__stremioCustomRemoveBootSeal&&window.__stremioCustomRemoveBootSeal();}catch(e){}"#,
        );
    }

    fn wake_webview_after_show(&self) {
        if let Some(hwnd) = self.window.handle.hwnd() {
            self.webview.fit_to_window(Some(hwnd));
        }
        self.webview.set_visible(true);
        // JS resume clears overlays only after bootstrap-ready (not during cold splash).
        self.webview.execute_script(
            r#"try{window.__stremioCustomOnWindowResumed&&window.__stremioCustomOnWindowResumed('shell-show');}catch(e){}"#,
        );
        if let Ok(web_channel) = self.webview.channel.try_borrow() {
            if let Some((web_tx, _)) = web_channel.as_ref() {
                web_tx.send(RPCResponse::window_resumed()).ok();
            }
        }
    }

    fn on_hide_splash_notice(&self) {
        self.splash_screen.hide();
        if let Some(hwnd) = self.window.handle.hwnd() {
            self.webview.fit_to_window(Some(hwnd));
        }
        self.webview.set_visible(true);
        self.dismiss_startup_overlays_in_webview();
        // Re-arm catalog LoadRange after splash hide (retries until Ready / timeout).
        self.webview.execute_script(
            r#"try{window.__stremioCustomNudgeBoardCatalogLoadRange&&window.__stremioCustomNudgeBoardCatalogLoadRange('splash-hide');}catch(e){}"#,
        );
    }
    fn on_cache_directory_notice(&self) {
        let request = self.requested_cache_directory.lock().unwrap().clone();
        let Some(request) = request else { return };
        if let Some(directory) = &request.directory {
            // An unplugged drive must not prevent choosing a different folder.
            self.cache_directory_picker.set_default_folder(directory).ok();
        }
        // Show runs a nested message loop; keep the pending request, but no locks or borrows.
        let result = if self.cache_directory_picker.run(Some(&self.window)) {
            self.cache_directory_picker
                .get_selected_item()
                .map_err(|error| error.to_string())
                .and_then(|path| {
                    path.into_string()
                        .map(Some)
                        .map_err(|_| "The selected folder path is not valid Unicode".to_owned())
                })
        } else {
            Ok(None)
        };
        self.requested_cache_directory.lock().unwrap().take();
        if let Some((web_tx, _)) = self.webview.channel.borrow().as_ref() {
            web_tx
                .send(RPCResponse::cache_directory_selected(request.request_id, result))
                .ok();
        }
    }
    fn on_mpv_config_notice(&self) {
        let request_id = *self.requested_mpv_config.lock().unwrap();
        let Some(request_id) = request_id else { return };
        let directory = mpv_config::path()
            .and_then(|path| Path::new(&path).parent().map(Path::to_path_buf))
            .or_else(|| std::env::var_os("APPDATA").map(|dir| PathBuf::from(dir).join("mpv")));
        if let Some(directory) = directory.as_deref().and_then(Path::to_str) {
            self.mpv_config_picker.set_default_folder(directory).ok();
        }
        let result = if self.mpv_config_picker.run(Some(&self.window)) {
            self.mpv_config_picker
                .get_selected_item()
                .map_err(|error| error.to_string())
                .and_then(|path| {
                    path.into_string()
                        .map_err(|_| "The selected file path is not valid Unicode".to_owned())
                })
                .and_then(|path| {
                    mpv_config::set(&path)
                        .map(|_| Some(path))
                        .map_err(|error| error.to_string())
                })
        } else {
            Ok(mpv_config::path())
        };
        self.requested_mpv_config.lock().unwrap().take();
        if let Some((web_tx, _)) = self.webview.channel.borrow().as_ref() {
            web_tx
                .send(RPCResponse::mpv_config_selected(request_id, result))
                .ok();
        }
    }
    fn on_focus_notice(&self) {
        self.window.set_visible(true);
        if let Some(hwnd) = self.window.handle.hwnd() {
            if let Ok(mut saved_style) = self.saved_window_style.try_borrow_mut() {
                saved_style.set_active(hwnd);
            }
        }
        self.wake_webview_after_show();
    }
    fn on_toggle_pip_notice(&self) {
        let open = self.pip.borrow().is_some();
        let active = if open {
            self.close_pip(false);
            false
        } else {
            self.open_pip()
        };
        custom_api::complete_pip_toggle(active);
    }

    fn on_pip_close_notice(&self) {
        self.close_pip(true);
    }

    fn open_pip(&self) -> bool {
        if self.pip.borrow().is_some() {
            return true;
        }
        let Some(main) = self.window.handle.hwnd() else {
            return false;
        };
        let Some(mpv) = self.player.mpv() else {
            return false;
        };
        let Some(session) = crate::stremio_app::pip::open(main, mpv, self.pip_close_notice.sender())
        else {
            return false;
        };
        *self.pip.borrow_mut() = Some(session);
        true
    }

    fn close_pip(&self, notify_js: bool) {
        let Some(mut session) = self.pip.borrow_mut().take() else {
            return;
        };
        // Unhook before mpv drops its child window, then point the stream back
        // at the main window while that window still exists.
        session.disarm();
        if let Some(hwnd) = self.window.handle.hwnd() {
            self.player.set_video_window(hwnd);
        }
        drop(session);
        if notify_js {
            self.webview.execute_script(
                "try{window.__stremioPipOnClosed&&window.__stremioPipOnClosed()}catch(e){}",
            );
        }
    }
    fn on_apply_ui_scale_notice(&self) {
        if let (Some(hwnd), Some(controller)) =
            (self.window.handle.hwnd(), self.webview.controller.get())
        {
            apply_ui_scale(controller, hwnd);
        }
    }
    fn on_power_action_notice(&self) {
        let action = self
            .requested_power
            .lock()
            .ok()
            .and_then(|mut slot| slot.take());
        let Some(action) = action else {
            return;
        };
        let wants_close = action.split(',').any(|part| part == "close");
        let power = action
            .split(',')
            .find(|part| matches!(*part, "sleep" | "shutdown" | "restart"));
        if let Some(power) = power {
            if power == "sleep" && wants_close {
                // A hidden second copy of this exe is what Defender scores as a dropper.
                self.window.set_visible(false);
                QUIT_AFTER_SLEEP.store(true, Ordering::Relaxed);
            }
            if let Err(err) = crate::stremio_app::power_actions::apply(power) {
                eprintln!("Power action {power} failed: {err}");
            }
        }
        if wants_close {
            self.save_window_settings();
            nwg::stop_thread_dispatch();
        }
    }
    fn on_power_resume_notice(&self) {
        if QUIT_AFTER_SLEEP.load(Ordering::Relaxed) {
            return;
        }
        self.webview.wake_after_resume();
        if let Some(hwnd) = self.window.handle.hwnd() {
            self.webview.fit_to_window(Some(hwnd));
        }
        self.webview.set_visible(true);
        self.player.recover_after_resume();
        self.wake_webview_after_show();
    }
    fn on_streaming_server_ready_notice(&self) {
        if let Ok(web_channel) = self.webview.channel.try_borrow() {
            if let Some((web_tx, _)) = web_channel.as_ref() {
                web_tx.send(RPCResponse::streaming_server_ready()).ok();
            }
        }
        self.webview.execute_script(
            r#"try{window.__stremioCustomOnStreamingServerReady&&window.__stremioCustomOnStreamingServerReady();}catch(e){}"#,
        );
    }
    fn on_toggle_topmost(&self) {
        if let Some(hwnd) = self.window.handle.hwnd() {
            if let Ok(mut saved_style) = self.saved_window_style.try_borrow_mut() {
                saved_style.toggle_topmost(hwnd);
                self.tray
                    .tray_topmost
                    .set_checked((saved_style.ex_style as u32 & WS_EX_TOPMOST) == WS_EX_TOPMOST);
            }
        }
    }
    fn on_show(&self) {
        self.window.set_visible(true);
        if let (Some(hwnd), Ok(mut saved_style)) = (
            self.window.handle.hwnd(),
            self.saved_window_style.try_borrow_mut(),
        ) {
            if saved_style.is_window_minimized(hwnd) {
                self.window.restore();
            }
            saved_style.set_active(hwnd);
        }
        self.tray.tray_show_hide.set_checked(self.window.visible());
        self.wake_webview_after_show();
        self.transmit_window_state_change();
        self.transmit_window_visibility_change();
    }
    fn on_show_hide(&self) {
        if self.window.visible() {
            self.window.set_visible(false);
            self.tray.tray_show_hide.set_checked(self.window.visible());
            self.transmit_window_state_change();
            self.transmit_window_visibility_change();
        } else {
            self.on_show();
        }
    }
    fn on_quit(&self, data: &nwg::EventData) {
        if let nwg::EventData::OnWindowClose(data) = data {
            data.close(false);
        }
        self.save_window_settings();
        self.window.set_visible(false);
        self.tray.tray_show_hide.set_checked(self.window.visible());
        self.transmit_window_visibility_change();
    }
    fn on_exit(&self) {
        self.close_pip(false);
        self.save_window_settings();
        nwg::stop_thread_dispatch();
    }
}
