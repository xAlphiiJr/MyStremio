//! Sound profiles (night, voices, steady volume, equalizer, direct) as mpv settings.
//! Without a profile nothing is touched: mpv plays the stream as before.

use super::player::run_command;
use libmpv2::Mpv;

/// Marks our filter, so one from the user's mpv config stays in place.
const LABEL: &str = "@mystremio";
const PASSTHROUGH_FORMATS: &str = "ac3,eac3,dts,dts-hd,truehd";
/// The equalizer's five bands (audioProfile.ts names their ranges, SoundEffects.kt has the same edges).
const BANDS: [&str; 5] = [
    "lowshelf=f=100",
    "equalizer=f=200:t=o:w=2",
    "equalizer=f=800:t=o:w=2",
    "equalizer=f=3100:t=o:w=2",
    "highshelf=f=6000",
];
const MAX_GAIN: f64 = 12.0;
/// Keeps the boosted signal from clipping.
const LIMITER: &str = "alimiter=limit=0.95:level=false";

/// Every layout becomes 7.1, so the centre (the voices) can be raised against the rest. mpv mixes the
/// result down to what the speakers have. Stereo has no centre: its middle comes from left and right.
fn centre(others: f64, centre: f64, middle: f64, lfe: f64) -> String {
    let rest: String = ["FL", "FR", "BL", "BR", "SL", "SR"]
        .iter()
        .map(|channel| format!("|{channel}={others}*{channel}"))
        .collect();
    format!("aformat=sample_fmts=fltp:channel_layouts=7.1,pan=7.1|FC={centre}*FC+{middle}*FL+{middle}*FR|LFE={lfe}*LFE{rest}")
}

/// One gain for all channels of a 7.1 signal, led by how loud their mix is: 5.1 spreads a loud scene over
/// channels that are quiet one by one. The middle, where the voices are, counts less (`middle`) than the
/// sides, so music and effects are turned down more than speech.
/// The mix rides along as two extra channels, eight times louder than the rest so that it is always the
/// loudest. Not `sidechaincompress`: it starts its timestamps at 0, which puts the sound seconds off the picture.
fn compressor(threshold_db: f64, ratio: f64, attack: u32, release: u32, makeup_db: f64, middle: f64) -> String {
    let linear = |db: f64| 10f64.powf(db / 20.0);
    let same = "FL=FL|FR=FR|FC=FC|LFE=LFE|BL=BL|BR=BR|SL=SL|SR=SR";
    let middle = 8.0 * middle;
    format!(
        "pan=7.1.2|{same}|TFL={middle}*FL+{middle}*FR+{middle}*FC+3.2*BL+3.2*SL+4*LFE\
        |TFR=6.4*FL-6.4*FR+4*BL-4*BR+4*SL-4*SR,acompressor=threshold={:.4}\
        :ratio={ratio}:attack={attack}:release={release}:makeup={:.3}:knee=4:link=maximum:detection=rms,pan=7.1|{same}",
        8.0 * linear(threshold_db),
        linear(makeup_db),
    )
}

fn equalizer(gains: &[f64]) -> Option<String> {
    let bands: Vec<(&str, f64)> = BANDS
        .iter()
        .copied()
        .zip(gains.iter().copied())
        .filter(|(_, gain)| gain.is_finite() && *gain != 0.0)
        .map(|(band, gain)| (band, gain.clamp(-MAX_GAIN, MAX_GAIN)))
        .collect();
    if bands.is_empty() {
        return None;
    }
    let highest = bands.iter().fold(0.0, |max: f64, (_, gain)| max.max(*gain));
    let filters: String = bands.iter().map(|(band, gain)| format!("{band}:g={gain},")).collect();
    Some(format!("volume={}dB,{filters}{LIMITER}", -highest / 2.0))
}

/// Measured with speech at -27, music at -18, laughter at -16 and explosions at -11 LUFS, as films have them.
fn filter(profile: &str, gains: &[f64]) -> Option<String> {
    match profile {
        // Loud scenes come down to at most 5 dB above the voices (EBU R 128 s4), whispering comes up, voices stay.
        "night" => Some(format!(
            "{},lowshelf=f=90:g=-3,{},alimiter=limit=0.35:level=false",
            centre(0.8, 1.25, 0.2, 0.4),
            compressor(-35.0, 6.0, 50, 500, 8.5, 0.5)
        )),
        "voices" => Some(format!(
            "{},highpass=f=100,equalizer=f=250:t=q:w=0.8:g=-3,equalizer=f=2500:t=q:w=0.7:g=4,{},{LIMITER}",
            centre(0.4, 1.9, 0.55, 0.2),
            compressor(-32.0, 2.5, 60, 400, 3.0, 0.3)
        )),
        // Slow: follows whole scenes, not single words.
        "steady" => Some(format!(
            "aformat=sample_fmts=fltp:channel_layouts=7.1,dynaudnorm=f=300:g=11:p=0.9:m=4:r=0.045:n=1,{},{LIMITER}",
            compressor(-30.0, 3.0, 100, 1000, 3.0, 0.5)
        )),
        "equalizer" => equalizer(gains),
        _ => None,
    }
}

pub struct AudioProfile {
    filter: Option<String>,
    direct: bool,
    /// What the passthrough setting asked for; undecoded sound cannot be filtered, so a filter wins over it.
    passthrough: String,
    /// The user's mpv config may ask for exclusive output itself.
    exclusive_default: bool,
}

