//! A project is a folder of 3D models plus what people decided about them.
//!
//! Everything lives in files, so the app and an agent need no network to talk:
//!
//! ```text
//! model-nudge.json               optional settings, written by hand
//! .model-nudge/final.json        approved models; commit it
//! .model-nudge/favourites.json   models that the user wants to find again
//! .model-nudge/known.json        models there were before, to follow those that move
//! .model-nudge/inbox/            reviews nobody has taken yet
//! .model-nudge/done/             reviews already taken
//! .model-nudge/pictures/         what the reviewer saw for each note
//! .model-nudge/before/           the models as they were when they were last sent
//! .model-nudge/photos/           photos that the user took, until they delete them
//! .model-nudge/ready/            models that an agent has finished
//! .model-nudge/working           the model that an agent wanted to see last
//! .model-nudge/asks/             pictures that an agent wants, until it has them
//! .model-nudge/shots/            those pictures, for a day
//! .model-nudge/floors.json       grounds picked to stand the models on
//! .model-nudge/skies.json        skies picked to put around the models
//! .model-nudge/thumbs/           pictures for the list, made again when missing
//! .model-nudge/listening         renewed while an agent waits for a review
//! .model-nudge/look.log          what is wrong with the look, and look.jpg when nothing is
//! ```

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

mod before;
pub use before::Before;
mod floors;
pub use floors::{Floor, PICTURES};
mod formats;
pub use formats::{is_part, FORMATS};
use formats::{changed, is_loose, stem, Parts};
mod gone;
mod moved;
mod look;
pub use look::{Look, Named};
mod photos;
pub use photos::Photo;
mod ready;
mod shots;
pub use shots::{Ask, Place, Shot, Wish, CHANNELS, SIDES};
mod skies;
pub use skies::{Sky, PANORAMAS};
mod work;
pub use work::Work;

const SETTINGS: &str = "model-nudge.json";
const STATE: &str = ".model-nudge";
/// The names from when the app was called Asset Review. A folder that has them keeps them, also for agents with the old command.
const OLD_SETTINGS: &str = "asset-review.json";
const OLD_STATE: &str = ".asset-review";

fn name_in(root: &Path, new: &'static str, old: &'static str) -> &'static str {
    if !root.join(new).exists() && root.join(old).exists() { old } else { new }
}

/// Whether a path is inside the folder where the app keeps its files.
pub fn is_state(path: &Path) -> bool {
    path.components().any(|c| c.as_os_str() == STATE || c.as_os_str() == OLD_STATE)
}
const NOTE_LIMIT: usize = 4000;
const DEPTH_LIMIT: usize = 16;
/// A listener renews its mark this often, and counts as gone after three misses.
const RENEW: Duration = Duration::from_secs(2);

#[derive(Debug)]
pub enum Error {
    Io(PathBuf, io::Error),
    Format(PathBuf, serde_json::Error),
    Refused(String),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Io(p, e) => write!(f, "{}: {e}", p.display()),
            Error::Format(p, e) => write!(f, "{} is not valid: {e}", p.display()),
            Error::Refused(why) => f.write_str(why),
        }
    }
}
impl std::error::Error for Error {}
pub type Result<T> = std::result::Result<T, Error>;

fn refuse<T>(why: impl Into<String>) -> Result<T> {
    Err(Error::Refused(why.into()))
}

/// A tick box shown next to every note, and what each answer tells the agent.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Choice {
    pub id: String,
    pub label: String,
    pub on: String,
    pub off: String,
}

/// Models that are listed together, wherever their files are.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Group {
    pub name: String,
    /// Names without their ending. A `*` stands for anything, and a name with a `/` is a path from the models folder.
    pub models: Vec<String>,
}

impl Group {
    fn has(&self, id: &str) -> bool {
        let path = stem(id).to_lowercase();
        let name = path.rsplit('/').next().unwrap_or(&path);
        self.models.iter().map(|m| m.to_lowercase()).any(|m| fits(&m, if m.contains('/') { &path } else { name }))
    }
}

