//! Which models an agent has finished that nobody has looked at yet.
//!
//! `ready/<hash of the id>.json` stands for one of them. When somebody looks at it, the file ends in `.seen` instead.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::before::{files, MONTH};
use crate::floors::ending;
use crate::formats::stem;
use crate::{hash, now, plain, read_json, refuse, write_json, Error, Model, Project, Result, Review, View, OLD_STATE, STATE};

#[derive(Serialize, Deserialize)]
pub(crate) struct Notice {
    pub(crate) id: String,
    /// When the model was finished or seen, in milliseconds since 1970.
    pub(crate) at: u64,
}

/// The last review of a model.
pub(crate) struct Last {
    sent: u64,
    /// Nobody has taken it yet.
    waits: bool,
    pub(crate) view: Option<View>,
}

impl Project {
    pub(crate) fn notice(&self, id: &str, kind: &str) -> PathBuf {
        self.state("ready").join(format!("{}.{kind}", hash(id)))
    }

    /// The project that a model belongs to, and its id there. The app must have opened it once.
    pub fn of(file: &Path) -> Result<(Project, String)> {
        let real = match file.canonicalize() {
            Ok(real) => real,
            Err(e) => return Project::of_moved(file).ok_or_else(|| Error::Io(file.into(), e)),
        };
        // Somebody may have opened a folder inside the project on its own once. The one that sent the model last is meant.
        let homes = real.ancestors().skip(1).filter(|d| [STATE, OLD_STATE].iter().any(|s| d.join(s).is_dir()));
        let sent = homes.filter_map(|d| {
            let project = Project::open(d).ok()?;
            project.catch_up();
            let id = project.id_of(file).ok()?;
            Some((project.lasts().get(&id)?.sent, project, id))
        });
        if let Some((_, project, id)) = sent.max_by_key(|(sent, ..)| *sent) {
            return Ok((project, id));
        }
        let project = Project::find(real.parent().unwrap_or(&real))?;
        if !project.state("").is_dir() {
            return refuse(format!("{} is not in a folder that was opened in Model Nudge", file.display()));
        }
        let id = project.id_of(file)?;
        Ok((project, id))
    }

    /// The same for a path that a model had before the user moved it.
    fn of_moved(file: &Path) -> Option<(Project, String)> {
        let full = std::path::absolute(file).ok()?;
        full.ancestors().skip(1).filter(|d| [STATE, OLD_STATE].iter().any(|s| d.join(s).is_dir())).find_map(|d| {
            let project = Project::open(&d.canonicalize().ok()?).ok()?;
            project.catch_up();
            let short = full.strip_prefix(d.join(&project.settings.models).components().collect::<PathBuf>()).ok()?;
            let id = project.went(&short.iter().map(|p| p.to_string_lossy()).collect::<Vec<_>>().join("/"))?;
            Some((project, id))
        })
    }

    fn id_of(&self, file: &Path) -> Result<String> {
        let real = |p: &Path| p.canonicalize().map_err(|e| Error::Io(p.into(), e));
        let (path, top) = (real(file)?, real(&self.models_dir())?);
        let Ok(short) = path.strip_prefix(&top) else { return refuse(format!("{} is not in {}", file.display(), plain(top).display())) };
        let id = short.iter().map(|p| p.to_string_lossy()).collect::<Vec<_>>().join("/");
        self.model_path(&id)?;
        Ok(id)
    }

    /// The last review of every model that was in one during the last month.
    pub(crate) fn lasts(&self) -> BTreeMap<String, Last> {
        let mut all = BTreeMap::<String, Last>::new();
        let limit = now().saturating_sub(MONTH.as_millis() as u64);
        for (dir, waits) in [("done", false), ("inbox", true)] {
            for file in files(&self.state(dir)) {
                let when = file.file_name().and_then(|n| stem(n.to_str()?).parse::<u64>().ok());
                if ending(&file) != "json" || when.is_none_or(|w| w < limit) {
                    continue;
                }
                let Ok(Some(review)) = read_json::<Review>(&file) else { continue };
                for item in review.items {
                    if all.get(&item.id).is_none_or(|l| l.sent < review.sent) {
                        all.insert(item.id, Last { sent: review.sent, waits, view: item.view });
                    }
                }
            }
        }
        all
    }

    fn changed_since(&self, model: &Model, sent: u64) -> bool {
        // The copy also tells when a tool wrote the same model again, or gave the file an old date.
        if self.has_before(&model.id) { !self.befores(std::slice::from_ref(model)).is_empty() } else { model.modified > sent }
    }

    /// An agent says that a model is ready to look at. Answers whether its file has changed since it was sent.
    pub fn finish(&self, id: &str) -> Result<bool> {
        let model = self.model(id)?;
        if self.finals()?.contains(id) {
            return refuse(format!("{id} is final. Nobody should change it"));
        }
        self.prepare()?;
        write_json(&self.notice(id, "json"), &Notice { id: id.into(), at: now() })?;
        Ok(self.lasts().get(id).is_none_or(|l| self.changed_since(&model, l.sent)))
    }

    /// An agent that waits for the next review has finished the ones it took, even if it never said so.
    pub(crate) fn finish_rest(&self) -> Result<()> {
        let finals = self.finals()?;
        for (id, last) in self.lasts() {
            if last.waits || finals.contains(&id) {
                continue;
            }
            let told = ["json", "seen"].iter().filter_map(|k| read_json::<Notice>(&self.notice(&id, k)).ok().flatten()).any(|n| n.at >= last.sent);
            let Ok(model) = self.model(&id) else { continue }; // deleted since
            if !told && self.changed_since(&model, last.sent) {
                write_json(&self.notice(&id, "json"), &Notice { id, at: now() })?;
            }
        }
        Ok(())
    }

    /// The models that are finished and that nobody has looked at yet.
    pub fn ready(&self) -> Vec<String> {
        let notices = files(&self.state("ready")).filter(|p| ending(p) == "json").filter_map(|p| read_json::<Notice>(&p).ok().flatten());
        let mut all: Vec<_> = notices.map(|n| n.id).collect();
        all.sort();
        all
    }

    /// Somebody has looked at a model.
    pub fn see(&self, id: &str) -> Result<()> {
        self.model_path(id)?;
        let (new, old) = (self.notice(id, "json"), self.notice(id, "seen"));
        if fs::rename(&new, &old).is_err() {
            self.prepare()?;
            write_json(&old, &Notice { id: id.into(), at: now() })?;
        }
        Ok(())
    }

    /// These models go to an agent as they are now.
    pub fn hand_over<'a>(&self, ids: impl IntoIterator<Item = &'a str> + Clone) {
        for id in ids.clone() {
            for kind in ["json", "seen"] {
                let _ = fs::remove_file(self.notice(id, kind));
            }
        }
        self.keep_before(ids);
    }

    /// Notices of models that are gone.
    pub(crate) fn old_notices(&self, ids: &BTreeSet<String>) -> Vec<PathBuf> {
        files(&self.state("ready")).filter(|p| !p.file_name().and_then(|n| n.to_str()).is_some_and(|n| ids.contains(stem(n)))).collect()
    }
}
