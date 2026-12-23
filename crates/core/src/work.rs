//! How far an agent is with a review, told from what it leaves behind. It does not have to say anything for this.

use std::collections::BTreeSet;

use serde::Serialize;

use crate::before::files;
use crate::floors::ending;
use crate::formats::changed;
use crate::ready::Notice;
use crate::{now, read_json, write_json, Project, Result, Review};

/// Reviews that are taken together get their dates within this time.
const TOGETHER: u64 = 5000;

#[derive(Clone, Debug, Default, Serialize, PartialEq)]
pub struct Work {
    /// Models whose review nobody has taken yet.
    pub sent: Vec<String>,
    /// Models that an agent has taken and not finished, in the order of the review.
    pub queue: Vec<String>,
    /// The one of the queue that it photographed or saved last, unless it has finished another one since.
    pub on: Option<String>,
    /// How many models were in the review, and how many of them are finished.
    pub total: usize,
    pub done: usize,
    /// Milliseconds since the agent last did something that shows here.
    pub quiet: u64,
}

impl Project {
    /// The app remembers which model an agent wanted to see last.
    pub(crate) fn note_work(&self, id: &str) {
        let _ = write_json(&self.state("working"), &Notice { id: id.into(), at: now() });
    }

    pub fn work(&self) -> Result<Work> {
        let finals = self.finals()?;
        let mut work = Work::default();
        for file in self.waiting()? {
            let Ok(Some(review)) = read_json::<Review>(&file) else { continue };
            work.sent.extend(review.items.into_iter().map(|i| i.id));
        }
        // An agent that listens has nothing left to do.
        let mut taken: Vec<_> = files(&self.state("done")).filter(|p| ending(p) == "json").filter_map(|p| Some((changed(&p.metadata().ok()?), p))).collect();
        let newest = taken.iter().map(|(when, _)| *when).max().unwrap_or(0);
        if self.listening() || newest == 0 {
            return Ok(work);
        }
        taken.retain(|(when, _)| when + TOGETHER > newest);
        taken.sort_by(|a, b| a.1.cmp(&b.1));

        let told = |id: &str| ["json", "seen"].iter().filter_map(|k| read_json::<Notice>(&self.notice(id, k)).ok().flatten()).map(|n| n.at).max();
        let (mut finished, mut touched) = (newest, Vec::new());
        let mut known: BTreeSet<_> = work.sent.iter().cloned().collect(); // a new review replaces the old one
        for (_, file) in taken.into_iter().rev() {
            let Ok(Some(review)) = read_json::<Review>(&file) else { continue };
            let mut queue = Vec::new();
            for item in review.items {
                if !known.insert(item.id.clone()) {
                    continue;
                }
                let Ok(model) = self.model(&item.id) else { continue }; // deleted since
                work.total += 1;
                let told = told(&item.id).filter(|at| *at >= review.sent);
                finished = finished.max(told.unwrap_or(0));
                if told.is_some() || finals.contains(&item.id) {
                    work.done += 1;
                } else {
                    touched.push((model.modified, item.id.clone()));
                    queue.push(item.id);
                }
            }
            work.queue.splice(0..0, queue);
        }
        if work.queue.is_empty() {
            return Ok(work);
        }
        let seen = read_json::<Notice>(&self.state("working")).ok().flatten().filter(|n| work.queue.contains(&n.id)).map(|n| (n.at, n.id));
        let last = touched.into_iter().chain(seen).max().filter(|(at, _)| *at > finished);
        work.quiet = now().saturating_sub(last.as_ref().map_or(finished, |(at, _)| *at));
        work.on = last.map(|(_, id)| id);
        Ok(work)
    }
}
