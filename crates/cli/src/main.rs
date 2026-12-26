//! What an agent runs. Reviews arrive as plain text on standard output.

use std::collections::BTreeMap;
use std::ffi::OsString;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::ExitCode;

use model_nudge_core::{Place, Project, Shot, Wish};

const HELP: &str = "\
model-nudge: hear what a reviewer wants changed in a folder of 3D models

  model-nudge next [folder]     wait for a review, print it and exit
  model-nudge done <model>...   tell the reviewer that these models are finished
  model-nudge picture <model>   get a picture of a model from the app that is open
  model-nudge final [folder]    list the approved models, which nobody should change
  model-nudge models [folder]   list every model
  model-nudge look [folder]     print how to make the app show the models as a game does

  --now     with next: do not wait if there is nothing yet
  --json    print JSON instead of text

A model is the path of its file. The one it had before the reviewer moved it works too. Without a folder, the project is looked for in the current folder and above it.

With picture. Whatever you leave out is as in the last review of the model:

  --from <place>    where the camera stands: front, back, left, right, top, or a point such as 1.5,1,2
  --at <point>      what it looks at. With a new place, the middle of the model
  --light <name>    a light of the app or of the look of the project
  --channel <name>  final, color, normal, rough, metal, ao or wire
  --before          show the version that was sent, not the one of now
  --draft <file>    show this file in place of the model, which stays as it is
  --out <file.jpg>  where to put the picture. Otherwise it is deleted after a day

Points are in metres, along the axes of glTF: Y is up and the front is towards Z. Left and right are as seen from the front.
The answer says where the camera was and how big the model is, to go closer from there. The window does not change meanwhile.
";

type Answer<T> = Result<T, String>;
const VALUES: [&str; 6] = ["--from", "--at", "--light", "--channel", "--draft", "--out"];

