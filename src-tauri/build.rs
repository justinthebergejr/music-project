use std::path::Path;

fn main() {
    // Embed the fast stream resolver (built by `npm run build:resolver`). Without it the
    // app still builds; the fast path just stays off and yt-dlp handles playback.
    let source = Path::new("../dist-resolver/resolver.js");
    println!("cargo:rerun-if-changed={}", source.display());
    let out = Path::new(&std::env::var("OUT_DIR").expect("OUT_DIR")).join("resolver.js");
    let bundle = std::fs::read_to_string(source).unwrap_or_default();
    std::fs::write(out, bundle).expect("write resolver bundle");

    tauri_build::build()
}