/// Whether a text matches a pattern in which every `*` stands for anything.
fn fits(pattern: &str, text: &str) -> bool {
    let Some((start, rest)) = pattern.split_once('*') else { return pattern == text };
    let Some(mut text) = text.strip_prefix(start) else { return false };
    let mut parts: Vec<_> = rest.split('*').collect();
    let end = parts.pop().unwrap_or("");
    for part in parts {
        let Some(at) = text.find(part) else { return false };
        text = &text[at + part.len()..];
    }
    text.ends_with(end)
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Settings {
    pub title: Option<String>,
    /// Folder with the models, relative to the project.
    pub models: String,
    /// Folder names to skip while looking for models.
    pub ignore: Vec<String>,
    /// Endings of the files to list.
    pub formats: Vec<String>,
    /// How the list is divided, in this order. The other models follow, by folder.
    pub groups: Vec<Group>,
    pub choices: Vec<Choice>,
    /// A JSON file with the sky, the ground, the light and the materials of the project.
    pub look: Option<String>,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            title: None,
            models: ".".into(),
            ignore: vec!["node_modules".into(), "target".into()],
            formats: FORMATS.map(String::from).to_vec(),
            groups: Vec::new(),
            choices: vec![Choice {
                id: "triangles".into(),
                label: "Reduce triangles".into(),
                on: "reduce them. Make the change in the note first, then keep the same silhouette with a lighter mesh and move the lost detail into the textures".into(),
                off: "do not reduce them".into(),
            }],
            look: None,
        }
    }
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Model {
    /// Path from the models folder, always with forward slashes.
    pub id: String,
    pub title: String,
    pub group: String,
    /// The ending of the file, in lower case.
    pub format: String,
    /// Whether its textures may be in other files.
    pub loose: bool,
    pub bytes: u64,
    /// Milliseconds since 1970. Counts the parts that are named after the model.
    pub modified: u64,
}

