//! Floors to stand the models on: a picture that repeats, or a model of some ground.
//!
//! They are picked in the system dialog and may lie anywhere on the disk.
//! The window only ever knows them by id.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::{plain, read_json, refuse, title_of, write_json, Error, Project, Result};

pub const PICTURES: [&str; 4] = ["png", "jpg", "jpeg", "webp"];
/// How file names end for each texture of a set, as in `gravel_02_diff_2k.jpg` and `Gravel_NormalGL.png`.
const COLOUR: [&str; 10] = ["basecolor", "base_color", "albedo", "color", "colour", "diffuse", "diff", "col", "alb", "d"];
const NORMAL: [&str; 6] = ["normalgl", "nor_gl", "normal", "nor", "nrm", "n"];
const ROUGH: [&str; 4] = ["roughness", "rough", "rgh", "r"];

#[derive(Clone, Debug, Serialize, Deserialize)]
struct Kept {
    file: PathBuf,
    /// Metres that one repetition covers.
    size: f64,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Floor {
    pub id: String,
    pub title: String,
    /// What there is to read: "model", or "color" and perhaps "normal" and "rough".
    pub parts: Vec<&'static str>,
    pub size: f64,
}

pub(crate) fn ending(path: &Path) -> String {
    path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default()
}

/// Where a lower-case name says that the picture holds the colour. The last such word counts, and only whole words.
fn colour_word(name: &str) -> Option<(usize, usize)> {
    let edge = |c: Option<char>| c.is_none_or(|c| !c.is_alphanumeric());
    let whole = |w: &&str| {
        let at = name.rfind(*w)?;
        (edge(name[..at].chars().next_back()) && edge(name[at + w.len()..].chars().next())).then_some((at, w.len()))
    };
    COLOUR.iter().filter_map(|w| whole(&w)).max()
}

/// The textures that belong with a colour picture, found by their names.
fn set_of(colour: &Path) -> Vec<(&'static str, PathBuf)> {
    let stem = |p: &Path| p.file_stem().map(|s| s.to_string_lossy().to_lowercase()).unwrap_or_default();
    let name = stem(colour);
    let mut found = vec![("color", colour.to_path_buf())];
    let Some((at, long)) = colour_word(&name) else { return found };
    let files: Vec<PathBuf> = colour.parent().and_then(|d| std::fs::read_dir(d).ok()).map(|all| all.flatten().map(|e| e.path()).collect()).unwrap_or_default();
    for (part, words) in [("normal", &NORMAL[..]), ("rough", &ROUGH[..])] {
        let wanted = words.iter().map(|w| format!("{}{w}{}", &name[..at], &name[at + long..]));
        let file = wanted.into_iter().find_map(|w| files.iter().find(|f| PICTURES.contains(&ending(f).as_str()) && stem(f) == w));
        found.extend(file.map(|f| (part, f.clone())));
    }
    found
}

impl Project {
    fn kept(&self) -> Result<Vec<Kept>> {
        Ok(read_json(&self.state("floors.json"))?.unwrap_or_default())
    }

    fn keep(&self, all: &[Kept]) -> Result<()> {
        self.prepare()?;
        write_json(&self.state("floors.json"), &all)
    }

    /// Floors that are still on the disk.
    pub fn floors(&self) -> Result<Vec<Floor>> {
        let there = self.kept()?.into_iter().filter(|k| self.root.join(&k.file).is_file());
        Ok(there.map(|k| {
            let file = self.root.join(&k.file);
            let parts = if ending(&file) == "glb" { vec!["model"] } else { set_of(&file).into_iter().map(|s| s.0).collect() };
            let mut name = file.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
            if let Some((at, long)) = colour_word(&name.to_ascii_lowercase()).filter(|w| w.0 > 0) {
                name.replace_range(at..at + long, "");
            }
            Floor { id: id_of(&k.file), title: title_of(&name), parts, size: k.size }
        }).collect())
    }

    /// Remember a file the user picked. Returns its id.
    pub fn add_floor(&self, file: &Path) -> Result<String> {
        let file = plain(file.canonicalize().map_err(|e| Error::Io(file.into(), e))?);
        if ending(&file) != "glb" && !PICTURES.contains(&ending(&file).as_str()) {
            return refuse("A floor is a .glb, .png, .jpg or .webp file");
        }
        let file = file.strip_prefix(&self.root).map(Path::to_path_buf).unwrap_or(file);
        let (id, mut all) = (id_of(&file), self.kept()?);
        if !all.iter().any(|k| k.file == file) {
            all.push(Kept { file, size: 2.0 });
            self.keep(&all)?;
        }
        Ok(id)
    }

    pub fn remove_floor(&self, id: &str) -> Result<()> {
        let mut all = self.kept()?;
        all.retain(|k| id_of(&k.file) != id);
        self.keep(&all)
    }

    pub fn size_floor(&self, id: &str, size: f64) -> Result<()> {
        if !(0.01..=1000.0).contains(&size) {
            return refuse("A floor repeats every 0.01 to 1000 metres");
        }
        let mut all = self.kept()?;
        for k in all.iter_mut().filter(|k| id_of(&k.file) == id) {
            k.size = size;
        }
        self.keep(&all)
    }

    pub fn read_floor(&self, id: &str, part: &str) -> Result<Vec<u8>> {
        let kept = self.kept()?.into_iter().find(|k| id_of(&k.file) == id);
        let Some(file) = kept.map(|k| self.root.join(k.file)) else { return refuse("That floor is gone") };
        let file = if part == "model" { Some(file) } else { set_of(&file).into_iter().find(|s| s.0 == part).map(|s| s.1) };
        let Some(file) = file else { return refuse(format!("That floor has no {part}")) };
        std::fs::read(&file).map_err(|e| Error::Io(file, e))
    }
}

pub(crate) fn id_of(file: &Path) -> String {
    crate::hash(&file.to_string_lossy())
}
