//! Pictures that an agent asks for. The app that has the folder open takes them, apart from what it shows.
//!
//! ```text
//! asks/<name>.json      what somebody wants to see
//! asks/<name>.glb       a draft to photograph in place of the model
//! asks/<name>.taken     the same as the .json, once the app works on it
//! asks/<name>.answer    how it went
//! shots/<name>.jpg      the picture
//! ```

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::before::files;
use crate::floors::ending;
use crate::formats::{changed, is_loose, stem};
use crate::{now, read_json, refuse, write, write_json, Error, Project, Result, View, FORMATS};

pub const SIDES: [&str; 5] = ["front", "back", "left", "right", "top"];
pub const CHANNELS: [&str; 7] = ["final", "color", "normal", "rough", "metal", "ao", "wire"];
const DAY: Duration = Duration::from_secs(24 * 60 * 60);
/// An app that is open takes what is asked in a few milliseconds.
/// Keep it short: some antivirus programs first try an unknown program on their own, where nobody ever answers.
const PICK_UP: Duration = Duration::from_millis(1500);
const FINISH: Duration = Duration::from_secs(120);

/// Where the camera stands.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(untagged)]
pub enum Place {
    /// One of `SIDES`, far enough to see the whole model.
    Side(String),
    Point([f64; 3]),
}

/// What an agent wants to see. Whatever is left out is as in the last review of the model.
#[derive(Clone, Debug, Default)]
pub struct Wish {
    pub model: String,
    pub from: Option<Place>,
    pub at: Option<[f64; 3]>,
    pub light: Option<String>,
    pub channel: Option<String>,
    /// The version that was sent, not the one of now.
    pub before: bool,
    /// Another file to show in place of the model.
    pub draft: Option<PathBuf>,
}

/// A wish as the app gets it.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Ask {
    #[serde(default)]
    pub name: String,
    pub model: String,
    pub from: Option<Place>,
    pub at: Option<[f64; 3]>,
    pub light: Option<String>,
    pub channel: String,
    pub before: bool,
    /// The ending of the draft.
    pub draft: Option<String>,
}

/// What a picture shows.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Shot {
    pub view: View,
    /// Two corners of the box around the model.
    pub low: [f64; 3],
    pub high: [f64; 3],
    pub triangles: u64,
}

#[derive(Serialize, Deserialize)]
struct Answer {
    shot: Option<Shot>,
    trouble: Option<String>,
}

fn older(path: &Path, than: Duration) -> bool {
    path.metadata().is_ok_and(|m| now().saturating_sub(changed(&m)) > than.as_millis() as u64)
}

/// Clears an ask away however it ends.
struct Asked<'a>(&'a Project, String);
impl Asked<'_> {
    fn file(&self, kind: &str) -> PathBuf {
        self.0.state("asks").join(format!("{}.{kind}", self.1))
    }
}
impl Drop for Asked<'_> {
    fn drop(&mut self) {
        for file in files(&self.0.state("asks")).filter(|p| p.file_name().and_then(|n| n.to_str()).is_some_and(|n| stem(n) == self.1)) {
            let _ = fs::remove_file(file);
        }
    }
}

impl Project {
    pub(crate) fn asked(&self, wish: &Wish) -> Result<Ask> {
        self.model_path(&wish.model)?;
        if let Some(Place::Side(odd)) = wish.from.as_ref().filter(|p| matches!(p, Place::Side(s) if !SIDES.contains(&s.as_str()))) {
            return refuse(format!("\"{odd}\" is not a place for the camera. Use {} or a point such as 1.5,1,2", SIDES.join(", ")));
        }
        if let Some(odd) = wish.channel.as_ref().filter(|c| !CHANNELS.contains(&c.as_str())) {
            return refuse(format!("There is no channel \"{odd}\". There are {}", CHANNELS.join(", ")));
        }
        if wish.before && !self.has_before(&wish.model) {
            return refuse(format!("There is no earlier version of {}", wish.model));
        }
        let draft = wish.draft.as_ref().map(|d| ending(d));
        if let Some(odd) = draft.as_ref().filter(|e| !FORMATS.contains(&e.as_str()) || is_loose(&format!("a.{e}"))) {
            return refuse(format!("A draft cannot be a .{odd} file. Use a format that keeps everything in one file, such as .glb"));
        }
        let last = self.lasts().remove(&wish.model).and_then(|l| l.view);
        let moved = wish.from.is_some();
        Ok(Ask {
            name: String::new(),
            model: wish.model.clone(),
            from: wish.from.clone().or(last.as_ref().map(|v| Place::Point(v.camera))),
            at: wish.at.or(last.as_ref().filter(|_| !moved).map(|v| v.target)),
            light: wish.light.clone().or(last.as_ref().map(|v| v.light.clone())),
            channel: wish.channel.clone().or(last.map(|v| v.channel)).unwrap_or("final".into()),
            before: wish.before,
            draft,
        })
    }

