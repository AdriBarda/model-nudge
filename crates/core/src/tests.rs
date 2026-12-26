use super::*;
use std::sync::atomic::{AtomicU32, Ordering};

struct Folder(PathBuf);
impl Folder {
    fn new() -> Folder {
        static NEXT: AtomicU32 = AtomicU32::new(0);
        let dir = std::env::temp_dir().join(format!("model-nudge-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
        fs::create_dir_all(&dir).unwrap();
        Folder(dir)
    }
    fn put(&self, name: &str, data: &str) -> &Self {
        let path = self.0.join(name);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, data).unwrap();
        self
    }
    fn open(&self) -> Project {
        Project::open(&self.0).unwrap()
    }
}
impl Drop for Folder {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

const JPEG: &[u8] = &[0xff, 0xd8, 0xff, 0xe0];

fn item(id: &str, note: &str) -> Item {
    Item { id: id.into(), note: note.into(), choices: BTreeMap::new(), view: None, picture: None }
}

#[test]
fn finds_models_and_names_them() {
    let f = Folder::new();
    f.put("oak_chair.glb", "x").put("props/big-barrel.GLB", "xy").put("notes.txt", "").put("node_modules/a.glb", "").put(".cache/b.glb", "");
    let all = f.open().models().unwrap();
    let seen: Vec<_> = all.iter().map(|m| (m.id.as_str(), m.title.as_str(), m.group.as_str(), m.bytes)).collect();
    assert_eq!(seen, [("oak_chair.glb", "Oak chair", "", 1), ("props/big-barrel.GLB", "Big barrel", "Props", 2)]);
    for m in &all {
        assert_eq!(&f.open().model(&m.id).unwrap(), m);
    }
}

#[test]
fn settings_choose_folder_and_choices() {
    let f = Folder::new();
    f.put("art/a.glb", "").put("b.glb", "").put(SETTINGS, r#"{"title":"Shop","models":"art","choices":[{"id":"lods","label":"Add LODs","on":"add them","off":"skip them"}]}"#);
    let p = f.open();
    assert_eq!(p.title(), "Shop");
    assert_eq!(p.models().unwrap().len(), 1);
    assert!(p.text(&[item("a.glb", "x")]).contains("lods: skip them"));
}

#[test]
fn broken_settings_are_reported() {
    let f = Folder::new();
    f.put(SETTINGS, "{");
    assert!(Project::open(&f.0).unwrap_err().to_string().contains("not valid"));
    f.put(SETTINGS, r#"{"models":"../elsewhere"}"#);
    assert!(Project::open(&f.0).unwrap_err().to_string().contains("inside the project"));
}

#[test]
fn ids_cannot_leave_the_project() {
    let f = Folder::new();
    f.put("in/a.glb", "").put("secret.glb", "").put("in/readme.txt", "").put(SETTINGS, r#"{"models":"in"}"#);
    let p = f.open();
    assert!(p.model_path("a.glb").is_ok());
    let outside = f.0.join("secret.glb");
    for id in ["../secret.glb", "..\\secret.glb", "readme.txt", "", "missing.glb", outside.to_str().unwrap(), "./../secret.glb", "/secret.glb"] {
        assert!(p.model_path(id).is_err(), "{id} was let through");
    }
}

#[test]
fn final_models_are_locked_and_kept() {
    let f = Folder::new();
    f.put("a.glb", "").put("b.glb", "");
    let p = f.open();
    p.set_final(["b.glb"], true).unwrap();
    p.set_final(["a.glb"], true).unwrap();
    assert!(p.set_final(["nope.glb"], true).is_err());
    assert_eq!(fs::read_to_string(f.0.join(".model-nudge/final.json")).unwrap(), "[\n  \"a.glb\",\n  \"b.glb\"\n]\n");
    assert!(p.send(vec![item("a.glb", "x")], vec![]).unwrap_err().to_string().contains("is final"));
    p.set_final(["a.glb"], false).unwrap();
    assert!(p.send(vec![item("a.glb", "x")], vec![]).is_ok());
    assert!(fs::read_to_string(f.0.join(".model-nudge/.gitignore")).unwrap().contains("!final.json"));
}

#[test]
fn several_models_become_final_together() {
    let f = Folder::new();
    f.put("a.glb", "").put("b.glb", "").put("c.glb", "");
    let p = f.open();
    let finals = |p: &Project| p.finals().unwrap().into_iter().collect::<Vec<_>>();
    p.set_final(["c.glb"], true).unwrap();
    assert!(p.set_final(["a.glb", "nope.glb"], true).is_err());
    assert_eq!(finals(&p), ["c.glb"], "all or none");
    p.set_final(["b.glb", "a.glb", "c.glb"], true).unwrap();
    assert_eq!(finals(&p), ["a.glb", "b.glb", "c.glb"]);
    p.set_final(["a.glb", "c.glb"], false).unwrap();
    assert_eq!(finals(&p), ["b.glb"]);
}

#[test]
fn favourites_are_a_list_of_their_own() {
    let f = Folder::new();
    f.put("a.glb", "").put("b.glb", "").put("sub/c.glb", "");
    let p = f.open();
    assert!(p.favourites().unwrap().is_empty());
    assert!(p.set_favourite(["a.glb", "nope.glb"], true).is_err() && p.favourites().unwrap().is_empty(), "all or none");
    p.set_favourite(["sub/c.glb", "a.glb"], true).unwrap();
    assert_eq!(fs::read_to_string(f.0.join(".model-nudge/favourites.json")).unwrap(), "[\n  \"a.glb\",\n  \"sub/c.glb\"\n]\n");
    p.set_final(["a.glb"], true).unwrap();
    assert_eq!((p.favourites().unwrap().len(), p.finals().unwrap().len()), (2, 1), "a final model can be one too");
    assert!(p.send(vec![item("sub/c.glb", "x")], vec![]).is_ok(), "and a favourite can still change");
    fs::remove_file(f.0.join("sub/c.glb")).unwrap();
    p.set_favourite(["sub/c.glb"], false).unwrap();
    assert_eq!(p.favourites().unwrap().into_iter().collect::<Vec<_>>(), ["a.glb"], "one that is gone can leave");
}

/// Stands in for the recycle bin.
fn throw(files: &[PathBuf]) -> std::result::Result<(), String> {
    files.iter().try_for_each(|f| fs::remove_file(f).map_err(|e| e.to_string()))
}

#[test]
fn models_can_be_deleted_together() {
    let f = Folder::new();
    f.put("a.glb", "").put("b.glb", "").put("sub/c.glb", "").put("d.glb", "");
    let p = f.open();
    let left = |p: &Project| p.models().unwrap().into_iter().map(|m| m.id).collect::<Vec<_>>();
    p.set_final(["b.glb"], true).unwrap();
    for bad in [&["a.glb", "b.glb"][..], &["a.glb", "nope.glb"], &["a.glb", "../a.glb"], &[]] {
        assert!(p.delete(bad, |_| panic!("nothing may go")).is_err(), "{bad:?}");
    }
    assert_eq!(left(&p).len(), 4, "all or none");
    p.delete(&["a.glb", "sub/c.glb"], throw).unwrap();
    assert_eq!(left(&p), ["b.glb", "d.glb"]);
    assert!(p.delete(&["d.glb"], |_| Err("The bin is full".into())).unwrap_err().to_string().contains("full"));
    assert_eq!(left(&p), ["b.glb", "d.glb"]);
}

#[test]
fn a_deleted_model_takes_only_its_own_data_along() {
    let f = Folder::new();
    f.put("lamp.gltf", r#"{"buffers":[{"uri":"lamp.bin"}]}"#).put("lamp.bin", "").put("lamp_color.png", "").put("lamp.glb", "");
    f.put("tall lamp.gltf", "{}").put("tall lamp.bin", "").put("tall lamp_far.gltf", r#"{"buffers":[{"uri":"tall%20lamp.bin"}]}"#);
    f.put("chair.obj", "").put("chair.mtl", "").put("chair.bin", "");
    let p = f.open();
    let goes = |ids: &[&str]| {
        let mut names = Vec::new();
        let _ = p.delete(ids, |files| {
            names = files.iter().map(|f| f.file_name().unwrap().to_string_lossy().into_owned()).collect();
            Err("only asking".into())
        });
        names
    };
    assert_eq!(goes(&["lamp.gltf"]), ["lamp.bin", "lamp.gltf"]);
    assert_eq!(goes(&["lamp.glb"]), ["lamp.glb"]);
    assert_eq!(goes(&["chair.obj"]), ["chair.mtl", "chair.obj"]);
    assert_eq!(goes(&["tall lamp.gltf"]), ["tall lamp.gltf"], "another model reads the data");
    assert_eq!(goes(&["tall lamp.gltf", "tall lamp_far.gltf"]), ["tall lamp.bin", "tall lamp.gltf", "tall lamp_far.gltf"]);
}

#[test]
fn a_deleted_model_leaves_the_reviews_that_wait() {
    let f = Folder::new();
    f.put("a.glb", "").put("b.glb", "");
    let p = f.open();
    p.send(vec![item("a.glb", "wider")], vec![]).unwrap();
    p.send(vec![item("a.glb", "taller"), item("b.glb", "darker")], vec![]).unwrap();
    p.delete(&["a.glb"], throw).unwrap();
    assert_eq!(p.queued().unwrap(), 1, "a review without models goes too");
    assert_eq!(p.work().unwrap().sent, ["b.glb"]);
    let taken = p.take().unwrap();
    assert_eq!(taken.iter().map(|r| r.items.iter().map(|i| i.id.as_str()).collect::<Vec<_>>()).collect::<Vec<_>>(), [["b.glb"]]);
    assert_eq!(inside(&f, "inbox"), 0, "and nothing is left behind");
}

#[test]
fn photos_are_named_after_the_model() {
    const PNG: &[u8] = b"\x89PNG\r\n";
    let f = Folder::new();
    f.put("props/oak_crate.glb", "").put("lamp.v2.glb", "").put("secret.png", "");
    let p = f.open();
    assert!(p.photos().is_empty());
    assert!(p.keep_photo("props/oak_crate.glb", JPEG, &[]).is_err() && p.keep_photo("gone.glb", PNG, &[]).is_err());
    assert_eq!(p.keep_photo("props/oak_crate.glb", PNG, &[]).unwrap(), "oak_crate.png");
    assert_eq!(p.keep_photo("props/oak_crate.glb", PNG, &[]).unwrap(), "oak_crate-2.png");
    assert_eq!(p.keep_photo("lamp.v2.glb", PNG, &[]).unwrap(), "lamp.v2.png");
    date(&f, ".model-nudge/photos/oak_crate.png", 2);
    date(&f, ".model-nudge/photos/oak_crate-2.png", 1);
    let all = p.photos();
    assert_eq!(all.iter().map(|p| p.title.as_str()).collect::<Vec<_>>(), ["Lamp.v2", "Oak crate 2", "Oak crate"], "the newest first");
    assert_eq!(all[2].path, ".model-nudge/photos/oak_crate.png");
    assert!(p.part(&all[2].path).is_ok(), "the window can show it");
    assert!(p.photo("oak_crate.png").unwrap().is_file());
    for name in ["", "..", "../../secret.png", "..\\..\\secret.png", "gone.png", "../final.json", f.0.join("secret.png").to_str().unwrap()] {
        assert!(p.photo(name).is_err(), "{name} was let through");
    }
    p.tidy(&[]);
    assert_eq!(p.photos().len(), 3, "they stay when the model is gone");
}

#[test]
fn a_photo_brings_one_of_each_side() {
    const PNG: &[u8] = b"\x89PNG\r\n";
    let f = Folder::new();
    f.put("oak.glb", "").put("oak-front.glb", "");
    let p = f.open();
    let sides = |names: &[&str], data: &[u8]| names.iter().map(|s| (s.to_string(), data.to_vec())).collect::<Vec<_>>();
    let four = sides(&["front", "back", "right", "left"], PNG);
    let names = || { let mut n: Vec<_> = p.photos().into_iter().map(|p| p.name).collect(); n.sort(); n };
    assert!(p.keep_photo("oak.glb", PNG, &sides(&["front", "../up"], PNG)).is_err());
    assert!(p.keep_photo("oak.glb", PNG, &sides(&["front"], JPEG)).is_err());
    assert!(names().is_empty(), "all of them or none");
    assert_eq!(p.keep_photo("oak.glb", PNG, &four).unwrap(), "oak.png");
    assert_eq!(names(), ["oak-back.png", "oak-front.png", "oak-left.png", "oak-right.png", "oak.png"]);
    assert_eq!(p.photos().iter().find(|p| p.name == "oak-front.png").unwrap().title, "Oak front");
    let when = SystemTime::now();
    for name in names() {
        fs::File::options().append(true).open(p.photo(&name).unwrap()).unwrap().set_modified(when).unwrap();
    }
    let album: Vec<_> = p.photos().into_iter().map(|p| p.name).collect();
    assert_eq!(album, ["oak.png", "oak-front.png", "oak-back.png", "oak-right.png", "oak-left.png"], "also when they are equally old");
    // One that is left over keeps its number, so nothing is written over and those of one photo belong together.
    for name in ["oak.png", "oak-back.png", "oak-left.png", "oak-right.png"] {
        std::fs::remove_file(p.photo(name).unwrap()).unwrap();
    }
    assert_eq!(p.keep_photo("oak.glb", PNG, &four).unwrap(), "oak-2.png");
    assert_eq!(names(), ["oak-2-back.png", "oak-2-front.png", "oak-2-left.png", "oak-2-right.png", "oak-2.png", "oak-front.png"]);
    assert_eq!(p.keep_photo("oak-front.glb", PNG, &[]).unwrap(), "oak-front-2.png");
}

#[test]
fn reviews_are_checked() {
    let f = Folder::new();
    f.put("a.glb", "");
    let p = f.open();
    let bad_view = |light: &str, n: f64| Item { view: Some(View { light: light.into(), channel: "final".into(), camera: [n; 3], target: [0.; 3] }), ..item("a.glb", "") };
    let odd = Item { choices: [("magic".to_string(), true)].into(), ..item("a.glb", "") };
    for bad in [vec![], vec![item("b.glb", "")], vec![item("a.glb", &"x".repeat(NOTE_LIMIT + 1))], vec![odd], vec![bad_view("a\nb", 1.)], vec![bad_view("day", f64::NAN)]] {
        assert!(p.send(bad, vec![]).is_err());
    }
    assert!(p.send(vec![item("a.glb", "")], vec![Some(b"<script>".to_vec())]).is_err());
    assert_eq!(p.queued().unwrap(), 0);
}

#[test]
fn reviews_travel_once_and_in_order() {
    let f = Folder::new();
    f.put("a.glb", "").put("sub/b.glb", "");
    let p = f.open();
    p.send(vec![item("a.glb", "más ancho\n\n segunda línea ")], vec![Some(JPEG.to_vec())]).unwrap();
    p.send(vec![Item { choices: [("triangles".to_string(), true)].into(), ..item("sub/b.glb", "") }], vec![None]).unwrap();
    assert_eq!(p.queued().unwrap(), 2);
    let got = p.take().unwrap();
    assert_eq!(got.iter().map(|r| r.items[0].id.as_str()).collect::<Vec<_>>(), ["a.glb", "sub/b.glb"]);
    assert!(got[0].items[0].picture.as_ref().unwrap().is_file());
    assert!(p.take().unwrap().is_empty());
    let first = p.text(&got[0].items);
    assert!(first.contains("note: más ancho\n         segunda línea\n") && first.contains("triangles: do not reduce") && first.contains("picture: "), "{first}");
    let second = p.text(&got[1].items);
    assert!(second.contains("1. B\n") && second.contains("propose improvements") && second.contains("triangles: reduce them"), "{second}");
}

#[test]
fn waiting_shows_and_ends_with_a_review() {
    let f = Folder::new();
    f.put("a.glb", "");
    let p = f.open();
    assert!(!p.listening());
    let q = p.clone();
    let agent = std::thread::spawn(move || q.wait().unwrap());
    let start = std::time::Instant::now();
    while !p.listening() && start.elapsed() < Duration::from_secs(5) {
        std::thread::sleep(Duration::from_millis(20));
    }
    assert!(p.listening());
    p.send(vec![item("a.glb", "x")], vec![]).unwrap();
    assert_eq!(agent.join().unwrap().len(), 1);
    assert!(!p.listening());
}

#[test]
fn two_agents_never_share_a_review() {
    let f = Folder::new();
    f.put("a.glb", "");
    let p = f.open();
    for _ in 0..40 {
        p.send(vec![item("a.glb", "x")], vec![]).unwrap();
    }
    let agents: Vec<_> = (0..4).map(|_| p.clone()).map(|q| std::thread::spawn(move || q.take().unwrap())).collect();
    let mut all: Vec<_> = agents.into_iter().flat_map(|a| a.join().unwrap()).map(|r| r.sent).collect();
    all.sort();
    all.dedup();
    assert_eq!(all.len(), 40);
}

#[test]
fn a_finished_model_goes_to_the_project_that_sent_it() {
    let f = Folder::new();
    f.put("art/props/a.glb", "").put("art/props/b.glb", "");
    let (inner, outer) = (Project::open(&f.0.join("art/props")).unwrap(), f.open());
    inner.send(vec![item("a.glb", "x")], vec![]).unwrap();
    let of = |name: &str| Project::of(&f.0.join("art/props").join(name)).unwrap().1;
    assert_eq!(of("a.glb"), "a.glb");
    std::thread::sleep(Duration::from_millis(3));
    outer.send(vec![item("art/props/a.glb", "y")], vec![]).unwrap();
    assert_eq!(of("a.glb"), "art/props/a.glb", "the last one to send it");
    assert_eq!(of("b.glb"), "b.glb", "the nearest when none has");
}

#[test]
fn finds_the_project_from_a_folder_inside() {
    let f = Folder::new();
    f.put("deep/er/a.glb", "").put(SETTINGS, "{}");
    assert_eq!(Project::find(&f.0.join("deep/er")).unwrap().root(), f.open().root());
}

/// How many files the app has in one of its folders.
fn inside(f: &Folder, name: &str) -> usize {
    fs::read_dir(f.0.join(".model-nudge").join(name)).map_or(0, |all| all.count())
}

fn date(f: &Folder, name: &str, days_ago: u64) {
    let when = SystemTime::now() - Duration::from_secs(days_ago * 24 * 60 * 60);
    fs::File::options().append(true).open(f.0.join(name)).unwrap().set_modified(when).unwrap();
}

#[test]
fn the_version_that_was_sent_can_be_compared() {
    let f = Folder::new();
    f.put("a.glb", "old").put("sub/b.glb", "old").put("c.gltf", "old").put("d.glb", "old");
    let p = f.open();
    let changed = || p.befores(&p.models().unwrap()).into_keys().collect::<Vec<_>>();
    p.send(vec![item("a.glb", "x"), item("sub/b.glb", "x"), item("c.gltf", "x")], vec![]).unwrap();
    assert!(changed().is_empty());
    f.put("a.glb", "newer").put("c.gltf", "newer").put("d.glb", "newer");
    assert_eq!(changed(), ["a.glb"]); // the textures of a glTF are not kept, and d was not sent
    assert_eq!((p.read_before("a.glb").unwrap(), p.befores(&p.models().unwrap())["a.glb"].bytes), (b"old".to_vec(), 3));
    assert!(p.read_before("c.gltf").is_err() && p.read_before("../a.glb").is_err());

    // Written again, first without a change and then with one of the same length
    f.put("sub/b.glb", "old");
    date(&f, "sub/b.glb", 2);
    assert_eq!(changed(), ["a.glb"]);
    f.put("sub/b.glb", "new");
    date(&f, "sub/b.glb", 2);
    assert_eq!(changed(), ["a.glb", "sub/b.glb"]);

    // Sending again starts from the version of now, and copies never pile up
    for _ in 0..5 {
        p.send(vec![item("a.glb", "x")], vec![]).unwrap();
    }
    assert_eq!((changed(), inside(&f, "before")), (vec!["sub/b.glb".to_string()], 2));
    assert_eq!(p.read_before("a.glb").unwrap(), b"newer");
    p.set_final(["sub/b.glb"], true).unwrap();
    assert_eq!((changed().len(), inside(&f, "before")), (0, 1));
}

fn seen_from(light: &str, channel: &str) -> View {
    View { light: light.into(), channel: channel.into(), camera: [1.0, 2.0, 3.0], target: [0.0, 1.0, 0.0] }
}

#[test]
fn a_finished_model_is_ready_until_somebody_looks() {
    let f = Folder::new();
    f.put("a.glb", "1").put("b/c.glb", "1").put("d.glb", "1");
    let p = f.open();
    assert!(Project::of(&f.0.join("b/c.glb")).unwrap_err().to_string().contains("was opened"));
    p.send(vec![item("a.glb", "x"), item("b/c.glb", "x")], vec![]).unwrap();
    p.take().unwrap();

    assert!(matches!(Project::of(&f.0.join("b/c.glb")), Ok((q, id)) if id == "b/c.glb" && q.root() == p.root()));
    assert!(Project::of(&f.0.join("missing.glb")).is_err() && Project::of(&f.0).is_err());

    // Said by the agent, model by model
    assert!(!p.finish("a.glb").unwrap(), "the file is as it was sent");
    f.put("b/c.glb", "2");
    assert!(p.finish("b/c.glb").unwrap() && p.finish("d.glb").unwrap(), "a model that was never sent can be ready too");
    assert_eq!(p.ready(), ["a.glb", "b/c.glb", "d.glb"]);
    p.see("a.glb").unwrap();
    p.set_final(["d.glb"], true).unwrap();
    assert_eq!(p.ready(), ["b/c.glb"]);
    assert!(p.finish("d.glb").is_err() && p.finish("missing.glb").is_err() && p.see("../a.glb").is_err());

    // A new review starts again
    p.send(vec![item("b/c.glb", "y")], vec![]).unwrap();
    assert!(p.ready().is_empty());
}

#[test]
fn an_agent_that_waits_again_has_finished() {
    let f = Folder::new();
    f.put("a.glb", "1").put("b.glb", "1").put("c.glb", "1").put("d.gltf", "1");
    let p = f.open();
    p.send(["a.glb", "b.glb", "c.glb", "d.gltf"].map(|id| item(id, "x")).to_vec(), vec![]).unwrap();
    p.take().unwrap();
    for name in ["a.glb", "c.glb", "d.gltf"] {
        f.put(name, "2");
        date(&f, name, 0);
    }
    p.finish_rest().unwrap();
    assert_eq!(p.ready(), ["a.glb", "c.glb", "d.gltf"], "b has not changed");
    p.see("a.glb").unwrap();
    p.set_final(["c.glb"], true).unwrap();
    p.set_final(["c.glb"], false).unwrap();
    p.finish_rest().unwrap();
    assert_eq!(p.ready(), ["d.gltf"], "nobody is told twice");

    p.send(vec![item("a.glb", "y")], vec![]).unwrap();
    f.put("a.glb", "3");
    p.finish_rest().unwrap();
    assert_eq!(p.ready(), ["d.gltf"], "its new review still waits");
    p.take().unwrap();
    p.finish_rest().unwrap();
    assert_eq!(p.ready(), ["a.glb", "d.gltf"]);
    p.tidy(&[p.model("a.glb").unwrap()]);
    assert_eq!(p.ready(), ["a.glb"]);
}

#[test]
fn the_work_of_an_agent_can_be_followed() {
    let f = Folder::new();
    for name in ["a.glb", "b.glb", "c.glb", "d.glb", "e.glb"] {
        f.put(name, "1");
        date(&f, name, 1);
    }
    let p = f.open();
    let ids = |w: &[&str]| w.iter().map(|s| s.to_string()).collect::<Vec<_>>();
    assert_eq!(p.work().unwrap(), Work::default());

    p.send(["c.glb", "a.glb", "b.glb"].map(|id| item(id, "x")).to_vec(), vec![]).unwrap();
    assert_eq!(p.work().unwrap(), Work { sent: ids(&["c.glb", "a.glb", "b.glb"]), ..Work::default() }, "nobody has it yet");
    p.send(vec![item("d.glb", "x")], vec![]).unwrap();
    p.take().unwrap();
    let w = p.work().unwrap();
    assert_eq!((w.queue, w.on, w.total, w.done, w.sent.len()), (ids(&["c.glb", "a.glb", "b.glb", "d.glb"]), None, 4, 0, 0), "in the order of the reviews");

    // It looks at one, saves another and finishes it
    std::thread::sleep(Duration::from_millis(20));
    p.note_work("e.glb");
    assert_eq!(p.work().unwrap().on, None, "e is not in the review");
    p.note_work("c.glb");
    assert_eq!(p.work().unwrap().on.as_deref(), Some("c.glb"));
    std::thread::sleep(Duration::from_millis(20));
    f.put("a.glb", "2");
    assert_eq!(p.work().unwrap().on.as_deref(), Some("a.glb"));
    std::thread::sleep(Duration::from_millis(20));
    p.finish("a.glb").unwrap();
    let w = p.work().unwrap();
    assert_eq!((w.queue, w.on, w.done), (ids(&["c.glb", "b.glb", "d.glb"]), None, 1), "nobody knows yet what comes next");
    assert!(w.quiet < 5000);
    p.see("a.glb").unwrap();
    p.set_final(["d.glb"], true).unwrap();
    assert_eq!((p.work().unwrap().done, p.work().unwrap().total), (2, 4), "looked at and approved ones are finished too");

    // One goes out again while the agent works, another is deleted
    p.send(vec![item("b.glb", "y")], vec![]).unwrap();
    let w = p.work().unwrap();
    assert_eq!((w.sent, w.queue, w.total), (ids(&["b.glb"]), ids(&["c.glb"]), 3));
    fs::remove_file(f.0.join("c.glb")).unwrap();
    assert!(p.work().unwrap().queue.is_empty());
    f.put("c.glb", "1");

    // The next review closes the one before, and so does waiting for it
    for entry in fs::read_dir(f.0.join(".model-nudge/done")).unwrap().flatten() {
        fs::File::options().append(true).open(entry.path()).unwrap().set_modified(SystemTime::now() - Duration::from_secs(60)).unwrap();
    }
    assert!(p.work().unwrap().quiet < 60_000, "the last sign was the model that it finished");
    p.take().unwrap();
    assert_eq!(p.work().unwrap().queue, ["b.glb"]);
    fs::write(f.0.join(".model-nudge/listening"), now().to_string()).unwrap();
    assert_eq!(p.work().unwrap(), Work::default());
}

#[test]
fn folders_keep_the_names_they_had_before() {
    let old = Folder::new();
    old.put("a.glb", "1").put("asset-review.json", r#"{ "title": "Old", "formats": ["glb"] }"#).put(".asset-review/final.json", r#"["a.glb"]"#);
    let p = old.open();
    assert_eq!((p.title().as_str(), p.finals().unwrap().len()), ("Old", 1));
    p.set_final(["a.glb"], false).unwrap();
    p.send(vec![item("a.glb", "x")], vec![]).unwrap();
    assert_eq!(fs::read_dir(old.0.join(".asset-review/inbox")).unwrap().count(), 1, "where an agent with the old command looks");
    assert!(!old.0.join(".model-nudge").exists());
    assert_eq!(Project::find(&old.0.join(".asset-review/inbox")).unwrap().title(), "Old");
    old.put("asset-review.json", r#"{ "formats": ["max"] }"#);
    assert!(Project::open(&old.0).unwrap_err().to_string().contains("asset-review.json"));
    old.put("model-nudge.json", r#"{ "title": "New" }"#);
    assert_eq!(old.open().title(), "New", "the new name wins");

    let new = Folder::new();
    new.put("a.glb", "1").open().send(vec![item("a.glb", "x")], vec![]).unwrap();
    assert!(new.0.join(".model-nudge/inbox").is_dir() && !new.0.join(".asset-review").exists());
    assert!(is_state(&new.0.join(".model-nudge/asks/1.json")) && is_state(Path::new("x/.asset-review/asks/1.json")) && !is_state(&new.0.join("a.glb")));
}

#[test]
fn an_agent_gets_pictures_from_the_app() {
    let f = Folder::new();
    f.put("a.glb", "1").put("other/draft.glb", "new").put("look.gltf", "");
    let p = f.open();
    let mut sent = item("a.glb", "x");
    sent.view = Some(seen_from("dusk", "normal"));
    p.send(vec![sent], vec![]).unwrap();
    let wish = |more: &dyn Fn(&mut Wish)| {
        let mut w = Wish { model: "a.glb".into(), ..Wish::default() };
        more(&mut w);
        w
    };
    /// Plays the app: takes one ask and answers it.
    fn play(p: &Project, w: &Wish, answer: impl FnOnce(&Ask) -> std::result::Result<(&'static [u8], Shot), String> + Send) -> (Result<(PathBuf, Shot)>, Ask) {
        std::thread::scope(|s| {
            let app = s.spawn(|| loop {
                if let Some(ask) = p.take_asks().pop() {
                    p.answer(&ask.name, answer(&ask)).unwrap();
                    return ask;
                }
                std::thread::sleep(Duration::from_millis(10));
            });
            (p.photograph(w), app.join().unwrap())
        })
    }
    let shot = Shot { view: seen_from("studio", "final"), low: [0.0; 3], high: [1.0; 3], triangles: 12 };

    let (got, ask) = play(&p, &wish(&|_| {}), |_| Ok((JPEG, shot.clone())));
    let (path, back) = got.unwrap();
    assert!(back == shot && fs::read(&path).unwrap() == JPEG);
    assert_eq!((ask.from, ask.at, ask.light.as_deref(), ask.channel.as_str()), (Some(Place::Point([1.0, 2.0, 3.0])), Some([0.0, 1.0, 0.0]), Some("dusk"), "normal"), "as in the review");
    assert_eq!(inside(&f, "asks"), 0, "nothing is left behind");

    let draft = f.0.join("other/draft.glb");
    let (got, ask) = play(&p, &wish(&|w| (w.from, w.channel, w.draft) = (Some(Place::Side("back".into())), Some("final".into()), Some(draft.clone()))), |a| Err(String::from_utf8(p.read_draft(&a.name).unwrap()).unwrap()));
    assert_eq!(got.unwrap_err().to_string(), "new", "the app read the draft and said what was wrong");
    assert_eq!((ask.at, ask.channel.as_str()), (None, "final"));

    // The app goes to another folder
    let left = std::thread::scope(|s| {
        s.spawn(|| {
            while p.take_asks().is_empty() {
                std::thread::sleep(Duration::from_millis(10));
            }
            p.drop_asks();
        });
        p.photograph(&wish(&|_| {}))
    });
    assert!(left.unwrap_err().to_string().contains("another folder"));

    // Nobody is there
    assert!(p.photograph(&wish(&|_| {})).unwrap_err().to_string().contains("No app answers"));
    assert!(p.take_asks().is_empty() && inside(&f, "asks") == 0);

    for bad in [
        wish(&|w| w.model = "../a.glb".into()),
        wish(&|w| w.from = Some(Place::Side("inside".into()))),
        wish(&|w| w.channel = Some("smell".into())),
        wish(&|w| w.draft = Some("a.gltf".into())),
        Wish { model: "other/draft.glb".into(), before: true, ..Wish::default() },
    ] {
        assert!(p.asked(&bad).is_err(), "{bad:?}");
    }
    f.put(".model-nudge/asks/5-5.taken", r#"{"model":"a.glb","from":null,"at":null,"light":null,"channel":"final","before":false,"draft":"../x"}"#);
    for name in ["", "../../a", "7-7", "5-5"] {
        assert!(p.read_draft(name).is_err(), "{name}");
    }
    date(&f, ".model-nudge/asks/5-5.taken", 2);
    p.tidy(&p.models().unwrap());
    assert_eq!((inside(&f, "asks"), inside(&f, "shots")), (0, 1), "what a stopped command left goes, the picture of today stays");
}

#[test]
fn the_user_can_go_back_to_the_version_that_was_sent() {
    let f = Folder::new();
    f.put("a.glb", "good").put("b.gltf", "loose");
    let p = f.open();
    let copy = || p.befores(&p.models().unwrap()).remove("a.glb");
    assert!(p.swap_before("a.glb").is_err(), "nothing was sent");
    p.send(vec![item("a.glb", "x"), item("b.gltf", "x")], vec![]).unwrap();
    f.put("a.glb", "worse!").put("b.gltf", "worse");
    p.swap_before("a.glb").unwrap();
    assert_eq!(fs::read(f.0.join("a.glb")).unwrap(), b"good");
    assert_eq!((p.read_before("a.glb").unwrap(), copy().unwrap().undone, copy().unwrap().bytes), (b"worse!".to_vec(), true, 6), "the other one is not lost");
    assert_eq!((inside(&f, "before"), fs::read_dir(&f.0).unwrap().count()), (1, 3), "one copy, and nothing else in the folder");

    p.swap_before("a.glb").unwrap();
    assert_eq!(fs::read(f.0.join("a.glb")).unwrap(), b"worse!");
    assert_eq!((p.read_before("a.glb").unwrap(), copy().unwrap().undone), (b"good".to_vec(), false), "and back again");

    p.swap_before("a.glb").unwrap();
    p.tidy(&p.models().unwrap());
    assert!(copy().unwrap().undone, "tidying up leaves it");
    p.send(vec![item("a.glb", "undo it")], vec![]).unwrap();
    assert!(copy().is_none(), "the next review starts from the version that is there");
    f.put("a.glb", "new");
    assert_eq!((p.read_before("a.glb").unwrap(), copy().unwrap().undone), (b"good".to_vec(), false));

    assert!(p.swap_before("b.gltf").is_err() && p.swap_before("../a.glb").is_err());
    p.set_final(["a.glb"], true).unwrap();
    assert!(p.swap_before("a.glb").unwrap_err().to_string().contains("final"));
    assert_eq!(fs::read(f.0.join("a.glb")).unwrap(), b"new");
}

#[test]
fn old_versions_make_way() {
    let f = Folder::new();
    f.put("a.glb", "1234").put("b.glb", "1234").put("c.glb", "1234");
    let p = f.open();
    p.keep_before(["a.glb", "b.glb", "c.glb"]);
    for copy in fs::read_dir(f.0.join(".model-nudge/before")).unwrap().flatten() {
        let name = copy.file_name().into_string().unwrap();
        date(&f, &format!(".model-nudge/before/{name}"), if name.starts_with(&hash("b.glb")) { 9 } else { 1 });
    }
    p.trim(12);
    assert_eq!(inside(&f, "before"), 3);
    p.trim(11);
    assert!(p.read_before("a.glb").is_ok() && p.read_before("b.glb").is_err() && p.read_before("c.glb").is_ok());
}

#[test]
fn tidies_up_what_nobody_needs() {
    let f = Folder::new();
    f.put("a.glb", "1").put("b.glb", "1");
    let p = f.open();
    let shoot = |id: &str| p.send(vec![item(id, "x")], vec![Some(JPEG.to_vec())]).unwrap().sent;
    for m in p.models().unwrap() {
        p.write_thumb(&m, b"\x89PNG").unwrap();
    }
    let (old, recent) = (shoot("a.glb"), shoot("b.glb"));
    assert_eq!(p.take().unwrap().len(), 2);
    date(&f, &format!(".model-nudge/done/{old}.json"), 31);
    date(&f, &format!(".model-nudge/done/{recent}.json"), 29);
    f.put(".model-nudge/pictures/1-1.jpg", "").put(".model-nudge/pictures/mine.jpg", "").put(".model-nudge/before/half.part", "");
    f.put(".model-nudge/pictures/2-1.jpg", "").put(".model-nudge/inbox/2.json", ""); // sent long ago, but no agent has seen it
    fs::remove_file(f.0.join("b.glb")).unwrap();

    p.tidy(&p.models().unwrap());
    let left = |name: String| f.0.join(".model-nudge/pictures").join(name).exists();
    assert!(!left(format!("{old}-1.jpg")) && !left("1-1.jpg".into()));
    assert!(left(format!("{recent}-1.jpg")) && left("2-1.jpg".into()) && left("mine.jpg".into()));
    assert_eq!((inside(&f, "before"), inside(&f, "thumbs"), inside(&f, "done")), (1, 1, 2));
    assert!(p.read_thumb(&p.models().unwrap()[0]).is_some());

    // A review that is put back after its picture is gone comes without one
    fs::remove_file(f.0.join(".model-nudge/inbox/2.json")).unwrap();
    fs::rename(f.0.join(format!(".model-nudge/done/{old}.json")), f.0.join(format!(".model-nudge/inbox/{old}.json"))).unwrap();
    assert_eq!(p.take().unwrap()[0].items[0].picture, None);
}

#[test]
fn thumbnails_follow_the_model() {
    let f = Folder::new();
    f.put("a.glb", "1");
    let p = f.open();
    let before = p.models().unwrap().remove(0);
    p.write_thumb(&before, b"\x89PNG").unwrap();
    assert!(p.write_thumb(&before, JPEG).is_err());
    assert_eq!(p.read_thumb(&before).unwrap(), b"\x89PNG");
    f.put("a.glb", "22");
    assert!(p.read_thumb(&p.models().unwrap()[0]).is_none());
}

#[test]
fn floors_come_from_anywhere_with_their_textures() {
    let (f, game) = (Folder::new(), Folder::new());
    f.put("a.glb", "").put("ground.glb", "mesh");
    game.put("gravel_02_diff_2k.jpg", "c").put("gravel_02_nor_gl_2k.jpg", "n").put("gravel_02_rough_2k.png", "r").put("gravel_02_disp_2k.png", "h").put("Redwood_Color.png", "c").put("Redwood_NormalGL.png", "n").put("plain.webp", "c").put("notes.txt", "");
    let p = f.open();
    assert!(p.floors().unwrap().is_empty());
    let gravel = p.add_floor(&game.0.join("gravel_02_diff_2k.jpg")).unwrap();
    p.add_floor(&game.0.join("Redwood_Color.png")).unwrap();
    p.add_floor(&game.0.join("plain.webp")).unwrap();
    p.add_floor(&game.0.join("plain.webp")).unwrap();
    let mesh = p.add_floor(&f.0.join("ground.glb")).unwrap();
    assert!(p.add_floor(&game.0.join("notes.txt")).is_err() && p.add_floor(&game.0.join("gone.png")).is_err());
    let all = p.floors().unwrap();
    assert_eq!(all.iter().map(|x| x.parts.join(" ")).collect::<Vec<_>>(), ["color normal rough", "color normal", "color", "model"]);
    assert_eq!((all[0].title.as_str(), all[0].size), ("Gravel 02 2k", 2.0));
    assert_eq!(p.read_floor(&gravel, "normal").unwrap(), b"n");
    assert_eq!(p.read_floor(&gravel, "rough").unwrap(), b"r");
    assert_eq!(p.read_floor(&mesh, "model").unwrap(), b"mesh");
    assert!(p.read_floor(&gravel, "height").is_err() && p.read_floor("../plain.webp", "color").is_err());
    p.size_floor(&gravel, 0.5).unwrap();
    assert!(p.size_floor(&gravel, 0.0).is_err() && p.size_floor(&gravel, f64::NAN).is_err());
    assert_eq!(p.floors().unwrap()[0].size, 0.5);
    p.remove_floor(&mesh).unwrap();
    fs::remove_file(game.0.join("plain.webp")).unwrap();
    assert_eq!(p.floors().unwrap().len(), 2);
    assert!(game.0.join("gravel_02_diff_2k.jpg").is_file());
}

#[test]
fn the_guide_names_the_command_and_the_folder() {
    let f = Folder::new();
    let (p, g) = (f.open(), f.open().guide("model-nudge"));
    assert!(g.contains(&format!("model-nudge next \"{}\"", p.root().display())) && g.contains(&format!("model-nudge final \"{}\"", p.root().display())), "{g}");
}

#[test]
fn an_agent_hears_where_animations_belong() {
    let help = Folder::new().open().help("model-nudge");
    assert!(help.contains("asks for an animation, put it into the file of the model itself"), "{help}");
    assert!(!help.contains("  Give it"), "one space between sentences: {help}");
}

#[test]
fn skies_come_from_anywhere_and_are_named_in_reviews() {
    let (f, game) = (Folder::new(), Folder::new());
    f.put("a.glb", "").put("art/day.jpg", "d");
    game.put("aurora_night.exr", "n").put("notes.txt", "");
    let p = f.open();
    assert!(p.skies().unwrap().is_empty());
    let night = p.add_sky(&game.0.join("aurora_night.exr")).unwrap();
    p.add_sky(&game.0.join("aurora_night.exr")).unwrap();
    let day = p.add_sky(&f.0.join("art/day.jpg")).unwrap();
    assert!(p.add_sky(&game.0.join("notes.txt")).is_err() && p.add_sky(&game.0.join("gone.hdr")).is_err());
    let all = p.skies().unwrap();
    assert_eq!(all.iter().map(|s| (s.title.as_str(), s.ending.as_str(), s.power)).collect::<Vec<_>>(), [("Aurora night", "exr", 1.0), ("Day", "jpg", 1.0)]);
    assert_eq!((p.read_sky(&night).unwrap(), p.read_sky(&day).unwrap()), (b"n".to_vec(), b"d".to_vec()));
    assert!(p.read_sky("../notes.txt").is_err());
    p.power_sky(&night, 2.5).unwrap();
    assert!(p.power_sky(&night, 0.0).is_err() && p.power_sky(&night, f64::NAN).is_err());
    assert_eq!(p.skies().unwrap()[0].power, 2.5);

    let seen = |light: &str| Item { view: Some(View { light: light.into(), channel: "final".into(), camera: [1.; 3], target: [0.; 3] }), ..item("a.glb", "x") };
    assert!(p.text(&[seen(&night)]).contains("Aurora night light"));
    let sent = p.send(vec![seen(&night), seen("dusk")], vec![]).unwrap();
    assert_eq!(sent.items.iter().map(|i| i.view.as_ref().unwrap().light.as_str()).collect::<Vec<_>>(), ["Aurora night", "dusk"]);
    p.remove_sky(&night).unwrap();
    assert!(p.text(&[seen(&night)]).contains("studio light"));
    assert_eq!(p.skies().unwrap().len(), 1);
    assert!(game.0.join("aurora_night.exr").is_file());
}

#[test]
fn settings_group_models_without_moving_them() {
    let f = Folder::new();
    for name in ["spruce_old", "Fir_young", "stump", "sofa", "extra", "kit/roof", "kit/sofa"] {
        f.put(&format!("{name}.glb"), "");
    }
    f.put(SETTINGS, r#"{"groups":[{"name":"Lounge","models":["sofa"]},{"name":"Forest","models":["*_old","fir*","stump","sofa"]},{"name":"Empty","models":["none"]}]}"#);
    let p = f.open();
    let all = p.models().unwrap();
    let seen: Vec<_> = all.iter().map(|m| (m.group.as_str(), m.id.as_str())).collect();
    assert_eq!(seen, [("Lounge", "kit/sofa.glb"), ("Lounge", "sofa.glb"), ("Forest", "Fir_young.glb"), ("Forest", "spruce_old.glb"), ("Forest", "stump.glb"), ("", "extra.glb"), ("Kit", "kit/roof.glb")]);
    for m in &all {
        assert_eq!(&p.model(&m.id).unwrap(), m);
    }
    f.put(SETTINGS, r#"{"groups":[{"name":"Kit","models":["kit/*"]}]}"#);
    assert_eq!(f.open().models().unwrap().iter().filter(|m| m.group == "Kit").count(), 2);
}

#[test]
fn a_star_stands_for_anything() {
    for (pattern, text) in [("*", ""), ("*", "a"), ("a*", "a"), ("a*c", "abc"), ("*b*", "abc"), ("a*b*c", "a1b2c"), ("ñ*", "ñu")] {
        assert!(fits(pattern, text), "{pattern} {text}");
    }
    for (pattern, text) in [("", "a"), ("a", "ab"), ("a*", "ba"), ("a*c", "ab"), ("a*a", "a"), ("a*b*b", "ab")] {
        assert!(!fits(pattern, text), "{pattern} {text}");
    }
}

#[test]
fn models_come_in_many_formats() {
    let f = Folder::new();
    f.put("a/chair.fbx", "x").put("a/chair.obj", "x").put("a/lamp.v2.gltf", "{}").put("a/lamp.v2.bin", "").put("bust.STL", "x").put("notes.blend", "");
    let p = f.open();
    let seen: Vec<_> = p.models().unwrap().iter().map(|m| (m.id.clone(), m.title.clone(), m.format.clone(), m.loose)).collect();
    let row = |id: &str, title: &str, format: &str, loose| (id.to_string(), title.to_string(), format.to_string(), loose);
    assert_eq!(seen, [row("bust.STL", "Bust", "stl", false), row("a/chair.fbx", "Chair", "fbx", true), row("a/chair.obj", "Chair", "obj", true), row("a/lamp.v2.gltf", "Lamp.v2", "gltf", true)]);
    assert!(p.text(&[item("a/lamp.v2.gltf", "")]).contains("1. Lamp.v2\n"));
    assert!(p.model_path("notes.blend").is_err());
    f.put(SETTINGS, r#"{"formats":["fbx"],"groups":[{"name":"Seats","models":["chair"]}]}"#);
    let only: Vec<_> = f.open().models().unwrap().into_iter().map(|m| (m.id, m.group)).collect();
    assert_eq!(only, [("a/chair.fbx".to_string(), "Seats".to_string())]);
    f.put(SETTINGS, r#"{"formats":["blend"]}"#);
    assert!(Project::open(&f.0).unwrap_err().to_string().contains("\"blend\""));
}

#[test]
fn a_model_changes_with_the_parts_named_after_it() {
    let f = Folder::new();
    f.put("lamp.gltf", "{}").put("lamp.glb", "").put("lamp_color.png", "").put("lampshade.png", "");
    let when = |name: &str, s: u64| fs::File::options().write(true).open(f.0.join(name)).unwrap().set_modified(UNIX_EPOCH + Duration::from_secs(s)).unwrap();
    for (name, s) in [("lamp.gltf", 10), ("lamp.glb", 10), ("lamp_color.png", 20), ("lampshade.png", 30)] {
        when(name, s);
    }
    let p = f.open();
    let of = |id: &str| p.model(id).unwrap().modified;
    assert_eq!((of("lamp.gltf"), of("lamp.glb")), (20_000, 10_000));
    assert_eq!(p.models().unwrap(), ["lamp.glb", "lamp.gltf"].map(|id| p.model(id).unwrap()));
}

#[test]
fn parts_are_found_near_the_model_and_nowhere_else() {
    let f = Folder::new();
    f.put("shop/art/fbx/chair.fbx", "").put("shop/art/fbx/chair.bin", "").put("shop/art/Textures/Wood.PNG", "").put("shop/art/fbx/chair.fbm/seat.jpg", "").put("secret.png", "").put("shop/plan.txt", "");
    let p = Project::open(&f.0.join("shop")).unwrap();
    let ends = |path: &str, end: &str| p.part(path).unwrap().ends_with(end);
    assert!(ends("art/fbx/chair.bin", "art/fbx/chair.bin"));
    assert!(ends("art/fbx/wood.png", "art/Textures/Wood.PNG"));
    assert!(ends("art/fbx/gone/seat.jpg", "chair.fbm/seat.jpg"));
    for path in ["../secret.png", "art/../../secret.png", "secret.png", "art/fbx/secret.png", "plan.txt", "art/fbx/chair.fbx", "", "art"] {
        assert!(p.part(path).is_err(), "{path}");
    }
    assert!(p.part(&f.0.join("secret.png").to_string_lossy()).is_err());
    assert_eq!(p.base(), "");
    f.put("shop/model-nudge.json", r#"{"models":"./art/fbx"}"#);
    assert_eq!(Project::open(&f.0.join("shop")).unwrap().base(), "art/fbx");
}

#[test]
fn textures_are_found_in_folders_like_those_of_the_models() {
    let f = Folder::new();
    for name in ["Models/Furniture/Chairs/chair.fbx", "Textures/Furniture/Chairs/color.png", "Textures/Rocks/color.png", "Textures/Rocks/stone.png", "Textures/Trees/bark.png", "Textures/Bushes/bark.png", "Textures/top.png", "Textures/Trees/top.png"] {
        f.put(&format!("Assets/{name}"), "");
    }
    f.put("Assets/Sounds/Furniture/hum.png", "");
    let p = f.open();
    let found = |name: &str| p.part(&format!("Assets/Models/Furniture/Chairs/{name}")).ok().map(|p| p.strip_prefix(plain(f.0.canonicalize().unwrap())).unwrap().to_string_lossy().replace('\\', "/"));
    assert_eq!(found("color.png").unwrap(), "Assets/Textures/Furniture/Chairs/color.png", "the one in the same folders");
    assert_eq!(found("stone.png").unwrap(), "Assets/Textures/Rocks/stone.png", "the only one");
    assert_eq!(found("top.png").unwrap(), "Assets/Textures/top.png", "the one right in the shelf");
    assert_eq!(found("bark.png"), None, "either could be wrong");
    assert_eq!(found("hum.png"), None, "not from any other folder");
}

#[test]
fn a_look_is_read_with_its_shaders() {
    let f = Folder::new();
    f.put("a.glb", "").put("art/look/look.json", r#"{"sky":"sky.glsl","lights":[{"name":"Dusk"},{"name":"Noon"}]}"#).put("art/look/sky.glsl", "vec3 sky(vec3 d) { return d; }").put("art/look/hills.glb", "hills").put("art/look/notes.txt", "");
    f.put("secret.glb", "").put(SETTINGS, r#"{"look":"art/look/look.json"}"#);
    let p = f.open();
    let look = p.look().unwrap().unwrap();
    assert_eq!(look.lights.iter().map(|l| l.title.as_str()).collect::<Vec<_>>(), ["Dusk", "Noon"]);
    assert_eq!(look.shaders.keys().collect::<Vec<_>>(), ["sky.glsl"]);
    assert_eq!(look.file["sky"], "sky.glsl");
    assert_eq!(p.models().unwrap().iter().map(|m| m.id.as_str()).collect::<Vec<_>>(), ["a.glb", "secret.glb"]);
    assert_eq!(p.look_model("hills.glb").unwrap(), b"hills");
    for name in ["../../secret.glb", "sky.glsl", "", "none.glb"] {
        assert!(p.look_model(name).is_err(), "{name}");
    }
    let mut seen = item("a.glb", "");
    seen.view = Some(View { light: look.lights[0].id.clone(), channel: "final".into(), camera: [1.0; 3], target: [0.0; 3] });
    assert!(p.text(&[seen]).contains(", Dusk light"));
    for settings in [r#"{"look":"../look.json"}"#, r#"{"look":"sky.glsl"}"#] {
        f.put(SETTINGS, settings);
        assert!(Project::open(&f.0).is_err());
    }
    f.put(SETTINGS, r#"{"look":"gone.json"}"#);
    assert!(f.open().look().unwrap_err().to_string().contains("is missing"));
    assert!(f.open().models().is_ok());
}

/// Moves a file as a file manager does, which leaves its date alone.
fn shift(f: &Folder, from: &str, to: &str) {
    let to = f.0.join(to);
    fs::create_dir_all(to.parent().unwrap()).unwrap();
    fs::rename(f.0.join(from), to).unwrap();
}

fn catch(f: &Folder) -> (Project, BTreeMap<String, String>) {
    let p = f.open();
    let moved = p.follow(&p.models().unwrap()).unwrap();
    (p, moved)
}

fn set(ids: &[&str]) -> BTreeSet<String> {
    ids.iter().map(|i| i.to_string()).collect()
}

#[test]
fn what_is_known_about_a_model_goes_where_its_file_goes() {
    let f = Folder::new();
    f.put("oak.glb", "oak").put("lamp.glb", "lamp").put("barrel.glb", "barrel").put("stool.glb", "stool");
    let (p, _) = catch(&f);
    p.set_final(["oak.glb"], true).unwrap();
    p.set_favourite(["oak.glb", "lamp.glb"], true).unwrap();
    p.send(vec![item("lamp.glb", "taller")], vec![None]).unwrap();
    p.hand_over(["lamp.glb"]);
    p.take().unwrap();
    p.send(vec![item("barrel.glb", "rounder")], vec![None]).unwrap();
    p.finish("lamp.glb").unwrap();
    p.write_thumb(&p.model("stool.glb").unwrap(), b"\x89PNG").unwrap();
    let taken = |p: &Project| before::files(&p.state("done")).next().unwrap().metadata().unwrap().modified().unwrap();
    let when = taken(&p);

    for name in ["oak", "lamp", "barrel", "stool"] {
        shift(&f, &format!("{name}.glb"), &format!("props/wood/{name}.glb"));
    }
    let (p, moved) = catch(&f);
    assert_eq!(moved["oak.glb"], "props/wood/oak.glb");
    assert_eq!(moved.len(), 4);
    assert_eq!(p.finals().unwrap(), set(&["props/wood/oak.glb"]));
    assert_eq!(p.favourites().unwrap(), set(&["props/wood/lamp.glb", "props/wood/oak.glb"]));
    assert_eq!(p.ready(), ["props/wood/lamp.glb"]);
    assert!(p.read_thumb(&p.model("props/wood/stool.glb").unwrap()).is_some());
    assert_eq!(taken(&p), when);
    f.put("props/wood/lamp.glb", "a taller lamp");
    p.tidy(&p.models().unwrap());
    assert_eq!(p.read_before("props/wood/lamp.glb").unwrap(), b"lamp");
    assert_eq!(p.take().unwrap()[0].items[0].id, "props/wood/barrel.glb");

    // And out of the folders again, all in one pile.
    for name in ["oak", "lamp", "barrel", "stool"] {
        shift(&f, &format!("props/wood/{name}.glb"), &format!("{name}.glb"));
    }
    let (p, moved) = catch(&f);
    assert_eq!(p.finals().unwrap(), set(&["oak.glb"]));
    assert_eq!(p.favourites().unwrap(), set(&["lamp.glb", "oak.glb"]));
    assert_eq!(moved["props/wood/oak.glb"], "oak.glb");
    assert!(!moved.contains_key("oak.glb"));
}

#[test]
fn models_that_moved_before_anybody_kept_count_are_found_by_name() {
    let f = Folder::new();
    f.put("a.glb", "a").put("b.glb", "b");
    f.open().set_final(["a.glb"], true).unwrap();
    f.open().set_favourite(["b.glb"], true).unwrap();
    shift(&f, "a.glb", "one/a.glb");
    shift(&f, "b.glb", "one/b.glb");
    f.put("two/b.glb", "another b");
    let (p, _) = catch(&f);
    assert_eq!(p.finals().unwrap(), set(&["one/a.glb"]));
    assert_eq!(p.favourites().unwrap(), set(&["b.glb"])); // it could be either
}

#[test]
fn a_model_is_not_taken_for_another_one() {
    let f = Folder::new();
    f.put("cat/model.glb", "cat").put("dog/model.glb", "a dog").put("cow/model.glb", "the cow");
    let (p, _) = catch(&f);
    p.set_final(["cat/model.glb", "dog/model.glb"], true).unwrap();
    // One that was there all the time does not become the one that is gone.
    fs::remove_file(f.0.join("cat/model.glb")).unwrap();
    let (p, moved) = catch(&f);
    assert!(moved.is_empty());
    assert_eq!(p.finals().unwrap(), set(&["cat/model.glb", "dog/model.glb"]));
    // The folder around them tells files with the same name apart, even when they change at the same time.
    f.put("pets/dog/model.glb", "a new dog").put("pets/cow/model.glb", "a new cow");
    fs::remove_dir_all(f.0.join("dog")).unwrap();
    fs::remove_dir_all(f.0.join("cow")).unwrap();
    let (p, moved) = catch(&f);
    assert_eq!(moved["cow/model.glb"], "pets/cow/model.glb");
    assert_eq!(p.finals().unwrap(), set(&["cat/model.glb", "pets/dog/model.glb"]));
}

#[test]
fn models_are_followed_when_they_are_copied_first_or_renamed() {
    let f = Folder::new();
    f.put("a.glb", "a").put("b.glb", "bb");
    let (p, _) = catch(&f);
    p.set_final(["a.glb", "b.glb"], true).unwrap();
    fs::create_dir_all(f.0.join("new")).unwrap();
    fs::copy(f.0.join("a.glb"), f.0.join("new/a.glb")).unwrap();
    let when = f.0.join("a.glb").metadata().unwrap().modified().unwrap();
    fs::File::options().append(true).open(f.0.join("new/a.glb")).unwrap().set_modified(when).unwrap(); // only Windows copies it too
    let (p, moved) = catch(&f);
    assert!(moved.is_empty());
    assert_eq!(p.finals().unwrap(), set(&["a.glb", "b.glb"]));
    fs::remove_file(f.0.join("a.glb")).unwrap();
    shift(&f, "b.glb", "new/better_name.glb");
    let (p, _) = catch(&f);
    assert_eq!(p.finals().unwrap(), set(&["new/a.glb", "new/better_name.glb"]));
}

#[test]
fn an_agent_finds_a_model_that_moved_while_it_worked() {
    let f = Folder::new();
    f.put("art/oak.glb", "oak").put(SETTINGS, r#"{"models":"art"}"#);
    let (p, _) = catch(&f);
    p.send(vec![item("oak.glb", "taller")], vec![None]).unwrap();
    p.take().unwrap();
    let old = f.0.join("art/oak.glb");
    shift(&f, "art/oak.glb", "art/trees/oak.glb");
    let (p, id) = Project::of(&old).unwrap(); // nobody has looked since
    assert_eq!(id, "trees/oak.glb");
    assert!(!p.finish(&id).unwrap());
    assert!(Project::of(&f.0.join("art/elm.glb")).is_err());
    // The agent saves it where it was.
    f.put("art/oak.glb", "a taller oak");
    let (p, _) = catch(&f);
    assert_eq!(Project::of(&old).unwrap().1, "oak.glb");
    assert_eq!(p.went("oak.glb").as_deref(), Some("trees/oak.glb"));
    assert_eq!(p.went("trees/oak.glb"), None);
}

#[test]
fn agents_hear_that_models_have_a_place() {
    let p = Folder::new().open();
    assert!(p.guide("model-nudge").contains("leave no second copy"));
    assert!(p.help("model-nudge").contains("Save it at the path that the review gives"));
}
