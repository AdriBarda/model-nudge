//! Photos of the models that the user takes in the window, to keep or to pass on. They stay until the user deletes them.

use std::path::{Component, Path, PathBuf};

use serde::Serialize;

use crate::before::files;
use crate::floors::ending;
use crate::formats::{changed, stem};
use crate::{refuse, title_of, write, Project, Result, SIDES};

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
    /// All photos, the newest first. Those that were taken together start with the one that has all sides.
    pub fn photos(&self) -> Vec<Photo> {
        let read = |p: PathBuf| {
            let (name, meta) = (p.file_name()?.to_str()?.to_string(), p.metadata().ok()?);
            Some(Photo { title: title_of(stem(&name)), path: format!("{}/photos/{name}", self.state), name, bytes: meta.len(), taken: changed(&meta) })
        };
        let mut all: Vec<_> = files(&self.state("photos")).filter(|p| ending(p) == "png").filter_map(read).collect();
        // Several can be written within the same millisecond.
        let side = |p: &Photo| ["front", "back", "right", "left"].iter().position(|s| stem(&p.name).ends_with(&format!("-{s}"))).map_or(0, |i| i + 1);
        all.sort_by(|a, b| b.taken.cmp(&a.taken).then_with(|| side(a).cmp(&side(b))).then_with(|| a.name.cmp(&b.name)));
        all
    }

    /// Keep a photo of a model, a PNG, and one of each side with the name of that side. They are named after the model, because people
    /// send these files to others. All that were taken together get the same number.
    pub fn keep_photo(&self, id: &str, data: &[u8], sides: &[(String, Vec<u8>)]) -> Result<String> {
        self.model_path(id)?;
        if !data.starts_with(b"\x89PNG") || sides.iter().any(|(_, d)| !d.starts_with(b"\x89PNG")) {
            return refuse("The photo is not a PNG");
        }
        if let Some((odd, _)) = sides.iter().find(|(s, _)| !SIDES.contains(&s.as_str())) {
            return refuse(format!("\"{odd}\" is not a side"));
        }
        self.prepare()?;
        let model = stem(id.rsplit('/').next().unwrap_or(id));
        let dir = self.state("photos");
        let file = |name: &str, side: &str| dir.join(format!("{name}-{side}.png"));
        let free = |name: &String| !dir.join(format!("{name}.png")).exists() && !sides.iter().any(|(s, _)| file(name, s).exists());
        let name = std::iter::once(model.to_string()).chain((2..).map(|n| format!("{model}-{n}"))).find(free).unwrap_or_default();
        // The one with all sides comes last, so that it is the first of them in the album.
        let mut all: Vec<_> = sides.iter().rev().map(|(s, d)| (file(&name, s), d.as_slice())).collect();
        all.push((dir.join(format!("{name}.png")), data));
        for (i, (path, data)) in all.iter().enumerate() {
            if let Err(e) = write(path, data) {
                all[..i].iter().for_each(|(p, _)| drop(std::fs::remove_file(p))); // all of them or none
                return Err(e);
            }
        }
        Ok(format!("{name}.png"))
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
