#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! The window gets these commands and nothing else: no file access, no shell, no network.
//! It never names a folder either. The user picks one in the system dialog.
//!
//! `beside:` addresses give it the textures of a model, and only files inside the open folder.
//! The one program it can start is the viewer in the settings of the folder, and the user is asked first.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::Child;
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use asset_review_core::{is_part, Choice, Floor, Eye, Item, Look, Model, Project, Sky, Viewer, FORMATS, PANORAMAS, PICTURES};
use base64::{engine::general_purpose::STANDARD, Engine};
use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};
use tauri::{http, ipc::Response, webview::PageLoadEvent, window::Color, AppHandle, Emitter, Manager, RunEvent, State, Theme, WebviewWindow};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};

struct Open {
    project: Project,
    _watcher: Option<RecommendedWatcher>,
    viewer: Option<Running>,
}

impl Drop for Open {
    /// A viewer closes by itself when there is nothing left to follow.
    fn drop(&mut self) {
        self.project.hide();
    }
}

struct Running {
    program: Child,
    follows: bool,
    front: u64,
}

#[derive(Default)]
struct Desk(Mutex<Option<Open>>);

/// --ground in src/tokens.css, seen for a moment while the window is resized.
const LIGHT: Color = Color(241, 247, 249, 255);
const DARK: Color = Color(17, 29, 32, 255);

type Answer<T> = Result<T, String>;

fn say(e: impl std::fmt::Display) -> String {
    e.to_string()
}

impl Desk {
    fn lock(&self) -> MutexGuard<'_, Option<Open>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
    fn project(&self) -> Answer<Project> {
        self.lock().as_ref().map(|o| o.project.clone()).ok_or_else(|| "Open a folder first".into())
    }

    /// Whether a viewer follows the window, and what went wrong if it has just ended badly.
    fn look_after(&self) -> (bool, Option<String>) {
        let mut desk = self.lock();
        let Some(open) = desk.as_mut() else { return (false, None) };
        let Some(running) = open.viewer.as_mut() else { return (false, None) };
        let bad = match running.program.try_wait() {
            Ok(None) => return (running.follows, None),
            Ok(Some(how)) => !how.success(),
            Err(_) => false,
        };
        open.viewer = None;
        open.project.hide();
        (false, bad.then(|| format!("The viewer stopped because of an error. Its messages are in {}", open.project.viewer_log().display())))
    }
}

#[derive(Serialize)]
struct Folder {
    root: PathBuf,
    title: String,
    choices: Vec<Choice>,
    formats: Vec<String>,
    /// Where the models are, from the open folder.
    base: String,
    /// What the button of the viewer says.
    viewer: Option<String>,
    models: Vec<Model>,
    floors: Vec<Floor>,
    skies: Vec<Sky>,
    /// A look that cannot be read does not keep the folder from opening.
    look: Option<Look>,
    look_trouble: Option<String>,
    #[serde(flatten)]
    status: Status,
}

#[derive(Serialize)]
struct Status {
    finals: Vec<String>,
    listening: bool,
    queued: usize,
    /// A viewer is open and follows the window.
    viewing: bool,
    /// Said once, when a viewer ends badly.
    trouble: Option<String>,
}

fn status_of(desk: &Desk, p: &Project) -> Answer<Status> {
    let (viewing, trouble) = desk.look_after();
    Ok(Status { finals: p.finals().map_err(say)?.into_iter().collect(), listening: p.listening(), queued: p.queued().map_err(say)?, viewing, trouble })
}

fn describe(desk: &Desk, p: &Project) -> Answer<Folder> {
    let look = p.look().map_err(say);
    Ok(Folder {
        root: p.root().into(),
        title: p.title(),
        choices: p.settings.choices.clone(),
        formats: p.settings.formats.clone(),
        base: p.base(),
        viewer: p.settings.viewer.as_ref().map(|v| v.label.clone()),
        models: p.models().map_err(say)?,
        floors: p.floors().map_err(say)?,
        skies: p.skies().map_err(say)?,
        status: status_of(desk, p)?,
        look_trouble: look.as_ref().err().cloned(),
        look: look.ok().flatten(),
    })
}