impl AudioProfile {
    pub fn new(mpv: &Mpv) -> Self {
        Self {
            filter: None,
            direct: false,
            passthrough: mpv.get_property("audio-spdif").unwrap_or_default(),
            exclusive_default: mpv.get_property("audio-exclusive").unwrap_or(false),
        }
    }

    pub fn set_passthrough(&mut self, mpv: &Mpv, formats: String) {
        self.passthrough = formats;
        self.apply_passthrough(mpv);
    }

    pub fn set(&mut self, mpv: &Mpv, profile: &str, gains: &[f64]) {
        let filter = filter(profile, gains);
        let direct = profile == "direct";
        if filter == self.filter && direct == self.direct {
            return;
        }
        let before = std::mem::replace(&mut self.filter, filter);
        // mpv switches a filter off for good when undecoded sound reaches it: take it out first, add it last.
        if before.is_some() && self.filter.is_none() {
            run(mpv, &["af", "remove", LABEL]);
        }
        if direct != self.direct {
            self.direct = direct;
            let exclusive = direct || self.exclusive_default;
            if let Err(error) = mpv.set_property("audio-exclusive", exclusive) {
                eprintln!("cannot set audio-exclusive: '{error:#}'");
            }
        }
        self.apply_passthrough(mpv);
        if let Some(filter) = &self.filter {
            if before.as_ref() != Some(filter) {
                run(mpv, &["af", "add", &format!("{LABEL}:lavfi=[{filter}]")]);
            }
        }
    }

    fn apply_passthrough(&self, mpv: &Mpv) {
        let wanted = match (&self.filter, self.direct) {
            (Some(_), _) => "",
            (None, true) => PASSTHROUGH_FORMATS,
            (None, false) => &self.passthrough,
        };
        if mpv.get_property::<String>("audio-spdif").as_deref() == Ok(wanted) {
            return;
        }
        if let Err(error) = mpv.set_property("audio-spdif", wanted) {
            eprintln!("cannot set audio-spdif: '{error:#}'");
        }
        // mpv only reads the list when it opens the decoder: open the running track again.
        let playing = mpv.get_property::<String>("audio-codec-name").is_ok();
        if let (true, Ok(track)) = (playing, mpv.get_property::<i64>("aid")) {
            let _ = mpv.set_property("aid", "no");
            let _ = mpv.set_property("aid", track);
        }
    }
}

fn run(mpv: &Mpv, args: &[&str]) {
    if let Err(error) = run_command(mpv, args.iter().map(|arg| arg.to_string()).collect()) {
        eprintln!("cannot change the sound profile: '{error}'");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn player() -> Mpv {
        Mpv::with_initializer(|init| {
            init.set_property("vo", "null")?;
            init.set_property("ao", "null")
        })
        .unwrap()
    }

    #[test]
    fn profiles_replace_only_our_filter_and_hold_back_passthrough() {
        let mpv = player();
        run(&mpv, &["af", "add", "@user:lavfi=[volume=1]"]);
        let mut sound = AudioProfile::new(&mpv);
        let filters = || mpv.get_property::<String>("af").unwrap();
        let passthrough = || mpv.get_property::<String>("audio-spdif").unwrap();
        let before = filters();

        sound.set_passthrough(&mpv, "ac3".to_string());
        assert_eq!(passthrough(), "ac3");
        for profile in ["night", "voices", "steady"] {
            sound.set(&mpv, profile, &[]);
            assert_eq!(filters().matches(LABEL).count(), 1, "{profile}");
            assert_eq!(passthrough(), "", "{profile}");
        }
        // The web player sends the setting again with every video.
        sound.set_passthrough(&mpv, "ac3,dts".to_string());
        assert_eq!(passthrough(), "");
        sound.set(&mpv, "direct", &[]);
        assert_eq!((filters(), passthrough().as_str()), (before.clone(), PASSTHROUGH_FORMATS));
        assert!(mpv.get_property::<bool>("audio-exclusive").unwrap());
        sound.set(&mpv, "original", &[]);
        assert_eq!((filters(), passthrough().as_str()), (before, "ac3,dts"));
        assert!(!mpv.get_property::<bool>("audio-exclusive").unwrap());
    }

    /// A filter that starts its own clock puts the sound seconds off the picture.
    #[test]
    fn a_switch_keeps_the_sound_position() {
        let mpv = player();
        run(&mpv, &["loadfile", "av://lavfi:sine=duration=60"]);
        let wait = |seconds| std::thread::sleep(std::time::Duration::from_secs_f64(seconds));
        let position = || mpv.get_property::<f64>("audio-pts").unwrap_or(-1.0);
        wait(2.0);
        let mut sound = AudioProfile::new(&mpv);
        for profile in ["night", "voices", "steady", "equalizer"] {
            let before = position();
            assert!(before > 1.0, "{}: {}", profile, before);
            sound.set(&mpv, profile, &[4.0]);
            wait(0.5);
            let moved = position() - before;
            assert!(moved > 0.0, "{}: {}", profile, moved);
        }
    }

    #[test]
    fn equalizer_uses_only_moved_bands() {
        assert_eq!(filter("equalizer", &[0.0; 5]), None);
        assert_eq!(filter("equalizer", &[]), None);
        assert_eq!(
            filter("equalizer", &[4.0, 0.0, f64::NAN, -99.0]).unwrap(),
            format!("volume=-2dB,lowshelf=f=100:g=4,equalizer=f=3100:t=o:w=2:g=-12,{LIMITER}")
        );
    }
}
