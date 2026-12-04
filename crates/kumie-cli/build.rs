// 版の表記（ARC-014 / 2.ARCHITECTURE.md 4 章）。リリースビルドでは CI が KUMIE_VERSION_OVERRIDE を渡す。
// 値が変わったときに作り直すよう、cargo に知らせる（埋め込みは src/main.rs の option_env!）。
fn main() {
    println!("cargo:rerun-if-env-changed=KUMIE_VERSION_OVERRIDE");
}
