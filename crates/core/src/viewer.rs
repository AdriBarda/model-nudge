//! A program of the user's own, such as their game engine, that shows the same model as the window.
//!
//! The app starts it and keeps `.asset-review/view.json` up to date. The program reads that file as often as it draws
//! and closes when the file is gone, so it can be written for any engine.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::{plain, refuse, write_json, Error, Project, Result, SETTINGS};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Viewer {
    /// What the button says.
    #[serde(default = "label")]
    pub label: String,
    /// The program and its arguments. `{model}`, `{view}` and `{folder}` stand for paths.
    pub command: Vec<String>,
}

fn label() -> String {
    "View in engine".into()
}

impl Viewer {
    pub(crate) fn check(&self) -> Result<()> {
        if self.command.first().is_none_or(|c| c.trim().is_empty()) || self.label.trim().is_empty() {
            return refuse(format!("\"viewer\" in {SETTINGS} needs a label and a command"));
        }
        Ok(())
    }

    /// Whether the program reads the view file. The others are started again for every model.
    pub fn follows(&self) -> bool {
        self.command.iter().any(|word| word.contains("{view}"))
    }
}

/// What the window shows. Metres, Y up, in the space of the model.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Eye {
    pub id: String,
    /// Grows when the model or one of its parts changes.
    pub modified: u64,
    pub camera: [f64; 3],
    pub target: [f64; 3],
    /// From top to bottom, in degrees.
    pub fov: f64,
}

#[derive(Serialize)]
struct Shown<'a> {
    model: PathBuf,
    #[serde(flatten)]
    eye: &'a Eye,
    /// Grows when the user asks to see the program.
    front: u64,
}

impl Project {
    fn view_file(&self) -> PathBuf {
        self.state("view.json")
    }

    /// Where the program leaves its messages.
    pub fn viewer_log(&self) -> PathBuf {
        self.state("viewer.log")
    }

    /// The program of the settings, ready to start with a model.
    pub fn viewer_command(&self, id: &str) -> Result<Command> {
        let Some(viewer) = &self.settings.viewer else { return refuse(format!("There is no \"viewer\" in {SETTINGS}")) };
        let (model, view) = (plain(self.model_path(id)?), self.view_file());
        let fill = |word: &String| {
            let word = word.replace("{folder}", &self.root.to_string_lossy()).replace("{view}", &view.to_string_lossy());
            word.replace("{model}", &model.to_string_lossy())
        };
        let mut words = viewer.command.iter().map(fill);
        let program = words.next().unwrap_or_default();
        // A path starts at the project. A plain name is looked for where the system keeps programs.
        let program = if Path::new(&program).components().count() > 1 { self.root.join(program) } else { program.into() };
        let mut command = Command::new(program);
        command.args(words).current_dir(&self.root);
        Ok(command)
    }

    pub fn show(&self, eye: &Eye, front: u64) -> Result<()> {
        if eye.camera.iter().chain(&eye.target).chain([&eye.fov]).any(|n| !n.is_finite()) {
            return refuse("The view is not valid");
        }
        self.prepare()?;
        let shown = Shown { model: plain(self.model_path(&eye.id)?), eye, front };
        let mut left = 10;
        loop {
            match write_json(&self.view_file(), &shown) {
                // Windows does not replace a file at the instant that another program reads it.
                Err(Error::Io(..)) if left > 0 => left -= 1,
                done => return done,
            }
            std::thread::sleep(Duration::from_millis(3));
        }
    }

    /// Take the view away, which tells the program to close.
    pub fn hide(&self) {
        let _ = std::fs::remove_file(self.view_file());
    }
}