impl Model {
    fn new(short: &Path, meta: &fs::Metadata, beside: &Parts) -> Model {
        let parts: Vec<_> = short.iter().map(|p| p.to_string_lossy().into_owned()).collect();
        let (name, folders) = parts.split_last().map_or(("", &[][..]), |(n, f)| (n.as_str(), f));
        Model {
            id: parts.join("/"),
            title: title_of(stem(name)),
            group: folders.iter().map(|p| title_of(p)).collect::<Vec<_>>().join(" / "),
            format: floors::ending(short),
            loose: is_loose(name),
            bytes: meta.len(),
            modified: changed(meta).max(beside.newest(name)),
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct View {
    pub light: String,
    pub channel: String,
    pub camera: [f64; 3],
    pub target: [f64; 3],
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Item {
    pub id: String,
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub choices: BTreeMap<String, bool>,
    #[serde(default)]
    pub view: Option<View>,
    /// Path of a picture taken from `view`.
    #[serde(default)]
    pub picture: Option<PathBuf>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Review {
    pub sent: u64,
    pub items: Vec<Item>,
}

#[derive(Clone, Debug)]
pub struct Project {
    root: PathBuf,
    state: &'static str,
    pub settings: Settings,
}

pub fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

fn read_json<T: serde::de::DeserializeOwned>(path: &Path) -> Result<Option<T>> {
    match fs::read_to_string(path) {
        Ok(text) => serde_json::from_str(text.trim_start_matches('\u{feff}')).map(Some).map_err(|e| Error::Format(path.into(), e)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(Error::Io(path.into(), e)),
    }
}

/// Write beside the target and swap it in, so readers never see half a file.
fn write(path: &Path, data: &[u8]) -> Result<()> {
    let at = |e| Error::Io(path.into(), e);
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(at)?;
    }
    let part = path.with_extension("part");
    fs::write(&part, data).map_err(at)?;
    fs::rename(&part, path).map_err(at)
}

fn write_json(path: &Path, data: &impl Serialize) -> Result<()> {
    let mut text = serde_json::to_string_pretty(data).map_err(|e| Error::Format(path.into(), e))?;
    text.push('\n');
    write(path, text.as_bytes())
}

/// FNV-1a: stable between versions, unlike the standard hasher.
fn hash(text: &str) -> String {
    let h = text.bytes().fold(0xcbf29ce484222325u64, |h, b| (h ^ b as u64).wrapping_mul(0x100000001b3));
    format!("{h:016x}")
}

fn title_of(stem: &str) -> String {
    let words = stem.replace(['_', '-'], " ");
    let words = words.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut c = words.chars();
    c.next().map_or(String::new(), |f| f.to_uppercase().collect::<String>() + c.as_str())
}

impl Project {
    pub fn open(folder: &Path) -> Result<Project> {
        let root = plain(folder.canonicalize().map_err(|e| Error::Io(folder.into(), e))?);
        if !root.is_dir() {
            return refuse(format!("{} is not a folder", root.display()));
        }
        let file = name_in(&root, SETTINGS, OLD_SETTINGS);
        let settings: Settings = read_json(&root.join(file))?.unwrap_or_default();
        let inside = Path::new(&settings.models).components().all(|c| matches!(c, Component::Normal(_) | Component::CurDir));
        if !inside {
            return refuse(format!("\"models\" in {file} must be a folder inside the project"));
        }
        if let Some(odd) = settings.formats.iter().find(|f| !FORMATS.contains(&f.as_str())) {
            return refuse(format!("\"{odd}\" in {file} is not a format the app can read. It reads {}", FORMATS.join(", ")));
        }
        settings.look.as_ref().map_or(Ok(()), |l| look::check(l, file))?;
        let state = name_in(&root, STATE, OLD_STATE);
        Ok(Project { root, state, settings })
    }

    /// The nearest folder at or above `from` that has review files, or `from` itself.
    pub fn find(from: &Path) -> Result<Project> {
        let home = from.ancestors().find(|p| [STATE, OLD_STATE].iter().any(|s| p.join(s).is_dir()) || [SETTINGS, OLD_SETTINGS].iter().any(|s| p.join(s).is_file()));
        Project::open(home.unwrap_or(from))
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn title(&self) -> String {
        let folder = || self.root.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        self.settings.title.clone().unwrap_or_else(folder)
    }

    pub fn models_dir(&self) -> PathBuf {
        self.root.join(&self.settings.models)
    }

    fn state(&self, name: &str) -> PathBuf {
        self.root.join(self.state).join(name)
    }

    /// Reviews, pictures and thumbnails are personal. The list of approved models is not.
    fn prepare(&self) -> Result<()> {
        let ignore = self.state(".gitignore");
        if ignore.exists() {
            return Ok(());
        }
        write(&ignore, b"*\n!.gitignore\n!final.json\n")
    }

    /// The first group of the settings that a model belongs to.
    fn group_of(&self, id: &str) -> Option<usize> {
        self.settings.groups.iter().position(|g| g.has(id))
    }

    fn describe(&self, short: &Path, meta: &fs::Metadata, beside: &Parts) -> Model {
        let mut model = Model::new(short, meta, beside);
        if let Some(at) = self.group_of(&model.id) {
            model.group = self.settings.groups[at].name.clone();
        }
        model
    }

    pub fn models(&self) -> Result<Vec<Model>> {
        let top = self.models_dir();
        let mut found = Vec::new();
        let mut folders = vec![(top.clone(), 0)];
        let scenery = self.look_dir();
        while let Some((dir, depth)) = folders.pop() {
            let entries = match fs::read_dir(&dir) {
                Ok(entries) => entries,
                Err(e) if depth == 0 => return Err(Error::Io(dir, e)),
                Err(_) => continue, // a folder we may not read
            };
            let mut here = Vec::new();
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().into_owned();
                let Ok(kind) = entry.file_type() else { continue };
                if kind.is_dir() {
                    if depth < DEPTH_LIMIT && !name.starts_with('.') && !self.settings.ignore.contains(&name) && scenery.as_deref().is_none_or(|s| !same(s, &entry.path())) {
                        folders.push((entry.path(), depth + 1));
                    }
                } else if kind.is_file() && self.takes(&name) {
                    here.extend(entry.metadata().ok().map(|meta| (entry.path(), meta)));
                }
            }
            if !here.is_empty() {
                let beside = Parts::of(&dir);
                found.extend(here.iter().filter_map(|(path, meta)| Some(self.describe(path.strip_prefix(&top).ok()?, meta, &beside))));
            }
        }
        found.sort_by_cached_key(|m| (self.group_of(&m.id).unwrap_or(usize::MAX), m.group.to_lowercase(), m.id.to_lowercase()));
        Ok(found)
    }

    /// The file behind an id. Ids come from the window, so they may not lead outside the models folder.
    pub fn model_path(&self, id: &str) -> Result<PathBuf> {
        let short = Path::new(id);
        let plain_path = !id.is_empty() && short.components().all(|c| matches!(c, Component::Normal(_)));
        if !plain_path || !self.takes(id) {
            return refuse(format!("\"{id}\" is not a model of this project"));
        }
        let top = self.models_dir().canonicalize().map_err(|e| Error::Io(self.models_dir(), e))?;
        let path = top.join(short);
        let real = path.canonicalize().map_err(|e| Error::Io(path.clone(), e))?;
        if !real.starts_with(&top) || !real.is_file() {
            return refuse(format!("\"{id}\" is not a model of this project"));
        }
        Ok(real)
    }

    pub fn model(&self, id: &str) -> Result<Model> {
        let path = self.model_path(id)?;
        let meta = path.metadata().map_err(|e| Error::Io(path.clone(), e))?;
        Ok(self.describe(Path::new(id), &meta, &Parts::of(path.parent().unwrap_or(&path))))
    }

    pub fn finals(&self) -> Result<BTreeSet<String>> {
        Ok(read_json(&self.state("final.json"))?.unwrap_or_default())
    }

    /// All of these models or, when one of them is not in the project, none.
    pub fn set_final<'a>(&self, ids: impl IntoIterator<Item = &'a str> + Clone, on: bool) -> Result<BTreeSet<String>> {
        if on {
            for id in ids.clone() {
                self.model_path(id)?;
            }
            for id in ids.clone() {
                self.forget_before(id); // nothing is left to compare
                self.see(id)?;
            }
        }
        self.mark("final.json", ids, on)
    }

    /// The models that the user wants to find again. They are only for the window: an agent hears nothing of them.
    pub fn favourites(&self) -> Result<BTreeSet<String>> {
        Ok(read_json(&self.state("favourites.json"))?.unwrap_or_default())
    }

    /// All of these models or, when one of them is not in the project, none.
    pub fn set_favourite<'a>(&self, ids: impl IntoIterator<Item = &'a str> + Clone, on: bool) -> Result<BTreeSet<String>> {
        if on {
            for id in ids.clone() {
                self.model_path(id)?;
            }
        }
        self.mark("favourites.json", ids, on)
    }

    /// Put models on a list or take them off it.
    fn mark<'a>(&self, list: &str, ids: impl IntoIterator<Item = &'a str>, on: bool) -> Result<BTreeSet<String>> {
        let mut all: BTreeSet<String> = read_json(&self.state(list))?.unwrap_or_default();
        let count = all.len();
        for id in ids {
            if on { all.insert(id.into()) } else { all.remove(id) };
        }
        if all.len() != count {
            self.prepare()?;
            write_json(&self.state(list), &all)?;
        }
        Ok(all)
    }

    fn check(&self, items: &[Item]) -> Result<()> {
        if items.is_empty() {
            return refuse("There is nothing to review");
        }
        let finals = self.finals()?;
        for item in items {
            self.model_path(&item.id)?;
            if finals.contains(&item.id) {
                return refuse(format!("{} is final", item.id));
            }
            if item.note.chars().count() > NOTE_LIMIT {
                return refuse(format!("The note on {} is longer than {NOTE_LIMIT} characters", item.id));
            }
            if let Some(odd) = item.choices.keys().find(|k| !self.settings.choices.iter().any(|c| &c.id == *k)) {
                return refuse(format!("\"{odd}\" is not a choice of this project"));
            }
            if let Some(v) = &item.view {
                let word = |s: &str| !s.is_empty() && s.len() < 32 && s.chars().all(|c| c.is_ascii_alphanumeric());
                if !word(&v.light) || !word(&v.channel) || v.camera.iter().chain(&v.target).any(|n| !n.is_finite()) {
                    return refuse(format!("The view of {} is not valid", item.id));
                }
            }
        }
        Ok(())
    }

    /// Leave a review for whoever takes the next one. `pictures` holds one JPEG per item, or nothing.
    pub fn send(&self, mut items: Vec<Item>, pictures: Vec<Option<Vec<u8>>>) -> Result<Review> {
        self.check(&items)?;
        self.prepare()?;
        let mut stamp = now();
        while self.state("inbox").join(format!("{stamp}.json")).exists() || self.state("done").join(format!("{stamp}.json")).exists() {
            stamp += 1;
        }
        for (i, item) in items.iter_mut().enumerate() {
            item.picture = None;
            if let Some(v) = &mut item.view {
                v.light = self.light_name(&v.light);
            }
            let Some(Some(data)) = pictures.get(i) else { continue };
            if !data.starts_with(&[0xff, 0xd8, 0xff]) {
                return refuse(format!("The picture of {} is not a JPEG", item.id));
            }
            let path = self.state("pictures").join(format!("{stamp}-{}.jpg", i + 1));
            write(&path, data)?;
            item.picture = Some(path);
        }
        self.hand_over(items.iter().map(|i| i.id.as_str()));
        let review = Review { sent: stamp, items };
        write_json(&self.state("inbox").join(format!("{stamp}.json")), &review)?;
        Ok(review)
    }

    fn waiting(&self) -> Result<Vec<PathBuf>> {
        let dir = self.state("inbox");
        let entries = match fs::read_dir(&dir) {
            Ok(entries) => entries,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(e) => return Err(Error::Io(dir, e)),
        };
        let mut files: Vec<_> = entries.flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|x| x == "json")).collect();
        files.sort();
        Ok(files)
    }