/// Tell the window when models, their parts or the settings change on disk, once things calm down.
/// The message says whether parts did, such as textures.
fn watch(app: &AppHandle, project: &Project) -> Option<RecommendedWatcher> {
    let (send, changes) = std::sync::mpsc::channel::<bool>();
    let mut watcher = notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
        let Ok(event) = event else { return };
        if event.kind.is_access() {
            return;
        }
        for path in event.paths.iter().filter(|p| !p.components().any(|c| c.as_os_str() == ".asset-review")) {
            let ending = path.extension().unwrap_or_default().to_string_lossy().to_lowercase();
            if is_part(path) || matches!(ending.as_str(), "json" | "glsl") || FORMATS.contains(&ending.as_str()) {
                let _ = send.send(is_part(path));
            }
        }
    })
    .ok()?;
    watcher.watch(project.root(), RecursiveMode::Recursive).ok()?;
    let app = app.clone();
    std::thread::spawn(move || {
        while let Ok(mut parts) = changes.recv() {
            while let Ok(more) = changes.recv_timeout(Duration::from_millis(500)) {
                parts |= more;
            }
            let _ = app.emit("changed", parts);
        }
    });
    Some(watcher)
}

/// A file of the app itself. Tests point ASSET_REVIEW_CONFIG somewhere else.
fn memory(app: &AppHandle, name: &str) -> Option<PathBuf> {
    let own = std::env::var_os("ASSET_REVIEW_CONFIG").map(PathBuf::from);
    own.or_else(|| app.path().app_config_dir().ok()).map(|d| d.join(name))
}

fn open(app: &AppHandle, folder: &Path) -> Answer<Folder> {
    let project = Project::open(folder).map_err(say)?;
    project.hide(); // left by an app that could not close properly
    let answer = describe(&app.state::<Desk>(), &project)?;
    if let Some(file) = memory(app, "last-folder.txt") {
        let _ = file.parent().map(std::fs::create_dir_all);
        let _ = std::fs::write(file, project.root().to_string_lossy().as_bytes()); // only a convenience
    }
    let watcher = watch(app, &project);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_title(&format!("{} · Asset Review", project.title()));
    }
    let old = app.state::<Desk>().lock().replace(Open { project, _watcher: watcher, viewer: None });
    drop(old);
    Ok(answer)
}

#[tauri::command]
async fn choose_folder(app: AppHandle) -> Answer<Option<Folder>> {
    let Some(picked) = app.dialog().file().blocking_pick_folder() else { return Ok(None) };
    open(&app, &picked.into_path().map_err(say)?).map(Some)
}

/// The folder given on the command line, or the one from last time.
#[tauri::command]
async fn first_folder(app: AppHandle) -> Answer<Option<Folder>> {
    if app.state::<Desk>().lock().is_some() {
        return reload(app.state()).map(Some); // the window was reloaded
    }
    if let Some(given) = std::env::args_os().nth(1) {
        return open(&app, Path::new(&given)).map(Some);
    }
    let last = memory(&app, "last-folder.txt").and_then(|f| std::fs::read_to_string(f).ok()).map(PathBuf::from).filter(|p| p.is_dir());
    last.map_or(Ok(None), |p| open(&app, &p).map(Some))
}

/// Read settings and models again.
#[tauri::command(async)]
fn reload(desk: State<Desk>) -> Answer<Folder> {
    let fresh = Project::open(desk.project()?.root()).map_err(say)?;
    let answer = describe(&desk, &fresh)?;
    if let Some(open) = desk.lock().as_mut() {
        open.project = fresh;
    }
    Ok(answer)
}

