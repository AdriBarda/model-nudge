//! What an agent runs. Reviews arrive as plain text on standard output.

use std::io::Write;
use std::path::PathBuf;
use std::process::ExitCode;

use asset_review_core::Project;

const HELP: &str = "\
asset-review: hear what a reviewer wants changed in a folder of 3D models

  asset-review next [folder]     wait for a review, print it and exit
  asset-review final [folder]    list the approved models, which nobody should change
  asset-review models [folder]   list every model
  asset-review look [folder]     print how to make the app show the models as a game does

  --now     with next: do not wait if there is nothing yet
  --json    print JSON instead of text

Without a folder, the project is looked for in the current folder and above it.
";

fn run() -> Result<String, String> {
    let (mut words, mut now, mut json) = (Vec::new(), false, false);
    for arg in std::env::args_os().skip(1) {
        match arg.to_str() {
            Some("--now") => now = true,
            Some("--json") => json = true,
            Some("--help" | "-h") => return Ok(HELP.into()),
            Some("--version" | "-V") => return Ok(format!("asset-review {}\n", env!("CARGO_PKG_VERSION"))),
            Some(flag) if flag.starts_with('-') => return Err(format!("There is no option {flag}\n\n{HELP}")),
            _ => words.push(arg),
        }
    }
    let command = words.first().and_then(|w| w.to_str()).unwrap_or("").to_string();
    if words.len() > 2 || !matches!(command.as_str(), "next" | "final" | "models" | "look") {
        return Err(HELP.into());
    }
    let project = match words.get(1) {
        Some(folder) => Project::open(&PathBuf::from(folder)),
        None => std::env::current_dir().map_err(|e| e.to_string()).and_then(|d| Ok(Project::find(&d)))?,
    }
    .map_err(|e| e.to_string())?;
    let as_json = |v: serde_json::Result<String>| v.map(|t| t + "\n").map_err(|e| e.to_string());
    let lines = |v: Vec<String>| v.into_iter().map(|l| l + "\n").collect::<String>();
    match command.as_str() {
        "next" => {
            let reviews = if now { project.take() } else { project.wait() }.map_err(|e| e.to_string())?;
            if json {
                return as_json(serde_json::to_string_pretty(&reviews));
            }
            Ok(reviews.iter().map(|r| project.text(&r.items)).collect::<Vec<_>>().join("\n"))
        }
        "look" => Ok(project.look_manual()),
        "final" => {
            let finals = project.finals().map_err(|e| e.to_string())?;
            if json { as_json(serde_json::to_string_pretty(&finals)) } else { Ok(lines(finals.into_iter().collect())) }
        }
        _ => {
            let models = project.models().map_err(|e| e.to_string())?;
            if json { as_json(serde_json::to_string_pretty(&models)) } else { Ok(lines(models.into_iter().map(|m| m.id).collect())) }
        }
    }
}

fn main() -> ExitCode {
    match run() {
        Ok(text) => {
            let mut out = std::io::stdout();
            if out.write_all(text.as_bytes()).and_then(|_| out.flush()).is_err() {
                return ExitCode::FAILURE;
            }
            ExitCode::SUCCESS
        }
        Err(text) => {
            eprintln!("{}", text.trim_end());
            ExitCode::FAILURE
        }
    }
}
