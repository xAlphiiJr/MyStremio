use crate::stremio_app::constants::SERVER_IPC_KEY;
use crate::stremio_app::custom_api::{
    build_early_storage_restore_script, build_enabled_plugins_refresh_script,
    prepare_webview_user_data_before_environment, request_power_resume, webview_user_data_dir,
};
use crate::stremio_app::ipc;
use native_windows_gui::{self as nwg, PartialUi};
use serde_json::json;
use std::borrow::Cow;
use std::cell::{Cell, OnceCell, RefCell};
use std::collections::VecDeque;
use std::mem;
use std::path::Path;
use std::rc::Rc;
use std::sync::{Arc, Mutex};
use std::thread;
use url::Url;
use urlencoding::decode;
use webview2::Controller;
use winapi::shared::guiddef::GUID;
use winapi::shared::windef::HWND;
use winapi::um::winuser::{
    GetClientRect, RegisterPowerSettingNotification, DEVICE_NOTIFY_WINDOW_HANDLE, VK_F7,
    WM_APPCOMMAND, WM_DISPLAYCHANGE, WM_DPICHANGED, WM_NCCALCSIZE, WM_POWERBROADCAST,
    WM_SETFOCUS,
};

const APPCOMMAND_MEDIA_NEXTTRACK: u32 = 11;
const APPCOMMAND_MEDIA_PREVIOUSTRACK: u32 = 12;
const APPCOMMAND_MEDIA_PLAY_PAUSE: u32 = 14;
const APPCOMMAND_MEDIA_PLAY: u32 = 46;
const APPCOMMAND_MEDIA_PAUSE: u32 = 47;
const PBT_APMRESUMECRITICAL: usize = 6;
const PBT_APMRESUMESUSPEND: usize = 7;
const PBT_APMRESUMEAUTOMATIC: usize = 18;
const PBT_POWERSETTINGCHANGE: usize = 0x8013;
const GUID_CONSOLE_DISPLAY_STATE: GUID = GUID {
    Data1: 0x6fe69556,
    Data2: 0x704a,
    Data3: 0x47a0,
    Data4: [0x8f, 0x24, 0xc2, 0x8d, 0x93, 0x6f, 0xda, 0x47],
};

/// Only the web UI's own origin (scheme, host and port) may navigate the top frame or
/// post to the shell. Any loopback port was trusted before, including the streaming
/// server on 11470, which can serve HTML from a torrent.
fn is_webui_origin(uri: &str, webui_origin: Option<&url::Origin>) -> bool {
    let Ok(url) = Url::parse(uri) else {
        return false;
    };
    webui_origin.is_some_and(|origin| url.origin() == *origin)
}

/// `google.com` must match `google.com` and `www.google.com`, never `evilgoogle.com`.
fn host_is_whitelisted(host: &str) -> bool {
    WHITELISTED_HOSTS
        .iter()
        .any(|allowed| host == *allowed || host.ends_with(&format!(".{allowed}")))
}

fn display_power_turned_on(lparam: isize) -> bool {
    if lparam == 0 {
        return false;
    }
    #[repr(C)]
    struct PowerBroadcastSetting {
        power_setting: GUID,
        data_length: u32,
        data: u8,
    }
    unsafe {
        let setting = &*(lparam as *const PowerBroadcastSetting);
        setting.power_setting.Data1 == GUID_CONSOLE_DISPLAY_STATE.Data1
            && setting.data_length >= 1
            && setting.data == 1
    }
}

use super::constants::{WARNING_URL, WHITELISTED_HOSTS};
use super::ui_scale::apply_ui_scale;