#[tauri::command(async)]
fn status(desk: State<Desk>) -> Answer<Status> {
    status_of(&desk, &desk.project()?)
}

#[tauri::command(async)]
fn read_model(desk: State<Desk>, id: String) -> Answer<Response> {
    let path = desk.project()?.model_path(&id).map_err(say)?;
    std::fs::read(&path).map(Response::new).map_err(|e| format!("{id}: {e}"))
}

#[tauri::command(async)]
fn read_thumb(desk: State<Desk>, id: String) -> Answer<Option<String>> {
    let p = desk.project()?;
    Ok(p.read_thumb(&p.model(&id).map_err(say)?).map(|d| format!("data:image/png;base64,{}", STANDARD.encode(d))))
}

fn picture(url: &str) -> Answer<Vec<u8>> {
    let data = url.strip_prefix("data:image/").and_then(|u| u.split_once(";base64,")).ok_or("Not a picture")?;
    STANDARD.decode(data.1).map_err(say) // the project checks the kind of picture by its contents
}

#[tauri::command(async)]
fn write_thumb(desk: State<Desk>, id: String, image: String) -> Answer<()> {
    let p = desk.project()?;
    p.write_thumb(&p.model(&id).map_err(say)?, &picture(&image)?).map_err(say)
}

#[tauri::command(async)]
fn set_final(desk: State<Desk>, id: String, on: bool) -> Answer<Status> {
    let p = desk.project()?;
    p.set_final(&id, on).map_err(say)?;
    status_of(&desk, &p)
}

#[derive(Deserialize)]
struct Draft {
    #[serde(flatten)]
    item: Item,
    image: Option<String>,
}

#[tauri::command(async)]
fn send_review(desk: State<Desk>, drafts: Vec<Draft>) -> Answer<Status> {
    let p = desk.project()?;
    let pictures = drafts.iter().map(|d| d.image.as_deref().map(picture).transpose()).collect::<Answer<Vec<_>>>()?;
    p.send(drafts.into_iter().map(|d| d.item).collect(), pictures).map_err(say)?;
    status_of(&desk, &p)
}

#[tauri::command(async)]
fn review_text(desk: State<Desk>, items: Vec<Item>) -> Answer<String> {
    Ok(desk.project()?.text(&items))
}

/// The command that was built next to this program, or its name if there is none.
fn command() -> String {
    let beside = std::env::current_exe().ok().map(|me| me.with_file_name(format!("asset-review{}", std::env::consts::EXE_SUFFIX))).filter(|p| p.is_file());
    beside.map_or("asset-review".into(), |p| format!("\"{}\"", p.display()))
}

#[tauri::command(async)]
fn agent_guide(desk: State<Desk>) -> Answer<String> {
    Ok(desk.project()?.guide(&command()))
}

#[tauri::command(async)]
fn look_guide(desk: State<Desk>) -> Answer<String> {
    Ok(desk.project()?.look_guide(&command()))
}

#[tauri::command(async)]
fn report_look(desk: State<Desk>, text: String, image: Option<String>) -> Answer<()> {
    let image = image.as_deref().map(picture).transpose()?;
    desk.project()?.report_look(&text, image.as_deref()).map_err(say)
}

#[derive(Serialize)]
struct Floors {
    floors: Vec<Floor>,
    chosen: Option<String>,
}

/// The user picks a picture or a model, wherever it is.
#[tauri::command]
async fn choose_floor(app: AppHandle) -> Answer<Option<Floors>> {
    let p = app.state::<Desk>().project()?;
    let kinds: Vec<_> = PICTURES.into_iter().chain(["glb"]).collect();
    let Some(picked) = app.dialog().file().add_filter("Pictures and models", &kinds).blocking_pick_file() else { return Ok(None) };
    let id = p.add_floor(&picked.into_path().map_err(say)?).map_err(say)?;
    Ok(Some(Floors { floors: p.floors().map_err(say)?, chosen: Some(id) }))
}

