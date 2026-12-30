use core::convert::TryFrom;
use libmpv2::{events::PropertyData, mpv_end_file_reason, EndFileReason};
use parse_display::{Display, FromStr};
use serde::{Deserialize, Serialize};
use std::fmt;

// Responses
const JSON_RESPONSES: [&str; 4] = ["track-list", "video-params", "metadata", "chapter-list"];

#[derive(Serialize, Deserialize, Debug, Clone, Eq, PartialEq)]
pub struct PlayerProprChange {
    name: String,
    data: serde_json::Value,
}
impl PlayerProprChange {
    fn value_from_format(data: PropertyData, as_json: bool) -> serde_json::Value {
        match data {
            PropertyData::Flag(d) => serde_json::Value::Bool(d),
            // Not finite, broken or unsupported values become null: a panic here ends the event thread.
            PropertyData::Int64(d) => serde_json::Value::from(d as f64),
            PropertyData::Double(d) => serde_json::Value::from(d),
            PropertyData::OsdStr(s) => serde_json::Value::String(s.to_string()),
            PropertyData::Str(s) => {
                if as_json {
                    serde_json::from_str(s).unwrap_or(serde_json::Value::Null)
                } else {
                    serde_json::Value::String(s.to_string())
                }
            }
            PropertyData::Node(_) => serde_json::Value::Null,
        }
    }
    pub fn from_name_value(name: String, value: PropertyData) -> Self {
        let is_json = JSON_RESPONSES.contains(&name.as_str());
        Self {
            name,
            data: Self::value_from_format(value, is_json),
        }
    }
}

#[derive(Serialize, Deserialize, Debug, Clone, Eq, PartialEq)]
struct PlayerEndedError {
    message: String,
    critical: bool,
}
#[derive(Serialize, Deserialize, Debug, Clone, Eq, PartialEq)]
pub struct PlayerEnded {
    reason: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<PlayerEndedError>,
}
impl PlayerEnded {
    fn string_from_end_reason(data: EndFileReason) -> String {
        // Distinguishes natural EOF from loadfile/stop so ShellVideo does not
        // treat next-episode transitions as ended (upstream shell-ng PR #79).
        match data {
            mpv_end_file_reason::Eof => "eof".to_string(),
            mpv_end_file_reason::Stop => "stop".to_string(),
            mpv_end_file_reason::Redirect => "redirect".to_string(),
            mpv_end_file_reason::Error => "error".to_string(),
            mpv_end_file_reason::Quit => "quit".to_string(),
            _ => "other".to_string(),
        }
    }
    pub fn from_end_reason(data: EndFileReason) -> Self {
        Self {
            reason: Self::string_from_end_reason(data),
            error: if data == mpv_end_file_reason::Error {
                Some(PlayerEndedError {
                    message: "Unknown error".to_string(),
                    critical: false,
                })
            } else {
                None
            },
        }
    }
}

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct PlayerError {
    pub error: String,
}
#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(untagged)]
pub enum PlayerEvent {
    PropChange(PlayerProprChange),
    End(PlayerEnded),
    Error(PlayerError),
}

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct PlayerResponse<'a>(pub &'a str, pub PlayerEvent);
impl PlayerResponse<'_> {
    pub fn to_value(&self) -> Option<serde_json::Value> {
        serde_json::to_value(self).ok()
    }
}

// Player incoming messages from the web UI
/*
Message general case - ["function-name", ["arguments", ...]]
The function could be either mpv-observe-prop, mpv-set-prop or mpv-command.

["mpv-observe-prop", "prop-name"]
["mpv-set-prop", ["prop-name", prop-val]]
["mpv-command", ["command-name"<, "arguments">]]

All the function and property names are in kebab-case.

MPV requires type for any prop-name when observing or setting it's value.
The type for setting is not always the same as the type for observing the prop.

"mpv-observe-prop" function is the only one that accepts single string
instead of array of arguments

"mpv-command" function always takes an array even if the command doesn't
have any arguments. For example this are the commands we support:

["mpv-command", ["loadfile", "file name"]]
["mpv-command", ["stop"]]

["mpv-set-audio-profile", ["equalizer", [band gains in dB]]]
*/
macro_rules! stringable {
    ($t:ident) => {
        impl From<$t> for String {
            fn from(s: $t) -> Self {
                s.to_string()
            }
        }
        impl TryFrom<String> for $t {
            type Error = parse_display::ParseError;
            fn try_from(s: String) -> Result<Self, Self::Error> {
                s.parse()
            }
        }
    };
}