#[derive(Default)]
pub struct WebView {
    pub endpoint: Rc<OnceCell<String>>,
    pub dev_tools: Rc<OnceCell<bool>>,
    pub controller: Rc<OnceCell<Controller>>,
    /// Desired visibility before/while the controller is still creating.
    pub deferred_visible: Rc<Cell<bool>>,
    /// Last applied DefaultBackgroundColor alpha. True means MPV is showing through.
    background_transparent: Cell<bool>,
    /// Last `put_bounds` client rect — skip no-op puts (they white-flash the surface).
    last_bounds: Cell<Option<(i32, i32, i32, i32)>>,
    pub channel: ipc::Channel,
    notice: nwg::Notice,
    compute: RefCell<Option<thread::JoinHandle<()>>>,
    message_queue: Arc<Mutex<VecDeque<String>>>,
}

impl WebView {
    pub fn fit_to_window(&self, hwnd: Option<HWND>) {
        if let Some(hwnd) = hwnd {
            unsafe {
                let mut rect = mem::zeroed();
                GetClientRect(hwnd, &mut rect);
                if let Some(controller) = self.controller.get() {
                    let key = (rect.left, rect.top, rect.right, rect.bottom);
                    if self.last_bounds.get() != Some(key) {
                        controller.put_bounds(rect).ok();
                        self.last_bounds.set(Some(key));
                    }
                    apply_ui_scale(controller, hwnd);
                }
            }
        }
    }

    /// Toggle WebView visibility. Cold start keeps the controller visible under the
    /// native splash (dark bg + splash HWND_TOP); splash hide also calls this idempotently.
    pub fn set_visible(&self, visible: bool) {
        self.deferred_visible.set(visible);
        if let Some(controller) = self.controller.get() {
            controller.put_is_visible(visible).ok();
        }
    }

    /// True after a successful punch-through. Fullscreen resize uses this so it
    /// does not paint a black sheet over a video that is already on screen.
    pub fn is_background_transparent(&self) -> bool {
        self.background_transparent.get()
    }

    /// Opaque dark background for board/boot; transparent for MPV punch-through.
    ///
    /// WebView2 only accepts alpha 0 or 255. Skip no-op puts — each call can
    /// white-flash the compositor even when the color is unchanged.
    pub fn set_background_transparent(&self, transparent: bool) {
        if self.background_transparent.get() == transparent && self.controller.get().is_some() {
            return;
        }
        let Some(controller) = self.controller.get() else {
            return;
        };
        let Ok(controller2) = controller.get_controller2() else {
            return;
        };
        if controller2
            .put_default_background_color(webview2_sys::Color {
                r: 20,
                g: 20,
                b: 20,
                a: if transparent { 0 } else { 255 },
            })
            .is_ok()
        {
            self.background_transparent.set(transparent);
        }
    }

    /// Run JS in the top WebView document (splash dismiss, warm resume wake).
    pub fn execute_script(&self, script: &str) {
        if let Some(controller) = self.controller.get() {
            if let Ok(webview) = controller.get_webview() {
                webview.execute_script(script, |_| Ok(())).ok();
            }
        }
    }

    /// Re-sync WebView2 bounds and compositor after sleep / GPU reset.
    pub fn wake_after_resume(&self) {
        if let Some(controller) = self.controller.get() {
            controller.notify_parent_window_position_changed().ok();
            controller.put_is_visible(true).ok();
        }
    }

    fn resize_to_window_bounds(controller: Option<&Controller>, hwnd: Option<HWND>) {
        if let (Some(controller), Some(hwnd)) = (controller, hwnd) {
            unsafe {
                let mut rect = mem::zeroed();
                GetClientRect(hwnd, &mut rect);
                controller.put_bounds(rect).ok();
                apply_ui_scale(controller, hwnd);
            }
        }
    }

    /// Force bounds re-sync after chrome changes even when the client rect
    /// matched the previous put (caption strip can keep the same outer size
    /// while the WebView child is still one frame behind).
    pub fn force_fit_to_window(&self, hwnd: Option<HWND>) {
        self.last_bounds.set(None);
        self.fit_to_window(hwnd);
    }
}