#[tauri::command(async)]
fn remove_floor(desk: State<Desk>, id: String) -> Answer<Floors> {
    let p = desk.project()?;
    p.remove_floor(&id).map_err(say)?;
    Ok(Floors { floors: p.floors().map_err(say)?, chosen: None })
}

#[tauri::command(async)]
fn size_floor(desk: State<Desk>, id: String, size: f64) -> Answer<()> {
    desk.project()?.size_floor(&id, size).map_err(say)
}

#[tauri::command(async)]
fn read_floor(desk: State<Desk>, id: String, part: String) -> Answer<Response> {
    desk.project()?.read_floor(&id, &part).map(Response::new).map_err(say)
}

#[derive(Serialize)]
struct Skies {
    skies: Vec<Sky>,
    chosen: Option<String>,
}

/// The user picks a picture of a sky, wherever it is.
#[tauri::command]
async fn choose_sky(app: AppHandle) -> Answer<Option<Skies>> {
    let p = app.state::<Desk>().project()?;
    let Some(picked) = app.dialog().file().add_filter("360° pictures", &PANORAMAS).blocking_pick_file() else { return Ok(None) };
    let id = p.add_sky(&picked.into_path().map_err(say)?).map_err(say)?;
    Ok(Some(Skies { skies: p.skies().map_err(say)?, chosen: Some(id) }))
}

#[tauri::command(async)]
fn remove_sky(desk: State<Desk>, id: String) -> Answer<Skies> {
    let p = desk.project()?;
    p.remove_sky(&id).map_err(say)?;
    Ok(Skies { skies: p.skies().map_err(say)?, chosen: None })
}

#[tauri::command(async)]
fn power_sky(desk: State<Desk>, id: String, power: f64) -> Answer<()> {
    desk.project()?.power_sky(&id, power).map_err(say)
}

#[tauri::command(async)]
fn read_sky(desk: State<Desk>, id: String) -> Answer<Response> {
    desk.project()?.read_sky(&id).map(Response::new).map_err(say)
}

/// The commands that the user allowed, by folder. They are kept away from the folder, which may come from somebody else.
fn allowed(app: &AppHandle) -> BTreeMap<String, Vec<String>> {
    let text = memory(app, "viewers.json").and_then(|f| std::fs::read_to_string(f).ok());
    text.and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

fn allow(app: &AppHandle, folder: &str, viewer: &Viewer) -> Answer<()> {
    let mut all = allowed(app);
    all.insert(folder.into(), viewer.command.clone());
    let Some(file) = memory(app, "viewers.json") else { return Ok(()) };
    file.parent().map_or(Ok(()), std::fs::create_dir_all).map_err(say)?;
    std::fs::write(file, serde_json::to_string_pretty(&all).map_err(say)?).map_err(say)
}

/// Start the viewer of the folder, or bring it to the front if it is following already.
#[tauri::command]
async fn open_viewer(app: AppHandle, window: WebviewWindow, eye: Eye) -> Answer<Status> {
    let desk = app.state::<Desk>();
    let p = desk.project()?;
    let Some(viewer) = p.settings.viewer.clone() else { return Err("This folder has no viewer".into()) };
    if desk.look_after().0 {
        if let Some(running) = desk.lock().as_mut().and_then(|o| o.viewer.as_mut()) {
            running.front += 1;
            p.show(&eye, running.front).map_err(say)?;
        }
        return status_of(&desk, &p);
    }
    let folder = p.root().to_string_lossy().into_owned();
    if allowed(&app).get(&folder) != Some(&viewer.command) {
        let question = format!("The settings of this folder want to start a program on your computer:\n\n{}\n\nAllow it only if you trust whoever made the folder.", viewer.command.join(" "));
        let answer = app.dialog().message(question).title("Start this program?").parent(&window).buttons(MessageDialogButtons::OkCancelCustom("Start it".into(), "Cancel".into())).blocking_show();
        if !answer {
            return status_of(&desk, &p);
        }
        allow(&app, &folder, &viewer)?;
    }
    p.show(&eye, 1).map_err(say)?;
    let log = std::fs::File::create(p.viewer_log()).map_err(say)?;
    let mut command = p.viewer_command(&eye.id).map_err(say)?;
    command.stdin(std::process::Stdio::null()).stdout(log.try_clone().map_err(say)?).stderr(log);
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut command, 0x0800_0000); // no console window
    let program = command.spawn().map_err(|e| {
        p.hide();
        format!("{} could not start: {e}", command.get_program().to_string_lossy())
    })?;
    if let Some(open) = desk.lock().as_mut().filter(|o| o.project.root() == p.root()) {
        open.viewer = Some(Running { program, follows: viewer.follows(), front: 1 });
    }
    status_of(&desk, &p)
}

