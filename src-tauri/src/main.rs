#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! The window gets these commands and nothing else: no file access, no shell, no network.
//! It never names a folder either. The user picks one in the system dialog.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use asset_review_core::{Choice, Floor, Item, Model, Project, Sky, PANORAMAS, PICTURES};
use base64::{engine::general_purpose::STANDARD, Engine};
use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};
use tauri::{ipc::Response, webview::PageLoadEvent, window::Color, AppHandle, Emitter, Manager, State, Theme, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

struct Open {
    project: Project,
    _watcher: Option<RecommendedWatcher>,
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
}

#[derive(Serialize)]
struct Folder {
    root: PathBuf,
    title: String,
    choices: Vec<Choice>,
    models: Vec<Model>,
    floors: Vec<Floor>,
    skies: Vec<Sky>,
    #[serde(flatten)]
    status: Status,
}

#[derive(Serialize)]
struct Status {
    finals: Vec<String>,
    listening: bool,
    queued: usize,
}

fn status_of(p: &Project) -> Answer<Status> {
    Ok(Status { finals: p.finals().map_err(say)?.into_iter().collect(), listening: p.listening(), queued: p.queued().map_err(say)? })
}

fn describe(p: &Project) -> Answer<Folder> {
    Ok(Folder { root: p.root().into(), title: p.title(), choices: p.settings.choices.clone(), models: p.models().map_err(say)?, floors: p.floors().map_err(say)?, skies: p.skies().map_err(say)?, status: status_of(p)? })
}

/// Tell the window when models or settings change on disk, once things calm down.
fn watch(app: &AppHandle, project: &Project) -> Option<RecommendedWatcher> {
    let (send, changes) = std::sync::mpsc::channel::<()>();
    let mut watcher = notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
        let Ok(event) = event else { return };
        let ours = |p: &PathBuf| {
            let hidden = p.components().any(|c| c.as_os_str() == ".asset-review");
            !hidden && p.extension().is_some_and(|x| x.eq_ignore_ascii_case("glb") || x == "json")
        };
        if !event.kind.is_access() && event.paths.iter().any(ours) {
            let _ = send.send(());
        }
    })
    .ok()?;
    watcher.watch(project.root(), RecursiveMode::Recursive).ok()?;
    let app = app.clone();
    std::thread::spawn(move || {
        while changes.recv().is_ok() {
            while changes.recv_timeout(Duration::from_millis(500)).is_ok() {}
            let _ = app.emit("changed", ());
        }
    });
    Some(watcher)
}

/// Where the last folder is written down. Tests point ASSET_REVIEW_CONFIG somewhere else.
fn memory(app: &AppHandle) -> Option<PathBuf> {
    let own = std::env::var_os("ASSET_REVIEW_CONFIG").map(PathBuf::from);
    own.or_else(|| app.path().app_config_dir().ok()).map(|d| d.join("last-folder.txt"))
}

fn open(app: &AppHandle, folder: &Path) -> Answer<Folder> {
    let project = Project::open(folder).map_err(say)?;
    let answer = describe(&project)?;
    if let Some(file) = memory(app) {
        let _ = file.parent().map(std::fs::create_dir_all);
        let _ = std::fs::write(file, project.root().to_string_lossy().as_bytes()); // only a convenience
    }
    let watcher = watch(app, &project);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_title(&format!("{} · Asset Review", project.title()));
    }
    *app.state::<Desk>().lock() = Some(Open { project, _watcher: watcher });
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
    let last = memory(&app).and_then(|f| std::fs::read_to_string(f).ok()).map(PathBuf::from).filter(|p| p.is_dir());
    last.map_or(Ok(None), |p| open(&app, &p).map(Some))
}

/// Read settings and models again.
#[tauri::command(async)]
fn reload(desk: State<Desk>) -> Answer<Folder> {
    let fresh = Project::open(desk.project()?.root()).map_err(say)?;
    let answer = describe(&fresh)?;
    if let Some(open) = desk.lock().as_mut() {
        open.project = fresh;
    }
    Ok(answer)
}

#[tauri::command(async)]
fn status(desk: State<Desk>) -> Answer<Status> {
    status_of(&desk.project()?)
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
    status_of(&p)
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
    status_of(&p)
}

#[tauri::command(async)]
fn review_text(desk: State<Desk>, items: Vec<Item>) -> Answer<String> {
    Ok(desk.project()?.text(&items))
}

/// What to tell an agent, with the command that was built next to this program if there is one.
#[tauri::command(async)]
fn agent_guide(desk: State<Desk>) -> Answer<String> {
    let beside = std::env::current_exe().ok().map(|me| me.with_file_name(format!("asset-review{}", std::env::consts::EXE_SUFFIX))).filter(|p| p.is_file());
    Ok(desk.project()?.guide(&beside.map_or("asset-review".into(), |p| format!("\"{}\"", p.display()))))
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
        .invoke_handler(tauri::generate_handler![choose_folder, first_folder, reload, status, read_model, read_thumb, write_thumb, set_final, send_review, review_text, agent_guide, set_theme, choose_floor, remove_floor, size_floor, read_floor, choose_sky, remove_sky, power_sky, read_sky])
        // The window starts hidden, so that it never flashes in the wrong colour.
        .on_page_load(|view, page| {
            if page.event() == PageLoadEvent::Finished {
                let _ = view.window().show();
            }
        })
        .run(tauri::generate_context!())
        .expect("the window could not be opened");
}
