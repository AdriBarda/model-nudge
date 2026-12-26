//! The version of each model that went with its last review, to put next to the new one. And clearing out what nobody needs.
//!
//! There is one copy per model at most, called `<hash of the id>-<when the model changed>.<ending>`.
//! When the user goes back to it, the copy is the version that they did not want, and `-undone` comes before the ending.

use std::collections::{BTreeMap, BTreeSet};
use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::Serialize;

use crate::floors::ending;
use crate::formats::{changed, stem};
use crate::{hash, now, refuse, write, Error, Model, Project, Result};

/// Bytes that the copies of one folder may take. The oldest make way.
const ROOM: u64 = 500_000_000;
/// How long pictures stay after an agent took their review.
pub(crate) const MONTH: Duration = Duration::from_secs(30 * 24 * 60 * 60);

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Before {
    pub bytes: u64,
    /// Milliseconds since 1970.
    pub modified: u64,
    /// The user went back from this version to the one that was sent.
    pub undone: bool,
}

struct Kept {
    path: PathBuf,
    model: String,
    /// When the model had changed, and when it was copied.
    modified: u64,
    copied: u64,
    bytes: u64,
    undone: bool,
}

impl Kept {
    fn read(path: PathBuf) -> Option<Kept> {
        let name = path.file_name()?.to_str()?;
        let (model, modified) = stem(name).split_once('-').filter(|_| ending(&path) != "part")?;
        let (modified, undone) = modified.strip_suffix("-undone").map_or((modified, false), |m| (m, true));
        let meta = path.metadata().ok()?;
        Some(Kept { model: model.into(), undone, modified: modified.parse().ok()?, copied: changed(&meta), bytes: meta.len(), path })
    }
}

pub(crate) fn files(dir: &Path) -> impl Iterator<Item = PathBuf> {
    fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.path())
}

fn equal(a: &Path, b: &Path) -> bool {
    matches!((fs::read(a), fs::read(b)), (Ok(a), Ok(b)) if a == b)
}

impl Project {
    fn copies(&self) -> Vec<Kept> {
        files(&self.state("before")).filter_map(Kept::read).collect()
    }

