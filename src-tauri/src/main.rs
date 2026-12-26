#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! The window gets these commands and nothing else: no file access, no shell, no network.
//! It never names a folder either. The user picks one in the system dialog.
//!
//! `beside:` addresses give it the textures of a model, and only files inside the open folder.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use model_nudge_core::{is_part, is_state, Ask, Before, Choice, Floor, Item, Look, Model, Photo, Project, Shot, Sky, Work, FORMATS, PANORAMAS, PICTURES};
use base64::{engine::general_purpose::STANDARD, Engine};
use notify::{event::ModifyKind, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};
use tauri::{http, ipc::Response, webview::PageLoadEvent, window::Color, AppHandle, Emitter, Manager, RunEvent, State, Theme, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

struct Open {
    project: Project,
    _watcher: Option<RecommendedWatcher>,
}

#[derive(Default)]
struct Desk(Mutex<Option<Open>>);

/// Pictures that agents want and that the window has not begun yet.
#[derive(Default)]
struct Asks(Mutex<Vec<Ask>>);

impl Asks {
    fn lock(&self) -> MutexGuard<'_, Vec<Ask>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
    /// The window will not take any more pictures of this folder.
    fn drop(&self, project: &Project) {
        self.lock().clear();
        project.drop_asks();
    }
}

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
    formats: Vec<String>,
    /// Where the models are, from the open folder.
    base: String,
    models: Vec<Model>,
    /// Where models went that the user moved, by their old ids.
    moved: BTreeMap<String, String>,
    /// Whether the settings sort the models into groups of their own.
    grouped: bool,
    photos: Vec<Photo>,
    /// What the models were like when they were last sent, for those that have changed since.
    before: BTreeMap<String, Before>,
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
    favourites: Vec<String>,
    /// Finished by an agent, and not looked at yet.
    ready: Vec<String>,
    work: Work,
    listening: bool,
    queued: usize,
}

fn status_of(p: &Project) -> Answer<Status> {
    Ok(Status { finals: p.finals().map_err(say)?.into_iter().collect(), favourites: p.favourites().map_err(say)?.into_iter().collect(), ready: p.ready(), work: p.work().map_err(say)?, listening: p.listening(), queued: p.queued().map_err(say)? })
}

fn describe(p: &Project) -> Answer<Folder> {
    let look = p.look().map_err(say);
    let models = p.models().map_err(say)?;
    let moved = p.follow(&models).unwrap_or_default(); // a folder that cannot be written to opens all the same
    Ok(Folder {
        root: p.root().into(),
        title: p.title(),
        choices: p.settings.choices.clone(),
        formats: p.settings.formats.clone(),
        base: p.base(),
        before: p.befores(&models),
        models,
        moved,
        grouped: !p.settings.groups.is_empty(),
        photos: p.photos(),
        floors: p.floors().map_err(say)?,
        skies: p.skies().map_err(say)?,
        status: status_of(p)?,
        look_trouble: look.as_ref().err().cloned(),
        look: look.ok().flatten(),
    })
}

/// Whether a path that came, went or got another name may be a folder with models. Nothing tells about the files inside it.
fn may_hold_models(project: &Project, path: &Path) -> bool {
    let Ok(short) = path.strip_prefix(project.root()) else { return false };
    let skipped = |name: &str| name.starts_with('.') || project.settings.ignore.iter().any(|i| i == name);
    !short.iter().any(|n| skipped(&n.to_string_lossy())) && (path.is_dir() || !path.exists())
}