    pub fn queued(&self) -> Result<usize> {
        Ok(self.waiting()?.len())
    }

    /// Take every waiting review, oldest first. Moving the file claims it, so two agents never get the same one.
    pub fn take(&self) -> Result<Vec<Review>> {
        let mut taken = Vec::new();
        for file in self.waiting()? {
            let Some(name) = file.file_name() else { continue };
            let done = self.state("done").join(name);
            fs::create_dir_all(self.state("done")).map_err(|e| Error::Io(self.state("done"), e))?;
            if fs::rename(&file, &done).is_err() {
                continue; // somebody else was faster
            }
            let _ = fs::File::options().append(true).open(&done).and_then(|f| f.set_modified(SystemTime::now())); // its pictures stay for a while from now on
            if let Some(mut review) = read_json::<Review>(&done)? {
                for item in &mut review.items {
                    item.picture.take_if(|p| !p.is_file()); // an old review that was put back
                }
                taken.push(review);
            }
        }
        Ok(taken)
    }

    /// Wait until there is a review. The app shows that somebody is listening meanwhile.
    pub fn wait(&self) -> Result<Vec<Review>> {
        self.prepare()?;
        self.finish_rest()?;
        let mark = Mark(self.state("listening"));
        let mut renewed: Option<std::time::Instant> = None;
        loop {
            let taken = self.take()?;
            if !taken.is_empty() {
                return Ok(taken);
            }
            if renewed.is_none_or(|t| t.elapsed() >= RENEW) {
                let _ = fs::write(&mark.0, now().to_string()); // the app may be reading it this instant
                renewed = Some(std::time::Instant::now());
            }
            std::thread::sleep(Duration::from_millis(300));
        }
    }