    /// Ask the app for a picture and wait for it. Answers where the picture is and what it shows.
    pub fn photograph(&self, wish: &Wish) -> Result<(PathBuf, Shot)> {
        let ask = self.asked(wish)?;
        self.prepare()?;
        for old in files(&self.state("shots")).filter(|p| older(p, DAY)) {
            let _ = fs::remove_file(old);
        }
        let mine = Asked(self, format!("{}-{}", now(), std::process::id()));
        if let (Some(from), Some(kind)) = (&wish.draft, &ask.draft) {
            let data = fs::read(from).map_err(|e| Error::Io(from.clone(), e))?;
            write(&mine.file(kind), &data)?;
        }
        write_json(&mine.file("json"), &ask)?;
        let start = Instant::now();
        loop {
            std::thread::sleep(Duration::from_millis(50));
            if let Some(answer) = read_json::<Answer>(&mine.file("answer"))? {
                return match (answer.shot, answer.trouble) {
                    (Some(shot), _) => Ok((self.state("shots").join(format!("{}.jpg", mine.1)), shot)),
                    (_, why) => refuse(why.unwrap_or("The app could not take the picture".into())),
                };
            }
            if start.elapsed() > PICK_UP && fs::remove_file(mine.file("json")).is_ok() {
                return refuse(format!("No app answers. Ask the reviewer to open {} in the current version of Asset Review", self.root().display()));
            }
            if start.elapsed() > FINISH {
                return refuse("The app has not finished the picture. Try again");
            }
        }
    }

    /// The app takes what agents have asked for. Moving the file claims it, so two windows never take the same one.
    pub fn take_asks(&self) -> Vec<Ask> {
        let mut waiting: Vec<_> = files(&self.state("asks")).filter(|p| ending(p) == "json").collect();
        waiting.sort();
        let take = |file: PathBuf| {
            let taken = file.with_extension("taken");
            if older(&file, PICK_UP * 4) {
                let _ = fs::remove_file(&file); // whoever asked has given up
                return None;
            }
            fs::rename(&file, &taken).ok()?;
            let mut ask = read_json::<Ask>(&taken).ok()??;
            ask.name = stem(file.file_name()?.to_str()?).into();
            Some(ask)
        };
        let asks: Vec<_> = waiting.into_iter().filter_map(take).collect();
        asks.last().inspect(|a| self.note_work(&a.model));
        asks
    }

    /// The file of an ask that the app has taken. Names come from the window, so they may not lead anywhere else.
    fn taken(&self, name: &str) -> Result<PathBuf> {
        let path = self.state("asks").join(format!("{name}.taken"));
        if name.is_empty() || !name.chars().all(|c| c.is_ascii_digit() || c == '-') || !path.is_file() {
            return refuse("Nobody waits for this picture");
        }
        Ok(path)
    }

    pub fn read_draft(&self, name: &str) -> Result<Vec<u8>> {
        let taken = self.taken(name)?;
        let Some(kind) = read_json::<Ask>(&taken)?.and_then(|a| a.draft).filter(|k| FORMATS.contains(&k.as_str())) else { return refuse("There is no draft") };
        let path = taken.with_extension(kind);
        fs::read(&path).map_err(|e| Error::Io(path, e))
    }

    /// Hand over a picture, a JPEG, or say what is wrong.
    pub fn answer(&self, name: &str, picture: std::result::Result<(&[u8], Shot), String>) -> Result<()> {
        let taken = self.taken(name)?;
        let answer = match picture {
            Ok((data, _)) if !data.starts_with(&[0xff, 0xd8, 0xff]) => return refuse("The picture is not a JPEG"),
            Ok((data, mut shot)) => {
                shot.view.light = self.light_name(&shot.view.light);
                write(&self.state("shots").join(format!("{name}.jpg")), data)?;
                Answer { shot: Some(shot), trouble: None }
            }
            Err(why) => Answer { shot: None, trouble: Some(why) },
        };
        write_json(&taken.with_extension("answer"), &answer)
    }

    /// The app stops looking at this folder, so nobody should wait for it.
    pub fn drop_asks(&self) {
        for file in files(&self.state("asks")).filter(|p| ending(p) == "taken" && !p.with_extension("answer").exists()) {
            let name = file.file_name().and_then(|n| n.to_str()).map(stem).unwrap_or_default();
            let _ = self.answer(name, Err("The app was closed or went to another folder before it took the picture".into()));
        }
    }

    /// Pictures of the days before, and what was left by commands that were stopped.
    pub(crate) fn old_shots(&self) -> Vec<PathBuf> {
        files(&self.state("shots")).chain(files(&self.state("asks"))).filter(|p| older(p, DAY)).collect()
    }
}