fn say(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn point(text: &str) -> Option<[f64; 3]> {
    let all: Vec<f64> = text.split(',').map(|n| n.trim().parse().ok().filter(|n: &f64| n.is_finite())).collect::<Option<_>>()?;
    all.try_into().ok()
}

fn done(files: &[OsString]) -> Answer<String> {
    let mut out = String::new();
    for file in files {
        let (project, id) = Project::of(Path::new(file)).map_err(say)?;
        let changed = project.finish(&id).map_err(say)?;
        out += &format!("The reviewer sees that {id} is ready.\n");
        let place = |id: &str| project.models_dir().join(id).components().collect::<PathBuf>().display().to_string();
        if !Path::new(file).exists() {
            out += &format!("The reviewer has moved it. Its file is now {}\n", place(&id));
        } else if let Some(to) = project.went(&id) {
            out += &format!("But the reviewer had moved the model that was here, to {}\nIf this is the same one, save it there, delete this copy and run done again with that path.\n", place(&to));
        }
        if !changed {
            out += "But the file is still the one that was sent. If you changed the model, save it there.\n";
        }
    }
    Ok(out)
}

fn picture(file: &Path, before: bool, json: bool, mut set: BTreeMap<String, OsString>) -> Answer<String> {
    let (project, model) = Project::of(file).map_err(say)?;
    let out = set.remove("--out").map(PathBuf::from);
    if out.as_ref().is_some_and(|o| !o.extension().is_some_and(|e| e.eq_ignore_ascii_case("jpg") || e.eq_ignore_ascii_case("jpeg"))) {
        return Err("--out needs a name that ends in .jpg".into());
    }
    let draft = set.remove("--draft").map(PathBuf::from);
    let mut word = |name: &str| set.remove(name).map(|v| v.to_string_lossy().into_owned());
    let from = word("--from").map(|t| point(&t).map_or(Place::Side(t), Place::Point));
    let at = word("--at").map(|t| point(&t).ok_or(format!("\"{t}\" is not a point. Write it as 1.5,1,2"))).transpose()?;
    let (kept, shot) = project.photograph(&Wish { model, from, at, light: word("--light"), channel: word("--channel"), before, draft }).map_err(say)?;
    let path = match out {
        Some(to) => {
            let at = |e| format!("{}: {e}", to.display());
            to.parent().map_or(Ok(()), fs::create_dir_all).map_err(at)?;
            fs::copy(&kept, &to).map_err(at)?; // it may be on another disk
            let _ = fs::remove_file(&kept);
            to
        }
        None => kept,
    };
    if json {
        return serde_json::to_string_pretty(&serde_json::json!({ "picture": path, "view": shot.view, "low": shot.low, "high": shot.high, "triangles": shot.triangles })).map(|t| t + "\n").map_err(say);
    }
    let Shot { view, low, high, triangles } = shot;
    let list = |a: &[f64; 3]| a.iter().map(|n| format!("{n:.3}")).collect::<Vec<_>>().join(", ");
    Ok(format!(
        "picture: {}\nview: camera at ({}) looking at ({}), glTF axes, {} light, {} channel\nmodel: from ({}) to ({}), {triangles} triangles\n",
        path.display(), list(&view.camera), list(&view.target), view.light, view.channel, list(&low), list(&high)
    ))
}

fn run() -> Answer<String> {
    let (mut words, mut now, mut json, mut before, mut set) = (Vec::new(), false, false, false, BTreeMap::new());
    let mut args = std::env::args_os().skip(1);
    while let Some(arg) = args.next() {
        match arg.to_str() {
            Some("--now") => now = true,
            Some("--json") => json = true,
            Some("--before") => before = true,
            Some("--help" | "-h") => return Ok(HELP.into()),
            Some("--version" | "-V") => return Ok(format!("model-nudge {}\n", env!("CARGO_PKG_VERSION"))),
            Some(name) if VALUES.contains(&name) => {
                let Some(value) = args.next() else { return Err(format!("{name} needs something after it\n\n{HELP}")) };
                set.insert(name.to_string(), value);
            }
            Some(flag) if flag.starts_with('-') => return Err(format!("There is no option {flag}\n\n{HELP}")),
            _ => words.push(arg),
        }
    }
    let command = words.first().and_then(|w| w.to_str()).unwrap_or("").to_string();
    if command != "picture" && (before || !set.is_empty()) {
        return Err(format!("--before and the options with a value only go with picture\n\n{HELP}"));
    }
    match (command.as_str(), words.len()) {
        ("done", 2..) => return done(&words[1..]),
        ("picture", 2) => return picture(Path::new(&words[1]), before, json, set),
        ("next" | "final" | "models" | "look", ..=2) => {}
        _ => return Err(HELP.into()),
    }
    let project = match words.get(1) {
        Some(folder) => Project::open(&PathBuf::from(folder)),
        None => std::env::current_dir().map_err(say).and_then(|d| Ok(Project::find(&d)))?,
    }
    .map_err(say)?;
    let as_json = |v: serde_json::Result<String>| v.map(|t| t + "\n").map_err(say);
    let lines = |v: Vec<String>| v.into_iter().map(|l| l + "\n").collect::<String>();
    if matches!(command.as_str(), "next" | "final") {
        project.catch_up();
    }
    match command.as_str() {
        "next" => {
            let reviews = if now { project.take() } else { project.wait() }.map_err(say)?;
            if json {
                return as_json(serde_json::to_string_pretty(&reviews));
            }
            if reviews.is_empty() {
                return Ok(String::new());
            }
            let me = std::env::current_exe().map_or("model-nudge".into(), |p| format!("\"{}\"", p.display()));
            Ok(reviews.iter().map(|r| project.text(&r.items)).collect::<Vec<_>>().join("\n") + &project.help(&me))
        }
        "look" => Ok(project.look_manual()),
        "final" => {
            let finals = project.finals().map_err(say)?;
            if json { as_json(serde_json::to_string_pretty(&finals)) } else { Ok(lines(finals.into_iter().collect())) }
        }
        _ => {
            let models = project.models().map_err(say)?;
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