impl PartialUi for WebView {
    fn build_partial<W: Into<nwg::ControlHandle>>(
        data: &mut Self,
        parent: Option<W>,
    ) -> Result<(), nwg::NwgError> {
        println!("Building WebView");
        let (tx, rx) = flume::unbounded();
        let tx_drag_drop = tx.clone();
        let tx_media = tx.clone();
        let (tx_web, rx_web) = flume::unbounded();
        data.channel = RefCell::new(Some((tx, rx_web)));

        let parent = parent.expect("No parent window").into();

        let hwnd = parent.hwnd().expect("Cannot obtain window handle");
        nwg::Notice::builder()
            .parent(parent)
            .build(&mut data.notice)
            .ok();
        let controller_clone = data.controller.clone();
        let deferred_visible = data.deferred_visible.clone();
        let endpoint = data.endpoint.clone();
        let dev_tools = data.dev_tools.clone();
        let webview_flags = concat!(
            "--autoplay-policy=no-user-gesture-required ",
            "--enable-features=OverlayScrollbar ",
            "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection"
        );
        prepare_webview_user_data_before_environment();
        let user_data_folder = webview_user_data_dir();
        let result = webview2::EnvironmentBuilder::new()
            .with_additional_browser_arguments(webview_flags)
            .with_user_data_folder(&user_data_folder)
            .build(move |env| {
                let env = env.expect("Cannot obtain webview environment");
                env.create_controller(hwnd, move |controller| {
                        let controller = controller.expect("Cannot obtain webview controller");
                        // Community-style: keep WebView visible under the native splash so
                        // Board gets real layout (clientHeight) and CatalogsWithExtra.LoadRange
                        // can run during splash. Flash is blocked by dark DefaultBackgroundColor
                        // + splash HWND_TOP, not by hiding the controller.
                        if let Ok(controller2) = controller.get_controller2() {
                            // Cold-start opaque dark (matches splash). Switch to a:0 only
                            // when MPV punch-through needs it (see set_background_transparent).
                            controller2
                                .put_default_background_color(webview2_sys::Color {
                                    r: 20,
                                    g: 20,
                                    b: 20,
                                    a: 255,
                                })
                                .ok();
                        } else {
                            eprintln!("failed to get interface to controller2");
                        }
                        controller.put_is_visible(true).ok();

                    let webview = controller
                            .get_webview()
                            .expect("Cannot obtain webview from controller");
                    let settings = webview.get_settings().unwrap();
                    settings.put_is_status_bar_enabled(false).ok();
                    settings.put_are_dev_tools_enabled(*dev_tools.get().unwrap()).ok();
                    settings.put_is_zoom_control_enabled(false).ok();
                    settings.put_is_built_in_error_page_enabled(false).ok();
                    settings.put_are_host_objects_allowed(false).ok();
                    settings.put_are_default_script_dialogs_enabled(false).ok();

                    webview
                        .add_script_to_execute_on_document_created(
                            build_early_storage_restore_script().as_str(),
                            |_| Ok(()),
                        )
                        .ok();

                    let early_theme = serde_json::to_string(include_str!(
                        "../../../../../assets-bundle/themes/liquid-glass.theme.css"
                    ))
                    .unwrap_or_else(|_| "\"\"".to_string());
                    webview
                        .add_script_to_execute_on_document_created(
                            &format!(
                                "(function(){{try{{if(window.self!==window.top)return;var s=document.createElement('style');s.id='stremio-custom-active-theme';s.textContent={early_theme};(document.head||document.documentElement).appendChild(s);}}catch(e){{}}}})();"
                            ),
                            |_| Ok(()),
                        )
                        .ok();

                    webview
                        .add_script_to_execute_on_document_created(
                            include_str!("../../../assets/custom_preboot.js"),
                            |_| Ok(()),
                        )
                        .ok();

                    let webui_origin = endpoint
                        .get()
                        .and_then(|endpoint| Url::parse(endpoint).ok())
                        .map(|url| url.origin());
                    let message_origin = webui_origin.clone();
                    webview
                        .add_navigation_starting(move |_webview, event| {
                            let uri = event.get_uri().unwrap_or_default();
                            let blank = uri.is_empty() || uri.starts_with("about:blank");
                            if !blank && !is_webui_origin(&uri, webui_origin.as_ref()) {
                                eprintln!("[MyStremio] blocked navigation to {uri}");
                                event.put_cancel(true).ok();
                            }
                            Ok(())
                        })
                        .ok();

                    // Handle window.open, href, and file drag-drop in one handler.
                    webview.add_new_window_requested(move |_webview, event| {
                        let uri = event.get_uri().unwrap_or_default();
                        let decoded = decode(uri.as_str())
                            .ok()
                            .map(Cow::into_owned)
                            .unwrap_or_else(|| uri.clone());
                        let is_file = uri.starts_with("file:") || Path::new(&decoded).exists();
                        if is_file {
                            tx_drag_drop
                                .send(ipc::RPCResponse::response_message(Some(json!(["dragdrop", [decoded]]))))
                                .ok();
                            event.put_handled(true).ok();
                            return Ok(());
                        }
                        if let Ok(url) = Url::parse(&uri) {
                            let is_whitelisted = matches!(url.scheme(), "http" | "https")
                                && url.host_str().is_some_and(host_is_whitelisted);
                            let final_url = if is_whitelisted {
                                url.to_string()
                            } else {
                                format!("{}{}", WARNING_URL, urlencoding::encode(url.as_ref()))
                            };
                            if let Err(e) = open::that(final_url) {
                                eprintln!("Failed to open URL: {e}");
                            }
                        }
                        event.put_handled(true).ok();
                        Ok(())
                    })?;

                    if let Some(endpoint) = endpoint.get() {
                        if webview
                            .navigate(endpoint.as_str()).is_err() {
                                tx_web.clone().send(ipc::RPCResponse::response_message(Some(json!(["app-error", format!("Cannot load WEB UI at '{}'", &endpoint)])))).ok();
                        };
                    }
                        webview.add_web_message_received(move |_w, msg| {
                            let source = msg.get_source().unwrap_or_default();
                            if !is_webui_origin(&source, message_origin.as_ref()) {
                                eprintln!("[MyStremio] ignored web message from {source}");
                                return Ok(());
                            }
                            let msg = msg.try_get_web_message_as_string()?;
                            tx_web.send(msg).ok();
                            Ok(())
                        }).ok();
                        // ContainsFullScreenElement backup intentionally omitted:
                        // custom JS owns win-set-visibility; a second RPC from that
                        // callback raced with the explicit request and cancelled FS.

                        let controller_zoom = controller_clone.clone();
                        webview
                            .add_navigation_completed(move |_wv, _args| {
                                if let Some(ctrl) = controller_zoom.get() {
                                    apply_ui_scale(ctrl, hwnd);
                                }
                                Ok(())
                            })
                            .ok();

                        webview.add_content_loading(move |wv, _| {
                            if let Err(error) = wv.execute_script(format!(
                                    "window.stremio_server_ipc_key='{}'",
                                    std::env::var(SERVER_IPC_KEY).unwrap_or_default()
                            ).as_str(), |_| Ok(())
                            ) {
                                eprintln!("[MyStremio] cannot inject SERVER_IPC_KEY: {error}");
                            }

                            // Fresh disk snapshot each navigation — DocumentCreated script is stale.
                            wv.execute_script(
                                build_enabled_plugins_refresh_script().as_str(),
                                |_| Ok(()),
                            )
                            .ok();

                            wv.execute_script(r##"
                            try{
                                /* Disable context menus */
                                document.addEventListener('contextmenu', (e) => {
                                    if(!(e.target.tagName == "INPUT" &&
                                    ['text', 'password', 'number', 'week', 'month', 'email'].includes(e.target.type.toLowerCase()))) {
                                        e.stopPropagation();e.preventDefault()
                                    }
                                    })
                            }catch(e){}

                            try{console.log('Shell JS injected');if(window.self === window.top) {
                                (function(){
                                    var webview = window.chrome && window.chrome.webview;
                                    if (!webview || !webview.postMessage) return;
                                    if (!webview.__stremioShellPostWrapped) {
                                        webview.__stremioShellPostWrapped = true;
                                        var nativePost = webview.postMessage.bind(webview);
                                        // Bypass postMessage rewriters for critical shell IPC (plugin reload).
                                        window.__mystremioNativePostMessage = nativePost;
                                        webview.postMessage = function(message) {
                                            try {
                                                document.dispatchEvent(new CustomEvent('stremio-shell-outgoing', { detail: message }));
                                            } catch (e) {}
                                            if (typeof window.__stremioRewriteShellOutgoing === 'function') {
                                                try {
                                                    message = window.__stremioRewriteShellOutgoing(message) || message;
                                                } catch (e) {}
                                            }
                                            return nativePost(message);
                                        };
                                    } else if (typeof window.__mystremioNativePostMessage !== 'function') {
                                        window.__mystremioNativePostMessage = webview.postMessage.bind(webview);
                                    }
                                    if (!webview.__stremioShellIncomingCapture) {
                                        webview.__stremioShellIncomingCapture = true;
                                        webview.addEventListener('message', function(ev) {
                                            if (typeof window.__stremioRewriteShellIncoming !== 'function') return;
                                            try {
                                                var rewritten = window.__stremioRewriteShellIncoming(ev.data);
                                                if (rewritten != null && rewritten !== ev.data) {
                                                    Object.defineProperty(ev, 'data', { configurable: true, writable: true, value: rewritten });
                                                }
                                            } catch (e) {}
                                        }, true);
                                    }
                                    function relayShellSend(message) {
                                        return webview.postMessage(message);
                                    }
                                    window.qt = { webChannelTransport: { send: relayShellSend } };
                                    webview.addEventListener('message', function(ev) {
                                        if (window.qt && window.qt.webChannelTransport) {
                                            window.qt.webChannelTransport.onmessage && window.qt.webChannelTransport.onmessage(ev);
                                        }
                                    });
                                    // External player links (VLC, M3U playlist) are opened by the shell.
                                    document.addEventListener('click', function(event) {
                                        var link = event.target && event.target.closest && event.target.closest('a[href]');
                                        var href = link && link.getAttribute('href');
                                        if (href && (href.startsWith('data:application/octet-stream;charset=utf-8;base64,') || /^vlc:/i.test(href))) {
                                            event.preventDefault();
                                            webview.postMessage(JSON.stringify({ id: 1, args: ['play-external', href] }));
                                        }
                                    }, true);
                                })();
                                }}catch(e){}
                            window.addEventListener("load", function() {
                                try { if (typeof initShellComm === 'function') initShellComm(); } catch(e) {}
                            }, false)
                            
                            "##, |_| Ok(())).ok();

                            for script in [
                                include_str!("../../../assets/custom_startup_guard.js"),
                                include_str!("../../../assets/custom_route_change.js"),
                                include_str!("../../../assets/custom_quick_play.js"),
                                include_str!("../../../assets/custom_bootstrap.js"),
                                include_str!("../../../assets/custom_scroll_restore.js"),
                                include_str!("../../../assets/custom_board_row_nav.js"),
                                include_str!("../../../assets/custom_keyboard_nav.js"),
                                include_str!("../../../assets/custom_player_glass.js"),
                                include_str!("../../../assets/custom_dead_player_nav.js"),
                                include_str!("../../../assets/custom_player_loading.js"),
                                include_str!("../../../assets/custom_liquid_glass_nav.js"),
                                include_str!("../../../assets/custom_deep_link.js"),
                                include_str!("../../../assets/custom_continue_watching_posters.js"),
                                include_str!("../../../assets/custom_continue_watching_play.js"),
                                include_str!("../../../assets/custom_library_folders.js"),
                                include_str!("../../../assets/custom_addon_manager.js"),
                                include_str!("../../../assets/custom_addon_soft_disable.js"),
                                include_str!("../../../assets/custom_metadata_meta_gate.js"),
                                include_str!("../../../assets/custom_discord_presence.js"),
                                include_str!("../../../assets/custom_playback_bootstrap.js"),
                                include_str!("../../../assets/custom_stream_cache.js"),
                                include_str!("../../../assets/custom_playback_api.js"),
                                include_str!("../../../assets/custom_seek_buffer.js"),
                                include_str!("../../../assets/custom_volume_persist.js"),
                                include_str!("../../../assets/custom_track_label_fix.js"),
                                include_str!("../../../assets/custom_search_suggestions.js"),
                            ] {
                                if let Err(error) = wv.execute_script(script, |_| Ok(())) {
                                    eprintln!("[MyStremio] cannot inject module: {error}");
                                }
                            }

                            wv.execute_script(
                                r#"try{if(window.self!==window.top){/* skip iframe post-inject */}else{if(document.readyState!=='loading'&&window.runBootstrapOnce)window.runBootstrapOnce();if(window.__stremioCustomPlayerGlassEnsure)window.__stremioCustomPlayerGlassEnsure();if(window.__stremioCustomPlayerLoadingEnsure)window.__stremioCustomPlayerLoadingEnsure();if(window.__stremioCustomHeroLoadingEnsure)window.__stremioCustomHeroLoadingEnsure();if(window.__stremioCustomPlayerTransparencyEnsure)window.__stremioCustomPlayerTransparencyEnsure();if(window.__stremioCustomPlaybackEnsure)window.__stremioCustomPlaybackEnsure();if(window.__stremioCustomVolumePersistEnsure)window.__stremioCustomVolumePersistEnsure();if(window.__stremioCustomLibraryFoldersEnsure)window.__stremioCustomLibraryFoldersEnsure();if(window.__stremioCustomAddonManagerEnsure)window.__stremioCustomAddonManagerEnsure();if(window.__stremioCustomAddonSoftDisableEnsure)window.__stremioCustomAddonSoftDisableEnsure();if(window.__stremioCustomMetadataMetaGateEnsure)window.__stremioCustomMetadataMetaGateEnsure();}}catch(e){console.error('[StremioCustom] post-inject failed',e);}"#,
                                |_| Ok(()),
                            )
                            .ok();
                            Ok(())
                        }).ok();

                        WebView::resize_to_window_bounds(Some(&controller), Some(hwnd));
                        // Community-style: stay visible under splash so Board LoadRange gets
                        // real layout. Do NOT re-hide via deferred_visible (defaults false).
                        deferred_visible.set(true);
                        controller.put_is_visible(true).ok();
                        controller
                            .move_focus(webview2::MoveFocusReason::Programmatic)
                            .ok();
                        controller.add_accelerator_key_pressed(move |_, e| {
                            // Block F7, Ctrl+F, and Ctrl+G
                            let k = e.get_virtual_key()?;
                            if k == VK_F7 as u32  || k == 70 & 0x7F || k == 71 & 0x7F {
                                e.put_handled(true)
                            } else {
                                Ok(())
                            }
                        })
                        .unwrap();

                        controller_clone
                            .set(controller)
                            .expect("Cannot update the controller");
                        Ok(())
                    })
            });
        if let Err(e) = result {
            nwg::modal_fatal_message(
                parent,
                "Failed to Create WebView2 Environment",
                &format!("{e}"),
            );
        }

        let sender = data.notice.sender();
        let message = data.message_queue.clone();
        *data.compute.borrow_mut() = Some(thread::spawn(move || {
            while let Ok(msg) = rx.recv() {
                match message.lock() {
                    Ok(mut queue) => {
                        queue.push_back(msg);
                        // Always: messages queued before the controller exists are only drained by a later notice.
                        sender.notice();
                    }
                    Err(error) => {
                        eprintln!("[MyStremio] webview message queue lock failed: {error}");
                    }
                }
            }
        }));

        if let Some(hwnd) = parent.hwnd() {
            unsafe {
                RegisterPowerSettingNotification(
                    hwnd as *mut _,
                    &GUID_CONSOLE_DISPLAY_STATE,
                    DEVICE_NOTIFY_WINDOW_HANDLE,
                );
            }
        }

        // handler ids equal or smaller than 0xFFFF are reserved by NWG
        let handler_id = 0x10000;
        let controller_clone = data.controller.clone();
        nwg::bind_raw_event_handler(&parent, handler_id, move |hwnd, msg, w, l| {
            // Fullscreen: client area = whole window, styles untouched (no legacy frame).
            if msg == WM_NCCALCSIZE
                && crate::stremio_app::window_helper::FULL_SCREEN
                    .load(std::sync::atomic::Ordering::Relaxed)
            {
                return Some(0);
            }
            if msg == WM_SETFOCUS {
                controller_clone.get().and_then(|controller| {
                    controller
                        .move_focus(webview2::MoveFocusReason::Programmatic)
                        .ok()
                });
            } else if msg == WM_DPICHANGED || msg == WM_DISPLAYCHANGE {
                if let Some(controller) = controller_clone.get() {
                    apply_ui_scale(controller, hwnd);
                }
            } else if msg == WM_POWERBROADCAST {
                match w as usize {
                    PBT_APMRESUMEAUTOMATIC | PBT_APMRESUMESUSPEND | PBT_APMRESUMECRITICAL => {
                        request_power_resume();
                    }
                    PBT_POWERSETTINGCHANGE => {
                        if display_power_turned_on(l) {
                            request_power_resume();
                        }
                    }
                    _ => {}
                }
            } else if msg == WM_APPCOMMAND {
                let cmd = ((l >> 16) & 0xFFF) as u32;
                let action = match cmd {
                    APPCOMMAND_MEDIA_PLAY_PAUSE
                    | APPCOMMAND_MEDIA_PLAY
                    | APPCOMMAND_MEDIA_PAUSE => Some("play-pause"),
                    APPCOMMAND_MEDIA_NEXTTRACK => Some("next-track"),
                    APPCOMMAND_MEDIA_PREVIOUSTRACK => Some("previous-track"),
                    _ => None,
                };
                if let Some(action) = action {
                    tx_media.send(ipc::RPCResponse::media_key(action)).ok();
                    return Some(1);
                }
            }
            None
        })
        .ok();

        Ok(())
    }
    fn process_event<'a>(
        &self,
        evt: nwg::Event,
        _evt_data: &nwg::EventData,
        handle: nwg::ControlHandle,
    ) {
        use nwg::Event as E;
        if evt == E::OnNotice && handle == self.notice.handle {
            let message_queue = self.message_queue.clone();
            if let Some(controller) = self.controller.get() {
                let Ok(webview) = controller.get_webview() else {
                    eprintln!("[MyStremio] cannot get webview for queued messages");
                    return;
                };
                let Ok(mut message_queue) = message_queue.lock() else {
                    eprintln!("[MyStremio] webview message queue lock failed");
                    return;
                };
                for msg in message_queue.drain(..) {
                    webview.post_web_message_as_string(msg.as_str()).ok();
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{host_is_whitelisted, is_webui_origin};
    use url::Url;

    #[test]
    fn whitelist_matches_whole_domain_labels() {
        assert!(host_is_whitelisted("strem.io"));
        assert!(host_is_whitelisted("www.strem.io"));
        assert!(!host_is_whitelisted("evilstrem.io"));
    }

    #[test]
    fn only_the_webui_origin_is_trusted() {
        let origin = Url::parse("http://127.0.0.1:11475/index.html#/").unwrap().origin();
        assert!(is_webui_origin("http://127.0.0.1:11475/index.html#/board", Some(&origin)));
        assert!(!is_webui_origin("about:blank", Some(&origin)));
        assert!(!is_webui_origin("", Some(&origin)));
        assert!(!is_webui_origin("http://127.0.0.1:11470/hash/0/index.html", Some(&origin)));
        assert!(!is_webui_origin("https://example.com/", Some(&origin)));
        assert!(!is_webui_origin("http://127.0.0.1:11475/", None));
    }
}