#[allow(clippy::enum_variant_names)]
#[derive(Display, FromStr, Serialize, Deserialize, Debug, Clone, Eq, PartialEq)]
#[serde(try_from = "String", into = "String")]
#[display(style = "kebab-case")]
pub enum InMsgFn {
    MpvSetProp,
    MpvCommand,
    MpvObserveProp,
    MpvSetAudioProfile,
}
stringable!(InMsgFn);
// Bool
#[derive(Display, FromStr, Serialize, Deserialize, Debug, Clone, Eq, PartialEq)]
#[serde(try_from = "String", into = "String")]
#[display(style = "kebab-case")]
pub enum BoolProp {
    Pause,
    Mute,
    PausedForCache,
    Seeking,
    EofReached,
    Keepaspect,
    SubBold,
}
stringable!(BoolProp);
// Int
#[derive(Display, FromStr, Serialize, Deserialize, Debug, Clone, Eq, PartialEq)]
#[serde(try_from = "String", into = "String")]
#[display(style = "kebab-case")]
pub enum IntProp {
    Aid,
    Vid,
    Sid,
    CacheSecs,
    DemuxerReadaheadSecs,
    CacheSpeed,
    FileSize,
}
stringable!(IntProp);
// Fp
#[derive(Display, FromStr, Serialize, Deserialize, Debug, Clone, Eq, PartialEq)]
#[serde(try_from = "String", into = "String")]
#[display(style = "kebab-case")]
pub enum FpProp {
    AudioDelay,
    TimePos,
    Volume,
    Brightness,
    Contrast,
    Gamma,
    Saturation,
    Duration,
    SubDelay,
    SubScale,
    CacheBufferingState,
    DemuxerCacheTime,
    SubPos,
    Speed,
    Panscan,
}
stringable!(FpProp);
// Str
#[derive(Display, FromStr, Serialize, Deserialize, Debug, Clone, Eq, PartialEq)]
#[serde(try_from = "String", into = "String")]
#[display(style = "kebab-case")]
pub enum StrProp {
    AudioSpdif,
    ChapterList,
    DemuxerMaxBytes,
    FfmpegVersion,
    ForceMediaTitle,
    GlslShaderOpts,
    GlslShaders,
    Hwdec,
    InputDefaultBindings,
    InputVoKeyboard,
    Metadata,
    MpvVersion,
    Osc,
    Path,
    SubAssOverride,
    SubBackColor,
    SubBorderColor,
    SubColor,
    TrackList,
    Vf,
    VideoParams,
    Vo,
}
stringable!(StrProp);

// Any
#[derive(Serialize, Deserialize, Debug, Clone, Eq, PartialEq)]
#[serde(untagged)]
pub enum PropKey {
    Bool(BoolProp),
    Int(IntProp),
    Fp(FpProp),
    Str(StrProp),
}
impl fmt::Display for PropKey {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        match self {
            Self::Bool(v) => write!(f, "{v}"),
            Self::Int(v) => write!(f, "{v}"),
            Self::Fp(v) => write!(f, "{v}"),
            Self::Str(v) => write!(f, "{v}"),
        }
    }
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(untagged)]
pub enum PropVal {
    Bool(bool),
    Str(String),
    Num(f64),
}

#[derive(Display, FromStr, Serialize, Deserialize, Debug, Clone, Eq, PartialEq)]
#[serde(try_from = "String", into = "String")]
#[display(style = "kebab-case")]
#[serde(untagged)]
pub enum MpvCmd {
    Loadfile,
    Stop,
    Seek,
    SubAdd,
    SubRemove,
}
stringable!(MpvCmd);

#[derive(Serialize, Deserialize, Debug, Clone, Eq, PartialEq)]
#[serde(untagged)]
pub enum CmdVal {
    Single((MpvCmd,)),
    Double(MpvCmd, String),
    Tripple(MpvCmd, String, String),
    Quadruple(MpvCmd, String, String, String),
    Quintuple(MpvCmd, String, String, String, String),
}
impl From<CmdVal> for Vec<String> {
    fn from(cmd: CmdVal) -> Vec<String> {
        match cmd {
            CmdVal::Single(cmd) => vec![cmd.0.to_string()],
            CmdVal::Double(cmd, arg) => vec![cmd.to_string(), arg],
            CmdVal::Tripple(cmd, arg1, arg2) => vec![cmd.to_string(), arg1, arg2],
            CmdVal::Quadruple(cmd, arg1, arg2, arg3) => vec![cmd.to_string(), arg1, arg2, arg3],
            CmdVal::Quintuple(cmd, arg1, arg2, arg3, arg4) => {
                vec![cmd.to_string(), arg1, arg2, arg3, arg4]
            }
        }
    }
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(untagged)]
pub enum InMsgArgs {
    StProp(PropKey, PropVal),
    Cmd(CmdVal),
    ObProp(PropKey),
    /// Sound profile and the gains (dB) of the equalizer bands.
    AudioProfile(String, Vec<f64>),
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct InMsg(pub InMsgFn, pub InMsgArgs);
