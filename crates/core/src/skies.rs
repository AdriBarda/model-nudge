//! Skies to put around the models: one picture of everything around a point, twice as wide as it is tall.
//!
//! Like floors, they may lie anywhere on the disk and the window only knows them by id.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::floors::{ending, id_of};
use crate::{plain, read_json, refuse, title_of, write_json, Error, Project, Result};

pub const PANORAMAS: [&str; 6] = ["hdr", "exr", "png", "jpg", "jpeg", "webp"];

#[derive(Clone, Debug, Serialize, Deserialize)]
struct Kept {
    file: PathBuf,
    /// How bright it is shown, where 1 leaves it as it is.
    power: f64,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Sky {
    pub id: String,
    pub title: String,
    /// How the file name ends, which tells the window how to read it.
    pub ending: String,
    pub power: f64,
}

impl Project {
    fn kept_skies(&self) -> Result<Vec<Kept>> {
        Ok(read_json(&self.state("skies.json"))?.unwrap_or_default())
    }

    fn keep_skies(&self, all: &[Kept]) -> Result<()> {
        self.prepare()?;
        write_json(&self.state("skies.json"), &all)
    }

    /// Skies that are still on the disk.
    pub fn skies(&self) -> Result<Vec<Sky>> {
        let there = self.kept_skies()?.into_iter().filter(|k| self.root.join(&k.file).is_file());
        Ok(there.map(|k| {
            let name = k.file.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
            Sky { id: id_of(&k.file), title: title_of(&name), ending: ending(&k.file), power: k.power }
        }).collect())
    }

    /// Remember a file the user picked. Returns its id.
    pub fn add_sky(&self, file: &Path) -> Result<String> {
        let file = plain(file.canonicalize().map_err(|e| Error::Io(file.into(), e))?);
        if !PANORAMAS.contains(&ending(&file).as_str()) {
            return refuse("A sky is a .hdr, .exr, .png, .jpg or .webp file");
        }
        let file = file.strip_prefix(&self.root).map(Path::to_path_buf).unwrap_or(file);
        let (id, mut all) = (id_of(&file), self.kept_skies()?);
        if !all.iter().any(|k| k.file == file) {
            all.push(Kept { file, power: 1.0 });
            self.keep_skies(&all)?;
        }
        Ok(id)
    }

    pub fn remove_sky(&self, id: &str) -> Result<()> {
        let mut all = self.kept_skies()?;
        all.retain(|k| id_of(&k.file) != id);
        self.keep_skies(&all)
    }

    pub fn power_sky(&self, id: &str, power: f64) -> Result<()> {
        if !(0.01..=100.0).contains(&power) {
            return refuse("The brightness of a sky goes from 0.01 to 100");
        }
        let mut all = self.kept_skies()?;
        for k in all.iter_mut().filter(|k| id_of(&k.file) == id) {
            k.power = power;
        }
        self.keep_skies(&all)
    }

    pub fn read_sky(&self, id: &str) -> Result<Vec<u8>> {
        let kept = self.kept_skies()?.into_iter().find(|k| id_of(&k.file) == id);
        let Some(file) = kept.map(|k| self.root.join(k.file)) else { return refuse("That sky is gone") };
        std::fs::read(&file).map_err(|e| Error::Io(file, e))
    }

    /// The light of a view in words. The window knows skies by id, which says nothing to an agent.
    pub(crate) fn light_name(&self, light: &str) -> String {
        if light.len() != 16 || !light.chars().all(|c| c.is_ascii_hexdigit()) {
            return light.into();
        }
        let sky = self.skies().ok().and_then(|all| all.into_iter().find(|s| s.id == light));
        let look = || self.look().ok().flatten().and_then(|l| l.lights.into_iter().find(|n| n.id == light));
        sky.map(|s| s.title).or_else(|| look().map(|n| n.title)).unwrap_or("studio".into()) // the window falls back to it as well
    }
}
