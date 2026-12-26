use std::fs;
use std::path::PathBuf;
use std::process::{Command, Output};

fn run(args: &[&str], at: &PathBuf) -> Output {
    Command::new(env!("CARGO_BIN_EXE_model-nudge")).args(args).current_dir(at).output().unwrap()
}

#[test]
fn answers_and_exit_codes() {
    let dir = std::env::temp_dir().join(format!("model-nudge-cli-{}", std::process::id()));
    fs::create_dir_all(dir.join("sub")).unwrap();
    fs::write(dir.join("sub/a.glb"), "").unwrap();
    let text = |o: &Output| String::from_utf8(o.stdout.clone()).unwrap();

    let list = run(&["models"], &dir);
    assert!(list.status.success());
    assert_eq!(text(&list), "sub/a.glb\n");
    assert_eq!(text(&run(&["final", "--json"], &dir)), "[]\n");
    let none = run(&["next", "--now"], &dir);
    assert!(none.status.success() && none.stdout.is_empty());

    for bad in [&["dance"][..], &[], &["next", "--soon"], &["models", "missing"], &["models", "a", "b"], &["done"], &["done", "missing.glb"], &["picture"], &["picture", "sub/a.glb", "--from"], &["picture", "sub/a.glb", "--at", "1,2"], &["picture", "sub/a.glb", "--out", "a.png"], &["next", "--before"]] {
        let o = run(bad, &dir);
        assert!(!o.status.success() && o.stdout.is_empty() && !o.stderr.is_empty(), "{bad:?}");
    }
    assert!(!run(&["done", "sub/a.glb"], &dir).status.success(), "the app never opened this folder");
    fs::create_dir(dir.join(".model-nudge")).unwrap();
    assert_eq!(text(&run(&["done", "sub/a.glb"], &dir)), "The reviewer sees that sub/a.glb is ready.\n");
    assert!(dir.join(".model-nudge/ready").is_dir());
    fs::create_dir(dir.join("new")).unwrap();
    fs::rename(dir.join("sub/a.glb"), dir.join("new/a.glb")).unwrap();
    let said = text(&run(&["done", "sub/a.glb"], &dir));
    assert!(said.contains("new/a.glb is ready") && said.contains("has moved it"), "{said}");
    fs::write(dir.join("sub/a.glb"), "changed").unwrap();
    let said = text(&run(&["done", "sub/a.glb"], &dir));
    assert!(said.contains("delete this copy"), "{said}");
    assert!(text(&run(&["--help"], &dir)).contains("model-nudge next"));
    fs::remove_dir_all(&dir).unwrap();
}
