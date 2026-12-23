//! The look of a project: a sky, a ground, light and materials of its own, written as shaders next to a JSON file.
//!
//! The window draws with them. They can only paint pictures: a shader reaches no files and starts nothing.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Component, Path, PathBuf};

use serde::Serialize;
use serde_json::Value;

use crate::floors::ending;
use crate::formats::changed;
use crate::{read_json, refuse, Error, Project, Result, OLD_SETTINGS, SETTINGS};

const MANUAL: &str = include_str!("../../../docs/look.md");

/// One light of the look, as the list of lights shows it.
#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Named {
    pub id: String,
    pub title: String,
}

#[derive(Clone, Debug, Serialize)]
pub struct Look {
    pub lights: Vec<Named>,
    /// Grows when any of its files changes.
    pub modified: u64,
    /// The JSON file as it was written. The window makes sense of it.
    pub file: Value,
    /// The text of every `.glsl` file beside it, by name.
    pub shaders: BTreeMap<String, String>,
}

pub(crate) fn check(path: &str, settings: &str) -> Result<()> {
    let inside = Path::new(path).components().all(|c| matches!(c, Component::Normal(_) | Component::CurDir));
    if !inside || ending(Path::new(path)) != "json" {
        return refuse(format!("\"look\" in {settings} must be a .json file inside the project"));
    }
    Ok(())
}

impl Project {
    fn look_file(&self) -> Option<PathBuf> {
        self.settings.look.as_ref().map(|l| self.root.join(l))
    }

    /// The folder of the look, when it holds nothing but the look. Its models are not for review.
    pub(crate) fn look_dir(&self) -> Option<PathBuf> {
        let dir = self.look_file()?.parent()?.to_path_buf();
        (dir.components().count() > self.models_dir().components().count()).then_some(dir)
    }

    pub fn look(&self) -> Result<Option<Look>> {
        let Some(path) = self.look_file() else { return Ok(None) };
        let Some(file) = read_json::<Value>(&path)? else { return refuse(format!("{} is missing", path.display())) };
        let names = file["lights"].as_array().map(|all| all.iter().map(|l| l["name"].as_str().unwrap_or_default().trim().to_string()).collect::<Vec<_>>()).unwrap_or_default();
        if names.is_empty() || names.iter().any(String::is_empty) {
            return refuse(format!("{} needs \"lights\", each with a \"name\"", path.display()));
        }
        let mut modified = path.metadata().map(|m| changed(&m)).unwrap_or(0);
        let mut shaders = BTreeMap::new();
        for entry in path.parent().and_then(|d| fs::read_dir(d).ok()).into_iter().flatten().flatten() {
            let file = entry.path();
            if !matches!(ending(&file).as_str(), "glsl" | "glb") {
                continue;
            }
            modified = modified.max(entry.metadata().map(|m| changed(&m)).unwrap_or(0));
            if ending(&file) == "glsl" {
                let text = fs::read_to_string(&file).map_err(|e| Error::Io(file.clone(), e))?;
                shaders.insert(entry.file_name().to_string_lossy().into_owned(), text);
            }
        }
        let lights = names.into_iter().map(|title| Named { id: crate::hash(&format!("look {title}")), title }).collect();
        Ok(Some(Look { lights, modified, file, shaders }))
    }

    /// How the look came out, for whoever is writing it: the mistakes, or a picture.
    pub fn report_look(&self, text: &str, picture: Option<&[u8]>) -> Result<()> {
        self.prepare()?;
        let image = self.state("look.jpg");
        match picture {
            Some(data) if data.starts_with(&[0xff, 0xd8, 0xff]) => crate::write(&image, data)?,
            Some(_) => return refuse("The picture of the look is not a JPEG"),
            None => drop(fs::remove_file(&image)),
        }
        crate::write(&self.state("look.log"), format!("{}\n", text.trim()).as_bytes())
    }

    /// What to tell an agent so that it makes the window look like the game.
    pub fn look_guide(&self, command: &str) -> String {
        let root = self.root.display();
        format!(
            "Make the models of this folder look in Model Nudge as they do in my game:\n\n{root}\n\n\
             Run this and follow what it prints:\n\n{command} look \"{root}\"\n\n\
             Read the sky, ground, light, materials and effects from the code of my game. If you cannot find the game from here, ask me where it is. Do not change the game or the models.\n"
        )
    }

    /// How a look is written, with the paths of this project.
    pub fn look_manual(&self) -> String {
        let file = self.look_file().unwrap_or_else(|| self.root.join("look").join("look.json"));
        let there = if file.is_file() { "exists already" } else { "does not exist yet" };
        format!("{MANUAL}\n## This folder\n\n- Settings: {}\n- Look: {} ({there})\n- Result: {} and {}\n", self.root.join(crate::name_in(&self.root, SETTINGS, OLD_SETTINGS)).display(), file.display(), self.state("look.log").display(), self.state("look.jpg").display())
    }

    /// A model that the look puts in the distance.
    pub fn look_model(&self, name: &str) -> Result<Vec<u8>> {
        let plain = Path::new(name).components().count() == 1 && matches!(Path::new(name).components().next(), Some(Component::Normal(_)));
        let dir = self.look_file().and_then(|f| f.parent().map(Path::to_path_buf));
        match dir {
            Some(dir) if plain && ending(Path::new(name)) == "glb" => fs::read(dir.join(name)).map_err(|e| Error::Io(dir.join(name), e)),
            _ => refuse(format!("\"{name}\" is not a .glb file next to the look")),
        }
    }
}