/// Tell the window when models, their parts, the folders they are in or the settings change on disk, once things calm down.
/// The message says whether parts did, such as textures. Another one says at once that an agent wants pictures.
fn watch(app: &AppHandle, project: &Project) -> Option<RecommendedWatcher> {
    let (send, changes) = std::sync::mpsc::channel::<bool>();
    let (window, asked) = (app.clone(), project.clone());
    let mut watcher = notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
        let Ok(event) = event else { return };
        if event.kind.is_access() {
            return;
        }
        if event.paths.iter().any(|p| p.extension().is_some_and(|e| e == "json") && is_state(p) && p.parent().is_some_and(|d| d.ends_with("asks"))) {
            let asks = asked.take_asks(); // here, because the window may be busy with a model
            if !asks.is_empty() {
                window.state::<Asks>().lock().extend(asks);
                let _ = window.emit("asked", ());
            }
        }
        let moved = matches!(event.kind, EventKind::Create(_) | EventKind::Remove(_) | EventKind::Modify(ModifyKind::Name(_)));
        for path in event.paths.iter().filter(|p| !is_state(p)) {
            let ending = path.extension().unwrap_or_default().to_string_lossy().to_lowercase();
            if is_part(path) || matches!(ending.as_str(), "json" | "glsl") || FORMATS.contains(&ending.as_str()) {
                let _ = send.send(is_part(path));
            } else if moved && may_hold_models(&asked, path) {
                let _ = send.send(ending.is_empty()); // with an ending it more likely was a file of another program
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

/// Where the last folder is written down. Tests point MODEL_NUDGE_CONFIG somewhere else.
fn memory(app: &AppHandle) -> Option<PathBuf> {
    let own = std::env::var_os("MODEL_NUDGE_CONFIG").map(PathBuf::from);
    own.or_else(|| app.path().app_config_dir().ok()).map(|d| d.join("last-folder.txt"))
}

fn open(app: &AppHandle, folder: &Path) -> Answer<Folder> {
    let project = Project::open(folder).map_err(say)?;
    let answer = describe(&project)?;
    project.tidy(&answer.models);
    if let Some(file) = memory(app) {
        let _ = file.parent().map(std::fs::create_dir_all);
        let _ = std::fs::write(file, project.root().to_string_lossy().as_bytes()); // only a convenience
    }
    let watcher = watch(app, &project);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_title(&format!("{} · Model Nudge", project.title()));
    }
    let last = app.state::<Desk>().lock().replace(Open { project, _watcher: watcher });
    last.inspect(|o| app.state::<Asks>().drop(&o.project));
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
    if let Ok(project) = app.state::<Desk>().project() {
        app.state::<Asks>().drop(&project);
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
fn read_before(desk: State<Desk>, id: String) -> Answer<Response> {
    desk.project()?.read_before(&id).map(Response::new).map_err(say)
}

/// The user prefers the version that was sent, or the new one after all. Apart from `delete_models`, nothing else here changes a model.
#[tauri::command(async)]
fn swap_before(desk: State<Desk>, id: String) -> Answer<Folder> {
    desk.project()?.swap_before(&id).map_err(say)?;
    reload(desk)
}

/// Move files to the recycle bin. Tests point MODEL_NUDGE_BIN at a folder to use in its place.
fn recycle(files: &[PathBuf]) -> Answer<()> {
    if let Some(bin) = std::env::var_os("MODEL_NUDGE_BIN").map(PathBuf::from) {
        return files.iter().try_for_each(|f| std::fs::rename(f, bin.join(f.file_name().unwrap_or_default())).map_err(say));
    }
    let files = files.to_vec();
    // On a thread of its own, because Windows ties its shell to the thread that calls it.
    std::thread::spawn(move || trash::delete_all(files)).join().unwrap_or_else(|_| Err(trash::Error::Unknown { description: "The recycle bin did not answer".into() })).map_err(say)
}

/// The user has confirmed that these models can go.
#[tauri::command(async)]
fn delete_models(desk: State<Desk>, ids: Vec<String>) -> Answer<Folder> {
    let ids: Vec<_> = ids.iter().map(String::as_str).collect();
    desk.project()?.delete(&ids, recycle).map_err(say)?;
    reload(desk)
}

#[tauri::command(async)]
fn photos(desk: State<Desk>) -> Answer<Vec<Photo>> {
    Ok(desk.project()?.photos())
}

#[tauri::command(async)]
fn keep_photo(desk: State<Desk>, id: String, image: String, sides: Vec<(String, String)>) -> Answer<Vec<Photo>> {
    let p = desk.project()?;
    let sides = sides.into_iter().map(|(side, image)| Ok((side, picture(&image)?))).collect::<Answer<Vec<_>>>()?;
    p.keep_photo(&id, &picture(&image)?, &sides).map_err(say)?;
    Ok(p.photos())
}

#[tauri::command(async)]
fn delete_photo(desk: State<Desk>, name: String) -> Answer<Vec<Photo>> {
    let p = desk.project()?;
    recycle(&[p.photo(&name).map_err(say)?])?;
    Ok(p.photos())
}

/// Open the folder of a photo in the file manager, with the photo selected.
#[tauri::command(async)]
fn show_photo(desk: State<Desk>, name: String) -> Answer<()> {
    tauri_plugin_opener::reveal_item_in_dir(desk.project()?.photo(&name).map_err(say)?).map_err(say)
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
fn set_final(desk: State<Desk>, ids: Vec<String>, on: bool) -> Answer<Status> {
    let p = desk.project()?;
    p.set_final(ids.iter().map(String::as_str), on).map_err(say)?;
    status_of(&p)
}

#[tauri::command(async)]
fn set_favourite(desk: State<Desk>, ids: Vec<String>, on: bool) -> Answer<Status> {
    let p = desk.project()?;
    p.set_favourite(ids.iter().map(String::as_str), on).map_err(say)?;
    status_of(&p)
}

/// The user has looked at a model that an agent finished.
#[tauri::command(async)]
fn see(desk: State<Desk>, id: String) -> Answer<Status> {
    let p = desk.project()?;
    p.see(&id).map_err(say)?;
    status_of(&p)
}

/// The pictures that agents want.
#[tauri::command(async)]
fn take_asks(asks: State<Asks>) -> Vec<Ask> {
    std::mem::take(&mut *asks.lock())
}

#[tauri::command(async)]
fn read_draft(desk: State<Desk>, name: String) -> Answer<Response> {
    desk.project()?.read_draft(&name).map(Response::new).map_err(say)
}

/// A picture and what it shows, or what went wrong.
#[tauri::command(async)]
fn answer_ask(desk: State<Desk>, name: String, image: Option<String>, shot: Option<Shot>, trouble: Option<String>) -> Answer<()> {
    let image = image.as_deref().map(picture).transpose()?;
    let answer = image.as_deref().zip(shot).ok_or(trouble.unwrap_or("The app could not take the picture".into()));
    desk.project()?.answer(&name, answer).map_err(say)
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
    let p = desk.project()?;
    p.hand_over(items.iter().map(|i| i.id.as_str())); // it goes to an agent, like a review that is sent
    Ok(p.text(&items))
}

/// The command that was built next to this program, or its name if there is none.
fn command() -> String {
    let beside = std::env::current_exe().ok().map(|me| me.with_file_name(format!("model-nudge{}", std::env::consts::EXE_SUFFIX))).filter(|p| p.is_file());
    beside.map_or("model-nudge".into(), |p| format!("\"{}\"", p.display()))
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
        .manage(Asks::default())
        .invoke_handler(tauri::generate_handler![choose_folder, first_folder, reload, status, read_model, read_before, swap_before, delete_models, photos, keep_photo, delete_photo, show_photo, read_thumb, write_thumb, set_final, set_favourite, see, take_asks, read_draft, answer_ask, send_review, review_text, agent_guide, set_theme, choose_floor, remove_floor, size_floor, read_floor, choose_sky, remove_sky, power_sky, read_sky, read_look_model, look_guide, report_look])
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
            if let (RunEvent::Exit, Ok(project)) = (event, app.state::<Desk>().project()) {
                app.state::<Asks>().drop(&project);
            }
        });
}