    /// Keep these models as they are now, before somebody changes them. A review does not depend on it, so it never fails.
    pub(crate) fn keep_before<'a>(&self, ids: impl IntoIterator<Item = &'a str>) {
        for id in ids {
            self.forget_before(id); // an older version would pass for the one that was sent
            let _ = self.copy(id);
        }
        self.trim(ROOM);
    }

    pub(crate) fn has_before(&self, id: &str) -> bool {
        let model = hash(id);
        self.copies().iter().any(|c| c.model == model)
    }

    fn copy(&self, id: &str) -> Result<()> {
        let (from, model) = (self.model_path(id)?, self.model(id)?);
        if model.loose {
            return Ok(()); // it would come back with the new textures
        }
        self.prepare()?;
        let dir = self.state("before");
        let path = dir.join(format!("{}-{}.{}", hash(id), model.modified, model.format));
        let part = path.with_extension("part");
        // Not fs::copy, which on Windows also copies the date and whether the file is read-only.
        let made = fs::create_dir_all(&dir).and_then(|_| io::copy(&mut File::open(&from)?, &mut File::create(&part)?)).and_then(|_| fs::rename(&part, &path));
        made.map_err(|e| {
            let _ = fs::remove_file(&part);
            Error::Io(path, e)
        })
    }

    pub(crate) fn forget_before(&self, id: &str) {
        let model = hash(id);
        for old in self.copies().into_iter().filter(|c| c.model == model) {
            let _ = fs::remove_file(old.path);
        }
    }

    /// Models have moved. `names` are the hashes of their old ids, each with that of the new one.
    pub(crate) fn rename_befores(&self, names: &BTreeMap<String, String>) {
        let all = self.copies();
        for copy in &all {
            let (Some(new), Some(file)) = (names.get(&copy.model), copy.path.file_name().and_then(|n| n.to_str())) else { continue };
            if !all.iter().any(|c| c.model == *new) {
                let _ = fs::rename(&copy.path, copy.path.with_file_name(file.replacen(&copy.model, new, 1)));
            }
        }
    }

    pub(crate) fn trim(&self, room: u64) {
        let mut all = self.copies();
        all.sort_by_key(|c| std::cmp::Reverse(c.copied));
        let mut used = 0;
        for c in all {
            used += c.bytes;
            if used > room {
                let _ = fs::remove_file(c.path);
            }
        }
    }

    /// The earlier versions of the models that have changed since their last review, by id.
    pub fn befores(&self, models: &[Model]) -> BTreeMap<String, Before> {
        let copies: BTreeMap<_, _> = self.copies().into_iter().map(|c| (c.model.clone(), c)).collect();
        let earlier = |m: &Model| {
            let c = copies.get(&hash(&m.id))?;
            // Tools often write a model again without a change in it.
            let same = c.bytes == m.bytes && (c.modified == m.modified || equal(&c.path, &self.models_dir().join(&m.id)));
            (!same).then(|| (m.id.clone(), Before { bytes: c.bytes, modified: c.modified, undone: c.undone }))
        };
        models.iter().filter_map(earlier).collect()
    }

    pub fn read_before(&self, id: &str) -> Result<Vec<u8>> {
        self.model_path(id)?;
        let model = hash(id);
        let Some(copy) = self.copies().into_iter().find(|c| c.model == model) else { return refuse(format!("There is no earlier version of {id}")) };
        fs::read(&copy.path).map_err(|e| Error::Io(copy.path, e))
    }

    /// Put the copy in the place of the model, and keep the model as it was in its stead. A second time undoes the first.
    pub fn swap_before(&self, id: &str) -> Result<()> {
        if self.finals()?.contains(id) {
            return refuse(format!("{id} is final"));
        }
        let (path, model, name) = (self.model_path(id)?, self.model(id)?, hash(id));
        let Some(copy) = self.copies().into_iter().find(|c| c.model == name) else { return refuse(format!("There is no earlier version of {id}")) };
        let read = |p: &Path| fs::read(p).map_err(|e| Error::Io(p.into(), e));
        let (old, new) = (read(&copy.path)?, read(&path)?);
        let dir = self.state("before");
        let kept = dir.join(format!("{name}-{}{}.{}", model.modified, if copy.undone { "" } else { "-undone" }, model.format));
        write(&kept, &new)?;
        // Made ready apart, so that nobody finds half a model, nor another file next to it.
        let ready = dir.join(format!("{name}.part"));
        if let Err(e) = fs::write(&ready, &old).and_then(|_| fs::rename(&ready, &path)) {
            for file in [&kept, &ready] {
                let _ = fs::remove_file(file);
            }
            return Err(Error::Io(path, e));
        }
        if kept != copy.path {
            let _ = fs::remove_file(copy.path);
        }
        Ok(())
    }

    /// Clear out what belongs to models that are gone, and old pictures. `models` are all there are now.
    pub fn tidy(&self, models: &[Model]) {
        let ids: BTreeSet<_> = models.iter().map(|m| hash(&m.id)).collect();
        let gone = files(&self.state("before")).filter(|p| Kept::read(p.clone()).is_none_or(|c| !ids.contains(&c.model)));

        let shown: BTreeSet<_> = models.iter().map(|m| self.thumb(m)).collect();
        let unseen = files(&self.state("thumbs")).filter(|p| !shown.contains(p));

        let limit = now().saturating_sub(MONTH.as_millis() as u64);
        let old = files(&self.state("pictures")).filter(|p| {
            let sent = p.file_name().and_then(|n| n.to_str()?.split_once('-')).map(|(sent, _)| sent.to_string());
            let Some((sent, when)) = sent.and_then(|s| Some((format!("{s}.json"), s.parse::<u64>().ok()?))) else { return false };
            let taken = self.state("done").join(&sent).metadata().map_or(when, |meta| changed(&meta));
            !self.state("inbox").join(&sent).exists() && taken < limit
        });
        let rest = self.old_notices(&ids).into_iter().chain(self.old_shots());
        for file in gone.chain(unseen).chain(old).chain(rest).collect::<Vec<_>>() {
            let _ = fs::remove_file(file);
        }
        self.trim(ROOM);
    }
}
