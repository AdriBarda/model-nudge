use super::*;
use std::sync::atomic::{AtomicU32, Ordering};

struct Folder(PathBuf);
impl Folder {
    fn new() -> Folder {
        static NEXT: AtomicU32 = AtomicU32::new(0);
        let dir = std::env::temp_dir().join(format!("asset-review-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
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
    p.set_final("b.glb", true).unwrap();
    p.set_final("a.glb", true).unwrap();
    assert!(p.set_final("nope.glb", true).is_err());
    assert_eq!(fs::read_to_string(f.0.join(".asset-review/final.json")).unwrap(), "[\n  \"a.glb\",\n  \"b.glb\"\n]\n");
    assert!(p.send(vec![item("a.glb", "x")], vec![]).unwrap_err().to_string().contains("is final"));
    p.set_final("a.glb", false).unwrap();
    assert!(p.send(vec![item("a.glb", "x")], vec![]).is_ok());
    assert!(fs::read_to_string(f.0.join(".asset-review/.gitignore")).unwrap().contains("!final.json"));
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
fn finds_the_project_from_a_folder_inside() {
    let f = Folder::new();
    f.put("deep/er/a.glb", "").put(SETTINGS, "{}");
    assert_eq!(Project::find(&f.0.join("deep/er")).unwrap().root(), f.open().root());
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