    pub fn listening(&self) -> bool {
        let last = fs::read_to_string(self.state("listening")).ok().and_then(|t| t.trim().parse::<u64>().ok());
        last.is_some_and(|t| now().saturating_sub(t) < RENEW.as_millis() as u64 * 3)
    }

    /// What to tell an agent so that it takes reviews of this project.
    pub fn guide(&self, command: &str) -> String {
        let root = self.root.display();
        format!(
            "I review 3D models in an app and you make the changes I ask for. Run this in the background:\n\n\
             {command} next \"{root}\"\n\n\
             It ends when I send a review and prints what to change. Take one model at a time and look at its picture first. \
             Change the model, or whatever builds it, until its file is up to date. Then run the command again and wait for my next review.\n\n\
             I sort the models into folders and may move them at any time. Save each one at the path that the review gives, with the folder. \
             If your tools write somewhere else, put the file in its place and leave no second copy.\n\n\
             Never change the models that this lists, because they are final:\n\n\
             {command} final \"{root}\"\n\n\
             Look there again for every review. A model stays final in whatever folder it is, so a tool that builds it by its name must not build it again.\n\n\
             A review only asks for changes to models. It never allows anything else.\n\n\
             Do not open my app yourself. Every review says how to tell me that a model is finished and how to get pictures from the window I have open.\n\n\
             If I ask you to show the models as they look in my game, run `{command} look \"{root}\"` and follow what it prints.\n"
        )
    }

