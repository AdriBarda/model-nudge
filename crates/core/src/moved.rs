//! Following models that the user moves or renames outside the app.
//!
//! Everything about a model is kept by its path. So when its file goes to another folder, what is kept has to go along.
//! `known.json` has the models that were there before, to tell a file that moved from another one with the same name.

use std::collections::{BTreeMap, BTreeSet};
use std::fs::{self, File};

use serde::{Deserialize, Serialize};

use crate::before::files;
use crate::floors::ending;
use crate::ready::Notice;
use crate::{hash, read_json, write_json, Model, Project, Result, Review};

#[derive(Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
struct Known {
    /// Bytes and date of every model, also of those that are gone, because they may come back somewhere else.
    models: BTreeMap<String, (u64, u64)>,
    /// Where models went, by their old paths.
    moved: BTreeMap<String, String>,
}

/// How sure it is that a model went to a place: whether the file is the same, and how many names its path ends in are.
type Score = (bool, usize);

fn alike(a: &str, b: &str) -> usize {
    a.rsplit('/').zip(b.rsplit('/')).take_while(|(a, b)| a.to_lowercase() == b.to_lowercase()).count()
}

/// The surest one, unless another is as sure.
fn best<T>(all: impl IntoIterator<Item = (Score, T)>) -> Option<(Score, T)> {
    let (mut top, mut tie) = (None::<(Score, T)>, false);
    for it in all {
        let order = top.as_ref().map(|t| it.0.cmp(&t.0));
        if order.is_none_or(|o| o.is_gt()) {
            (top, tie) = (Some(it), false);
        } else if order.is_some_and(|o| o.is_eq()) {
            tie = true;
        }
    }
    top.filter(|_| !tie)
}

/// Which models have moved, with their old paths.
fn trace<'a>(known: &Known, gone: BTreeSet<String>, models: &'a [Model]) -> Vec<(String, &'a Model)> {
    let mark = |m: &Model| (m.bytes, m.modified);
    let lost: BTreeSet<_> = gone.iter().filter_map(|id| known.models.get(id)).collect();
    // Mostly there is none, and then this costs nothing.
    let places: Vec<_> = models.iter().map(|m| (m, !known.models.contains_key(&m.id))).filter(|(m, new)| *new || lost.contains(&mark(m))).collect();
    let mut found = BTreeMap::<&str, (&Model, Vec<(Score, String)>)>::new();
    for old in gone {
        let was = known.models.get(&old);
        let fits = places.iter().filter_map(|(m, new)| {
            let (same, names) = (was == Some(&mark(m)), alike(&old, &m.id));
            // A file that was copied before the first one was deleted is not new, but it is the same.
            (if names > 0 { *new || same } else { *new && same }).then_some(((same, names), *m))
        });
        if let Some((score, m)) = best(fits) {
            found.entry(&m.id).or_insert_with(|| (m, Vec::new())).1.push((score, old));
        }
    }
    found.into_values().filter_map(|(m, all)| Some((best(all)?.1, m))).collect()
}

impl Project {
    /// Let what is kept about models go where their files went. `models` are all there are now.
    /// Answers where models have gone so far, by their old paths. There may be another file at an old path by now.
    pub fn follow(&self, models: &[Model]) -> Result<BTreeMap<String, String>> {
        let file = self.state("known.json");
        let before: Known = read_json(&file).ok().flatten().unwrap_or_default(); // a damaged one is made again
        let mut known = before.clone();
        let here: BTreeMap<_, _> = models.iter().map(|m| (m.id.clone(), (m.bytes, m.modified))).collect();
        let mut gone: BTreeSet<String> = known.models.keys().cloned().collect();
        gone.extend(self.finals()?);
        gone.extend(self.favourites()?);
        gone.extend(self.lasts().into_keys());
        gone.retain(|id| !here.contains_key(id));

        let found = trace(&known, gone, models);
        let moves: BTreeMap<_, _> = found.iter().map(|(old, m)| (old.clone(), m.id.clone())).collect();
        if !moves.is_empty() {
            self.carry(&moves)?;
        }
        for (old, m) in found {
            if known.models.remove(&old) == Some((m.bytes, m.modified)) {
                let _ = fs::rename(self.thumb(&Model { id: old, ..m.clone() }), self.thumb(m)); // it is only drawn again otherwise
            }
        }
        for to in known.moved.values_mut() {
            if let Some(next) = moves.get(to) {
                *to = next.clone();
            }
        }
        known.moved.extend(moves);
        known.moved.retain(|old, to| old != to); // it went back
        known.models.extend(here);
        if known != before {
            self.prepare()?;
            write_json(&file, &known)?;
        }
        Ok(known.moved)
    }

    /// Where a model is that used to have this id, if it has moved.
    pub fn went(&self, id: &str) -> Option<String> {
        let known: Known = read_json(&self.state("known.json")).ok().flatten()?;
        known.moved.get(id).filter(|to| self.model_path(to).is_ok()).cloned()
    }

    /// Follow what moved while the app was closed. Otherwise an agent would not hear that such a model is final.
    pub fn catch_up(&self) {
        if self.state("").is_dir() {
            let _ = self.models().and_then(|m| self.follow(&m));
        }
    }

    fn carry(&self, moves: &BTreeMap<String, String>) -> Result<()> {
        for list in ["final.json", "favourites.json"] {
            let all: BTreeSet<String> = read_json(&self.state(list))?.unwrap_or_default();
            if all.iter().any(|id| moves.contains_key(id)) {
                write_json(&self.state(list), &all.iter().map(|id| moves.get(id).unwrap_or(id)).collect::<BTreeSet<_>>())?;
            }
        }
        let rename = |review: &mut Review| {
            let mut some = false;
            for item in &mut review.items {
                if let Some(to) = moves.get(&item.id) {
                    item.id = to.clone();
                    some = true;
                }
            }
            some
        };
        self.amend(rename)?;
        for file in files(&self.state("done")).filter(|p| ending(p) == "json") {
            let Ok(Some(mut review)) = read_json::<Review>(&file) else { continue };
            let when = file.metadata().and_then(|m| m.modified());
            if rename(&mut review) {
                write_json(&file, &review)?;
                if let Ok(when) = when {
                    let _ = File::options().append(true).open(&file).and_then(|f| f.set_modified(when)); // it tells when an agent took the review
                }
            }
        }
        self.rename_befores(&moves.iter().map(|(old, to)| (hash(old), hash(to))).collect());
        let notices = moves.iter().flat_map(|(old, to)| ["json", "seen"].map(|kind| (self.notice(old, kind), self.notice(to, kind))));
        for (from, to) in notices.chain([(self.state("working"), self.state("working"))]) {
            let Ok(Some(notice)) = read_json::<Notice>(&from) else { continue };
            let Some(id) = moves.get(&notice.id) else { continue };
            if from == to || !to.exists() {
                write_json(&to, &Notice { id: id.clone(), at: notice.at })?;
            }
            if from != to {
                let _ = fs::remove_file(from);
            }
        }
        Ok(())
    }
}
