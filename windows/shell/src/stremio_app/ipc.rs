use serde::{Deserialize, Serialize};
use serde_json::{self, json};
use std::cell::RefCell;

const VERSION: &str = env!("CARGO_PKG_VERSION");

pub type Channel = RefCell<Option<(flume::Sender<String>, flume::Receiver<String>)>>;

/// The local streaming server the shell starts; the web UI compares it to its selected server.
pub const LOCAL_SERVER_URL: &str = "http://127.0.0.1:11470/";

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CacheDirectoryRequest {
    pub request_id: u64,
    pub server_url: String,
    pub directory: Option<String>,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct RPCRequest {
    pub id: u64,
    pub args: Option<Vec<serde_json::Value>>,
}

impl RPCRequest {
    pub fn is_handshake(&self) -> bool {
        self.id == 0
    }
    pub fn get_method(&self) -> Option<&str> {
        self.args
            .as_ref()
            .and_then(|args| args.first())
            .and_then(|arg| arg.as_str())
    }
    pub fn get_params(&self) -> Option<&serde_json::Value> {
        self.args
            .as_ref()
            .and_then(|args| if args.len() > 1 { Some(&args[1]) } else { None })
    }
}
#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct RPCResponseDataTransport {
    pub properties: Vec<Vec<String>>,
    pub signals: Vec<String>,
    pub methods: Vec<Vec<String>>,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct RPCResponseData {
    pub transport: RPCResponseDataTransport,
}

#[derive(Default, Serialize, Deserialize, Debug, Clone)]
pub struct RPCResponse {
    pub id: u64,
    pub object: String,
    #[serde(rename = "type")]
    pub response_type: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<RPCResponseData>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub args: Option<serde_json::Value>,
}

impl RPCResponse {
    pub fn get_handshake(mpv_config: Option<&str>) -> String {
        let property = |name: &str, value: &str| {
            vec![String::new(), name.to_string(), String::new(), value.to_string()]
        };
        let resp = RPCResponse {
            id: 0,
            object: "transport".to_string(),
            response_type: 3,
            data: Some(RPCResponseData {
                transport: RPCResponseDataTransport {
                    properties: vec![
                        vec![],
                        property("shellVersion", VERSION),
                        property("streamingServerUrl", LOCAL_SERVER_URL),
                        property("cacheDirectoryPicker", "true"),
                        property("nativeInterfaceScale", "true"),
                        property("nativeAssSubtitles", "true"),
                        property("audioPassthrough", "true"),
                        property("audioProfiles", "true"),
                        property("downloads", "true"),
                        property("mpvConfig", mpv_config.unwrap_or_default()),
                    ],
                    signals: vec![],
                    methods: vec![vec!["onEvent".to_string(), "".to_string()]],
                },
            }),
            ..Default::default()
        };
        serde_json::to_string(&resp).expect("Cannot build response")
    }
    pub fn response_message(msg: Option<serde_json::Value>) -> String {
        let resp = RPCResponse {
            id: 1,
            object: "transport".to_string(),
            response_type: 1,
            args: msg,
            ..Default::default()
        };
        serde_json::to_string(&resp).expect("Cannot build response")
    }
    pub fn visibility_change(visible: bool, visibility: u32, is_full_screen: bool) -> String {
        Self::response_message(Some(json!(["win-visibility-changed" ,{
            "visible": visible,
            "visibility": visibility,
            "isFullscreen": is_full_screen
        }])))
    }
    pub fn state_change(state: u32) -> String {
        Self::response_message(Some(json!(["win-state-changed" ,{
            "state": state,
        }])))
    }
    pub fn open_media(url: String) -> String {
        Self::response_message(Some(json!(["open-media", url])))
    }
    pub fn update_available() -> String {
        Self::response_message(Some(json!(["autoupdater-show-notif"])))
    }
    pub fn update_status(status: &str) -> String {
        Self::response_message(Some(json!(["mystremio-update-status", status])))
    }
    pub fn media_key(action: &str) -> String {
        Self::response_message(Some(json!(["media-key", action])))
    }
    pub fn window_resumed() -> String {
        Self::response_message(Some(json!(["mystremio-window-resumed"])))
    }
    pub fn streaming_server_ready() -> String {
        Self::response_message(Some(json!(["mystremio-streaming-server-ready"])))
    }
    pub fn cache_directory_selected(
        request_id: u64,
        result: Result<Option<String>, String>,
    ) -> String {
        Self::path_selected("cache-directory-selected", request_id, result)
    }
    pub fn mpv_config_selected(request_id: u64, result: Result<Option<String>, String>) -> String {
        Self::path_selected("mpv-config-selected", request_id, result)
    }
    fn path_selected(
        event: &str,
        request_id: u64,
        result: Result<Option<String>, String>,
    ) -> String {
        let (path, error) = match result {
            Ok(path) => (path, None),
            Err(error) => (None, Some(error)),
        };
        Self::response_message(Some(json!([event, {
            "requestId": request_id,
            "path": path,
            "error": error,
        }])))
    }
}
