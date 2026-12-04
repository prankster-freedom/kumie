// Tauri のビルド（権限・アイコン・Windows のリソース）と版の表記（2.ARCHITECTURE.md 4 章）。
// リリースビルドでは CI が KUMIE_VERSION_OVERRIDE を渡す。値が変わったら作り直す。
fn main() {
    println!("cargo:rerun-if-env-changed=KUMIE_VERSION_OVERRIDE");
    tauri_build::build();
}
