//! Taking models out of the folder. Where their files go is up to the app, which has a recycle bin.

use std::fs;
use std::path::{Path, PathBuf};

use crate::before::files;
use crate::floors::ending;
use crate::{plain, read_json, refuse, write_json, Error, Project, Result, Review};

/// The data that belongs to a model alone, in a file with its name. Textures may be in use elsewhere, so they stay.
/// `leaving` are the models that go. When another one reads the file too, it stays as well.
fn own_part(model: &Path, leaving: &[PathBuf]) -> Option<PathBuf> {
    let kind = ending(model);
    let part = model.with_extension(match kind.as_str() {
        "gltf" => "bin",
        "obj" => "mtl",
        _ => return None,
    });
    let name = part.file_name()?.to_str()?.to_string();
    let names = |text: &str, name: &str| text.match_indices(name).any(|(at, _)| text[..at].ends_with(['"', '/', '\\', ' ', '\t'])); // not the end of a longer name
    let reads = |p: &Path| fs::read_to_string(p).is_ok_and(|text| names(&text, &name) || names(&text, &name.replace(' ', "%20")));
    let shared = files(model.parent()?).any(|p| ending(&p) == kind && !leaving.contains(&p) && reads(&p));
    (part.is_file() && !shared).then_some(part)
}

impl Project {
    /// Take models away. When one of them is final or not in the project, all of them stay.
    ///
    /// `away` gets the files and has to put them where the user finds them again.
    pub fn delete(&self, ids: &[&str], away: impl FnOnce(&[PathBuf]) -> std::result::Result<(), String>) -> Result<()> {
        let finals = self.finals()?;
        if let Some(id) = ids.iter().find(|id| finals.contains(**id)) {
            return refuse(format!("{id} is final"));
        }
        let mut leaving = ids.iter().map(|id| self.model_path(id).map(plain)).collect::<Result<Vec<_>>>()?;
        let parts: Vec<_> = leaving.iter().filter_map(|m| own_part(m, &leaving)).collect();
        leaving.extend(parts);
        leaving.sort();
        leaving.dedup();
        if leaving.is_empty() {
            return refuse("There is nothing to delete");
        }
        let answer = away(&leaving);
        let gone: Vec<_> = ids.iter().copied().filter(|id| self.model_path(id).is_err()).collect(); // some may be, even if others would not go
        self.withdraw(&gone)?;
        answer.map_err(Error::Refused)
    }

    /// Take models out of the reviews that nobody has taken yet.
    fn withdraw(&self, ids: &[&str]) -> Result<()> {
        self.amend(|review| {
            let count = review.items.len();
            review.items.retain(|i| !ids.contains(&i.id.as_str()));
            review.items.len() != count
        })
    }

    /// Change the reviews that nobody has taken yet. `change` answers whether it did anything. A review without models goes.
    pub(crate) fn amend(&self, change: impl Fn(&mut Review) -> bool) -> Result<()> {
        for file in self.waiting()? {
            let Ok(Some(mut review)) = read_json::<Review>(&file) else { continue };
            if !change(&mut review) {
                continue;
            }
            let mine = file.with_extension("edit");
            if fs::rename(&file, &mine).is_err() {
                continue; // an agent has just taken it
            }
            if !review.items.is_empty() {
                write_json(&file, &review).inspect_err(|_| {
                    let _ = fs::rename(&mine, &file);
                })?;
            }
            let _ = fs::remove_file(&mine);
        }
        Ok(())
    }
}
