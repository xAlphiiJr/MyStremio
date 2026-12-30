use crate::stremio_app::stremio_player::communication::{
    BoolProp, CmdVal, FpProp, InMsg, InMsgArgs, InMsgFn, MpvCmd, PlayerEnded, PlayerProprChange,
    PropKey, PropVal, StrProp,
};
use libmpv2::{events::PropertyData, mpv_end_file_reason};

use serde_test::{assert_tokens, Token};

#[test]
fn propr_change_tokens() {
    let prop = "test-prop";
    let tokens: [Token; 6] = [
        Token::Struct {
            name: "PlayerProprChange",
            len: 2,
        },
        Token::Str("name"),
        Token::None,
        Token::Str("data"),
        Token::None,
        Token::StructEnd,
    ];

    fn tokens_by_type(tokens: &[Token; 6], name: &'static str, val: PropertyData, token: Token) {
        let mut typed_tokens = tokens.clone();
        typed_tokens[2] = Token::Str(name);
        typed_tokens[4] = token;
        assert_tokens(
            &PlayerProprChange::from_name_value(name.to_string(), val),
            &typed_tokens,
        );
    }
    tokens_by_type(&tokens, prop, PropertyData::Flag(true), Token::Bool(true));
    tokens_by_type(&tokens, prop, PropertyData::Int64(1), Token::F64(1.0));
    tokens_by_type(&tokens, prop, PropertyData::Double(1.0), Token::F64(1.0));
    tokens_by_type(&tokens, prop, PropertyData::OsdStr("ok"), Token::Str("ok"));
    tokens_by_type(&tokens, prop, PropertyData::Str("ok"), Token::Str("ok"));

    // JSON response
    tokens_by_type(
        &tokens,
        "track-list",
        PropertyData::Str(r#""ok""#),
        Token::Str("ok"),
    );
    tokens_by_type(
        &tokens,
        "video-params",
        PropertyData::Str(r#""ok""#),
        Token::Str("ok"),
    );
    tokens_by_type(
        &tokens,
        "metadata",
        PropertyData::Str(r#""ok""#),
        Token::Str("ok"),
    );
    tokens_by_type(
        &tokens,
        "chapter-list",
        PropertyData::Str(r#""ok""#),
        Token::Str("ok"),
    );
}

#[test]
fn broken_property_values_become_null() {
    for (name, value) in [
        ("duration", PropertyData::Double(f64::NAN)),
        ("duration", PropertyData::Double(f64::INFINITY)),
        ("metadata", PropertyData::Str("{broken")),
    ] {
        let change = PlayerProprChange::from_name_value(name.to_string(), value);
        assert_eq!(
            serde_json::to_value(change).unwrap(),
            serde_json::json!({ "name": name, "data": null })
        );
    }
}

#[test]
fn ended_tokens() {
    let error_tokens: [Token; 12] = [
        Token::Struct {
            name: "PlayerEnded",
            len: 2,
        },
        Token::Str("reason"),
        Token::Str("error"),
        Token::Str("error"),
        Token::Some,
        Token::Struct {
            name: "PlayerEndedError",
            len: 2,
        },
        Token::Str("message"),
        Token::Str("Unknown error"),
        Token::Str("critical"),
        Token::Bool(false),
        Token::StructEnd,
        Token::StructEnd,
    ];
    let reason_only = |reason: &'static str| -> [Token; 4] {
        [
            Token::Struct {
                name: "PlayerEnded",
                len: 1,
            },
            Token::Str("reason"),
            Token::Str(reason),
            Token::StructEnd,
        ]
    };
    assert_tokens(
        &PlayerEnded::from_end_reason(mpv_end_file_reason::Error),
        &error_tokens,
    );
    assert_tokens(
        &PlayerEnded::from_end_reason(mpv_end_file_reason::Quit),
        &reason_only("quit"),
    );
    assert_tokens(
        &PlayerEnded::from_end_reason(mpv_end_file_reason::Eof),
        &reason_only("eof"),
    );
    assert_tokens(
        &PlayerEnded::from_end_reason(mpv_end_file_reason::Stop),
        &reason_only("stop"),
    );
    assert_tokens(
        &PlayerEnded::from_end_reason(mpv_end_file_reason::Redirect),
        &reason_only("redirect"),
    );
}

#[test]
fn ob_propr_tokens() {
    assert_tokens(
        &InMsg(
            InMsgFn::MpvObserveProp,
            InMsgArgs::ObProp(PropKey::Bool(BoolProp::Pause)),
        ),
        &[
            Token::TupleStruct {
                name: "InMsg",
                len: 2,
            },
            Token::Str("mpv-observe-prop"),
            Token::Str("pause"),
            Token::TupleStructEnd,
        ],
    );
}

#[test]
fn set_propr_tokens() {
    assert_tokens(
        &InMsg(
            InMsgFn::MpvSetProp,
            InMsgArgs::StProp(PropKey::Bool(BoolProp::Pause), PropVal::Bool(true)),
        ),
        &[
            Token::TupleStruct {
                name: "InMsg",
                len: 2,
            },
            Token::Str("mpv-set-prop"),
            Token::Tuple { len: 2 },
            Token::Str("pause"),
            Token::Bool(true),
            Token::TupleEnd,
            Token::TupleStructEnd,
        ],
    );
}

#[test]
fn set_glsl_shader_opts_tokens() {
    assert_tokens(
        &InMsg(
            InMsgFn::MpvSetProp,
            InMsgArgs::StProp(
                PropKey::Str(StrProp::GlslShaderOpts),
                PropVal::Str("mystremio-dim/mystremio_dim=0.5".to_string()),
            ),
        ),
        &[
            Token::TupleStruct {
                name: "InMsg",
                len: 2,
            },
            Token::Str("mpv-set-prop"),
            Token::Tuple { len: 2 },
            Token::Str("glsl-shader-opts"),
            Token::Str("mystremio-dim/mystremio_dim=0.5"),
            Token::TupleEnd,
            Token::TupleStructEnd,
        ],
    );
}

#[test]
fn command_stop_tokens() {
    assert_tokens(
        &InMsg(
            InMsgFn::MpvCommand,
            InMsgArgs::Cmd(CmdVal::Single((MpvCmd::Stop,))),
        ),
        &[
            Token::TupleStruct {
                name: "InMsg",
                len: 2,
            },
            Token::Str("mpv-command"),
            Token::Tuple { len: 1 },
            Token::Str("stop"),
            Token::TupleEnd,
            Token::TupleStructEnd,
        ],
    );
}

#[test]
fn command_loadfile_tokens() {
    assert_tokens(
        &InMsg(
            InMsgFn::MpvCommand,
            InMsgArgs::Cmd(CmdVal::Double(MpvCmd::Loadfile, "some_file".to_string())),
        ),
        &[
            Token::TupleStruct {
                name: "InMsg",
                len: 2,
            },
            Token::Str("mpv-command"),
            Token::Tuple { len: 2 },
            Token::Str("loadfile"),
            Token::Str("some_file"),
            Token::TupleEnd,
            Token::TupleStructEnd,
        ],
    );
}

#[test]
fn audio_profile_message_parses() {
    for profile in ["night", "original"] {
        assert_eq!(
            serde_json::from_str::<InMsg>(&format!(r#"["mpv-set-audio-profile",["{profile}",[0,-3,4.5]]]"#)).unwrap(),
            InMsg(
                InMsgFn::MpvSetAudioProfile,
                InMsgArgs::AudioProfile(profile.to_string(), vec![0.0, -3.0, 4.5])
            )
        );
    }
}

// Messages stremio-video 0.1.1 sends to the shell.
#[test]
fn web_ui_5_2_messages_parse() {
    let parse = |json: &str| serde_json::from_str::<InMsg>(json).unwrap();
    assert_eq!(
        parse(r#"["mpv-set-prop",["sub-bold",true]]"#),
        InMsg(
            InMsgFn::MpvSetProp,
            InMsgArgs::StProp(PropKey::Bool(BoolProp::SubBold), PropVal::Bool(true))
        )
    );
    for (json, prop) in [
        (r#"["mpv-set-prop",["audio-spdif","ac3,dts"]]"#, StrProp::AudioSpdif),
        (r#"["mpv-set-prop",["force-media-title","x"]]"#, StrProp::ForceMediaTitle),
        (r#"["mpv-set-prop",["input-default-bindings","no"]]"#, StrProp::InputDefaultBindings),
    ] {
        assert!(matches!(parse(json), InMsg(InMsgFn::MpvSetProp, InMsgArgs::StProp(PropKey::Str(p), _)) if p == prop));
    }
    assert!(matches!(
        parse(r#"["mpv-command",["sub-add","http://127.0.0.1:11470/s.ass","auto","Track","eng"]]"#),
        InMsg(InMsgFn::MpvCommand, InMsgArgs::Cmd(CmdVal::Quintuple(MpvCmd::SubAdd, ..)))
    ));
    assert!(matches!(
        parse(r#"["mpv-command",["sub-remove","3"]]"#),
        InMsg(InMsgFn::MpvCommand, InMsgArgs::Cmd(CmdVal::Double(MpvCmd::SubRemove, _)))
    ));
    assert_eq!(
        parse(r#"["mpv-set-prop",["audio-delay",-0.3]]"#),
        InMsg(
            InMsgFn::MpvSetProp,
            InMsgArgs::StProp(PropKey::Fp(FpProp::AudioDelay), PropVal::Num(-0.3))
        )
    );
    assert_eq!(
        parse(r#"["mpv-observe-prop","audio-delay"]"#),
        InMsg(InMsgFn::MpvObserveProp, InMsgArgs::ObProp(PropKey::Fp(FpProp::AudioDelay)))
    );
}
