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
    let (p, g) = (f.open(), f.open().guide("asset-review"));
    assert!(g.contains(&format!("asset-review next \"{}\"", p.root().display())) && g.contains(&format!("asset-review final \"{}\"", p.root().display())), "{g}");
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
    f.put("shop/asset-review.json", r#"{"models":"./art/fbx"}"#);
    assert_eq!(Project::open(&f.0.join("shop")).unwrap().base(), "art/fbx");
}

#[test]
fn a_viewer_gets_paths_and_follows() {
    let f = Folder::new();
    f.put("a chair.glb", "").put(SETTINGS, r#"{"viewer":{"command":["tools/show","--view={view}","{model}"]}}"#);
    let p = f.open();
    let viewer = p.settings.viewer.clone().unwrap();
    assert!(viewer.follows() && viewer.label == "View in engine");
    let command = p.viewer_command("a chair.glb").unwrap();
    assert_eq!(Path::new(command.get_program()), p.root().join("tools/show"));
    let words: Vec<_> = command.get_args().map(|w| w.to_string_lossy().into_owned()).collect();
    assert_eq!(words, [format!("--view={}", p.root().join(".asset-review").join("view.json").display()), p.root().join("a chair.glb").display().to_string()]);
    assert!(p.viewer_command("../x.glb").is_err());

    let mut eye = Eye { id: "a chair.glb".into(), modified: 7, camera: [1.0, 2.0, 3.0], target: [0.0; 3], fov: 32.0 };
    p.show(&eye, 2).unwrap();
    let file = p.root().join(".asset-review/view.json");
    let seen: serde_json::Value = serde_json::from_str(&fs::read_to_string(&file).unwrap()).unwrap();
    assert_eq!((&seen["camera"][2], &seen["front"], &seen["modified"]), (&3.0.into(), &2.into(), &7.into()));
    assert_eq!(seen["model"], p.root().join("a chair.glb").display().to_string());
    eye.fov = f64::NAN;
    assert!(p.show(&eye, 2).is_err());
    p.hide();
    assert!(!file.exists());

    f.put(SETTINGS, r#"{"viewer":{"label":"Play","command":["engine","{model}"]}}"#);
    let p = f.open();
    assert_eq!(p.viewer_command("a chair.glb").unwrap().get_program(), "engine");
    assert!(!p.settings.viewer.unwrap().follows());
    f.put(SETTINGS, r#"{"viewer":{"command":[]}}"#);
    assert!(Project::open(&f.0).is_err());
}

#[test]
fn a_viewer_that_reads_all_the_time_misses_nothing() {
    let f = Folder::new();
    f.put("a.glb", "");
    let p = f.open();
    let eye = |n: u64| Eye { id: "a.glb".into(), modified: n, camera: [0.0; 3], target: [0.0; 3], fov: 32.0 };
    p.show(&eye(0), 0).unwrap();
    let file = p.root().join(".asset-review/view.json");
    let reader = std::thread::spawn(move || loop {
        let Ok(text) = fs::read_to_string(&file) else { continue };
        let seen: serde_json::Value = serde_json::from_str(&text).expect("never half a file");
        if seen["modified"] == 300 {
            break;
        }
    });
    for n in 1..=300 {
        p.show(&eye(n), 0).unwrap();
    }
    reader.join().unwrap();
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
