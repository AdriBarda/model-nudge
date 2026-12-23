//! Which files are models, and the files that some of them need beside them.

use std::fs;
use std::path::{Component, Path, PathBuf};
use std::time::UNIX_EPOCH;

use crate::floors::ending;
use crate::{plain, refuse, Error, Project, Result};

pub const FORMATS: [&str; 9] = ["glb", "gltf", "vrm", "fbx", "obj", "dae", "ply", "stl", "usdz"];
/// Models of these kinds keep textures and other data in files of their own.
const LOOSE: [&str; 4] = ["gltf", "fbx", "obj", "dae"];
/// What a model may read besides itself.
const PARTS: [&str; 10] = ["bin", "mtl", "png", "jpg", "jpeg", "webp", "tga", "tif", "tiff", "bmp"];
const SHELVES: [&str; 6] = ["textures", "texture", "tex", "maps", "images", "materials"];

/// A name without its ending.
pub(crate) fn stem(name: &str) -> &str {
    name.rsplit_once('.').map_or(name, |(stem, _)| stem)
}

pub fn is_part(path: &Path) -> bool {
    PARTS.contains(&ending(path).as_str())
}

/// Milliseconds since 1970.
pub(crate) fn changed(meta: &fs::Metadata) -> u64 {
    meta.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as u64)
}

fn files(dir: &Path) -> impl Iterator<Item = PathBuf> {
    fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.path())
}

/// The parts that lie in a folder, by lower-case name, and when they changed.
pub(crate) struct Parts(Vec<(String, u64)>);

impl Parts {
    pub(crate) fn of(dir: &Path) -> Parts {
        let named = |p: PathBuf| Some((p.file_name()?.to_string_lossy().to_lowercase(), changed(&p.metadata().ok()?)));
        Parts(files(dir).filter(|p| is_part(p)).filter_map(named).collect())
    }

    /// When the newest part that is named after a model changed, as `lamp.bin` and `lamp_color.png` are after `lamp.gltf`.
    pub(crate) fn newest(&self, model: &str) -> u64 {
        if !is_loose(model) {
            return 0;
        }
        let name = stem(model).to_lowercase();
        let after = |part: &str| part.strip_prefix(&name).is_some_and(|rest| !rest.starts_with(char::is_alphanumeric));
        self.0.iter().filter(|(part, _)| after(part)).map(|(_, when)| *when).max().unwrap_or(0)
    }
}

pub(crate) fn is_loose(name: &str) -> bool {
    LOOSE.contains(&ending(Path::new(name)).as_str())
}

impl Project {
    pub(crate) fn takes(&self, name: &str) -> bool {
        self.settings.formats.contains(&ending(Path::new(name)))
    }

    /// The folder with the models as the window writes it: from the project, with forward slashes.
    pub fn base(&self) -> String {
        let names = Path::new(&self.settings.models).components().filter_map(|c| match c {
            Component::Normal(n) => Some(n.to_string_lossy().into_owned()),
            _ => None,
        });
        names.collect::<Vec<_>>().join("/")
    }

    /// A texture or other part of a model, by its path from the project. It may not lead outside the project.
    ///
    /// Many files name the place where a texture was on the computer that made them. When there is nothing at the path,
    /// a file with that name in the usual places near it will do.
    pub fn part(&self, path: &str) -> Result<PathBuf> {
        let short = Path::new(path);
        let (Some(name), Some(dir)) = (short.file_name(), short.parent()) else { return refuse(format!("\"{path}\" is not part of a model")) };
        if !is_part(short) || !short.components().all(|c| matches!(c, Component::Normal(_))) {
            return refuse(format!("\"{path}\" is not part of a model"));
        }
        let top = self.root.canonicalize().map_err(|e| Error::Io(self.root.clone(), e))?;
        let exact = top.join(short);
        let found = if exact.is_file() { Some(exact) } else { near(&top, &top.join(dir), &name.to_string_lossy().to_lowercase()) };
        let Some(file) = found else { return refuse(format!("{path} is missing")) };
        let real = file.canonicalize().map_err(|e| Error::Io(file, e))?;
        if !real.starts_with(&top) {
            return refuse(format!("\"{path}\" is outside the project"));
        }
        Ok(plain(real))
    }
}

fn near(top: &Path, dir: &Path, name: &str) -> Option<PathBuf> {
    let called = |p: &Path| p.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
    let homes = dir.ancestors().take(2).filter(|d| d.starts_with(top));
    homes.into_iter().find_map(|home| {
        let shelf = |p: &PathBuf| p.is_dir() && (SHELVES.contains(&called(p).as_str()) || ending(p) == "fbm");
        let places = std::iter::once(home.to_path_buf()).chain(files(home).filter(shelf));
        places.into_iter().find_map(|d| files(&d).find(|f| called(f) == name && f.is_file()))
    })
}
