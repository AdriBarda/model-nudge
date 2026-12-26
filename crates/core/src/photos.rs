//! Photos of the models that the user takes in the window, to keep or to pass on. They stay until the user deletes them.

use std::path::{Component, Path, PathBuf};

use serde::Serialize;

use crate::before::files;
use crate::floors::ending;
use crate::formats::{changed, stem};
use crate::{refuse, title_of, write, Project, Result};

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Photo {
    /// The name of its file.
    pub name: String,
    pub title: String,
    /// Where it is, from the project, with forward slashes.
    pub path: String,
    pub bytes: u64,
    /// Milliseconds since 1970.
    pub taken: u64,
}

impl Project {
    /// All photos, the newest first.
    pub fn photos(&self) -> Vec<Photo> {
        let read = |p: PathBuf| {
            let (name, meta) = (p.file_name()?.to_str()?.to_string(), p.metadata().ok()?);
            Some(Photo { title: title_of(stem(&name)), path: format!("{}/photos/{name}", self.state), name, bytes: meta.len(), taken: changed(&meta) })
        };
        let mut all: Vec<_> = files(&self.state("photos")).filter(|p| ending(p) == "png").filter_map(read).collect();
        all.sort_by(|a, b| b.taken.cmp(&a.taken).then_with(|| a.name.cmp(&b.name)));
        all
    }

    /// Keep a photo of a model, a PNG. It is named after the model, because people send these files to others.
    pub fn keep_photo(&self, id: &str, data: &[u8]) -> Result<String> {
        self.model_path(id)?;
        if !data.starts_with(b"\x89PNG") {
            return refuse("The photo is not a PNG");
        }
        self.prepare()?;
        let model = stem(id.rsplit('/').next().unwrap_or(id));
        let names = std::iter::once(format!("{model}.png")).chain((2..).map(|n| format!("{model}-{n}.png")));
        let dir = self.state("photos");
        let name = names.into_iter().find(|n| !dir.join(n).exists()).unwrap_or_default();
        write(&dir.join(&name), data)?;
        Ok(name)
    }

    /// The file of a photo. Names come from the window, so they may not lead anywhere else.
    pub fn photo(&self, name: &str) -> Result<PathBuf> {
        let short = Path::new(name);
        let path = self.state("photos").join(short);
        if !matches!(short.components().collect::<Vec<_>>()[..], [Component::Normal(_)]) || ending(short) != "png" || !path.is_file() {
            return refuse(format!("There is no photo \"{name}\""));
        }
        Ok(path)
    }
}