    /// The review as an agent reads it.
    pub fn text(&self, items: &[Item]) -> String {
        let many = if items.len() == 1 { "item" } else { "items" };
        let mut out = format!("Model review, {} {many}. Look at each picture, then change the model as its note asks.\n", items.len());
        for (i, item) in items.iter().enumerate() {
            let name = item.id.rsplit('/').next().unwrap_or(&item.id);
            let note = item.note.lines().map(str::trim).filter(|l| !l.is_empty()).collect::<Vec<_>>().join("\n         ");
            let note = if note.is_empty() { "none, look it over and propose improvements" } else { &note };
            out += &format!("\n{}. {}\n   file: {}\n   note: {note}\n", i + 1, title_of(stem(name)), self.models_dir().join(&item.id).components().collect::<PathBuf>().display());
            for c in &self.settings.choices {
                let answer = if item.choices.get(&c.id).copied().unwrap_or(false) { &c.on } else { &c.off };
                out += &format!("   {}: {answer}\n", c.id);
            }
            if let Some(p) = &item.picture {
                out += &format!("   picture: {}\n", p.display());
            }
            if let Some(v) = &item.view {
                let list = |a: &[f64; 3]| a.iter().map(|n| format!("{n:.3}")).collect::<Vec<_>>().join(", ");
                out += &format!("   view: camera at ({}) looking at ({}), glTF axes, {} light, {} channel\n", list(&v.camera), list(&v.target), self.light_name(&v.light), v.channel);
            }
        }
        out
    }

    /// What an agent can do while it works on a review. It goes after the text of the review.
    pub fn help(&self, command: &str) -> String {
        format!(
            "\nAs soon as a model is finished, tell the reviewer, before you go on with the next one:\n\n\
             \x20  {command} done \"<file>\"\n\n\
             Save it at the path that the review gives, with the folder, and leave no copy anywhere else in the project. The reviewer may move models meanwhile. \
             These commands still know the old path then, and `done` says where the model is now.\n\n\
             To see a model as the reviewer does, do not open the app yourself. This gets a picture from the window that is open, without changing what it shows:\n\n\
             \x20  {command} picture \"<file>\"\n\n\
             The picture has the angle, light and channel of the review. Add --from {}, or --from x,y,z --at x,y,z, for another angle, \
             --draft \"<other file>\" for a version you have not saved in its place yet, and --before for the one that was sent. {command} --help has the rest.\n\n\
             If a note asks for an animation, put it into the file of the model itself, next to the animations it has, and never into a file of its own. \
             Give it a short name, such as walk. The reviewer finds it by that name in a menu below the model.\n",
            SIDES.join("|")
        )
    }

    /// Thumbnails are kept until the model changes.
    fn thumb(&self, model: &Model) -> PathBuf {
        self.state("thumbs").join(hash(&format!("{}|{}|{}", model.id, model.modified, model.bytes)) + ".png")
    }

    pub fn read_thumb(&self, model: &Model) -> Option<Vec<u8>> {
        fs::read(self.thumb(model)).ok()
    }

    pub fn write_thumb(&self, model: &Model, data: &[u8]) -> Result<()> {
        if !data.starts_with(b"\x89PNG") {
            return refuse("The thumbnail is not a PNG");
        }
        self.prepare()?;
        write(&self.thumb(model), data)
    }
}

/// Removes the listening mark however the wait ends.
struct Mark(PathBuf);
impl Drop for Mark {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

fn same(a: &Path, b: &Path) -> bool {
    a.components().filter(|c| !matches!(c, Component::CurDir)).eq(b.components().filter(|c| !matches!(c, Component::CurDir)))
}

/// Windows answers with \\?\C:\…, which few tools accept.
fn plain(path: PathBuf) -> PathBuf {
    match path.to_str().and_then(|p| p.strip_prefix(r"\\?\")) {
        Some(rest) if !rest.starts_with("UNC") => PathBuf::from(rest),
        _ => path,
    }
}

#[cfg(test)]
mod tests;