/// The window shows something else now.
#[tauri::command(async)]
fn follow(desk: State<Desk>, eye: Eye) -> Answer<()> {
    let front = desk.lock().as_ref().and_then(|o| o.viewer.as_ref()).filter(|v| v.follows).map(|v| v.front);
    front.map_or(Ok(()), |front| desk.project()?.show(&eye, front).map_err(say))
}

/// Answers `beside:` addresses, whose path starts at the open folder.
fn beside(app: &AppHandle, path: &str) -> http::Response<Vec<u8>> {
    let short = percent_encoding::percent_decode_str(path.trim_start_matches('/')).decode_utf8_lossy();
    let file = app.state::<Desk>().project().ok().and_then(|p| p.part(&short).ok());
    let kind = match file.as_deref().and_then(Path::extension).map(|e| e.to_string_lossy().to_lowercase()).as_deref() {
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        Some("bmp") => "image/bmp",
        _ => "application/octet-stream",
    };
    let data = file.and_then(|f| std::fs::read(f).ok());
    let answer = http::Response::builder().status(if data.is_some() { 200 } else { 404 });
    let answer = answer.header("Content-Type", kind).header("Cache-Control", "no-store").header("Access-Control-Allow-Origin", "*");
    answer.body(data.unwrap_or_default()).unwrap_or_default()
}

/// A model that the look of the folder puts in the distance.
#[tauri::command(async)]
fn read_look_model(desk: State<Desk>, name: String) -> Answer<Response> {
    desk.project()?.look_model(&name).map(Response::new).map_err(say)
}

/// Dress the frame of the window like the page.
#[tauri::command]
fn set_theme(window: WebviewWindow, chosen: String, dark: bool) -> Answer<()> {
    let fixed = match chosen.as_str() {
        "light" => Some(Theme::Light),
        "dark" => Some(Theme::Dark),
        _ => None,
    };
    window.set_theme(fixed).map_err(say)?;
    let back = if dark { DARK } else { LIGHT };
    window.set_background_color(Some(back)).map_err(say)
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(Desk::default())
        .invoke_handler(tauri::generate_handler![choose_folder, first_folder, reload, status, read_model, read_thumb, write_thumb, set_final, send_review, review_text, agent_guide, set_theme, choose_floor, remove_floor, size_floor, read_floor, choose_sky, remove_sky, power_sky, read_sky, open_viewer, follow, read_look_model, look_guide, report_look])
        .register_asynchronous_uri_scheme_protocol("beside", |context, request, answer| {
            let app = context.app_handle().clone();
            std::thread::spawn(move || answer.respond(beside(&app, request.uri().path())));
        })
        // The window starts hidden, so that it never flashes in the wrong colour.
        .on_page_load(|view, page| {
            if page.event() == PageLoadEvent::Finished {
                let _ = view.window().show();
            }
        })
        .build(tauri::generate_context!())
        .expect("the window could not be opened")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                app.state::<Desk>().lock().take();
            }
        });
}
