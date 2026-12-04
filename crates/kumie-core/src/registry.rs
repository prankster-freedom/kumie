//! 登録簿（FR-002）。利用者のホームの `.kumie/projects.json`（`KUMIE_HOME` で変更可）。
//!
//! テストは並行して動くため、場所は環境変数ではなく `Registry::new` の引数でも渡せる。

use crate::error::{ErrorCode, KumieError, Result};
use crate::lock::{DEFAULT_TIMEOUT, with_lock};
use crate::types::{BARE_DIR, META_DIR, ProjectEntry};
use crate::util::{path_str, real_path};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Default, Serialize, Deserialize)]
struct RegistryFile {
    #[serde(default)]
    projects: Vec<RegistryItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct RegistryItem {
    root: String,
    name: String,
}

#[derive(Debug, Clone)]
pub struct Registry {
    home: PathBuf,
}

fn user_home() -> PathBuf {
    let var = if cfg!(windows) { "USERPROFILE" } else { "HOME" };
    std::env::var_os(var).map(PathBuf::from).unwrap_or_else(|| PathBuf::from("."))
}

impl Registry {
    pub fn new(home: impl Into<PathBuf>) -> Self {
        Registry { home: home.into() }
    }

    /// `KUMIE_HOME`、なければ `~/.kumie`
    pub fn from_env() -> Self {
        match std::env::var_os("KUMIE_HOME") {
            Some(h) if !h.is_empty() => Registry::new(PathBuf::from(h)),
            _ => Registry::new(user_home().join(META_DIR)),
        }
    }

    pub fn path(&self) -> PathBuf {
        self.home.join("projects.json")
    }

    fn read(&self) -> RegistryFile {
        fs::read_to_string(self.path())
            .ok()
            .and_then(|t| serde_json::from_str(&t).ok())
            .unwrap_or_default()
    }

    fn write(&self, reg: &RegistryFile) -> Result<()> {
        fs::create_dir_all(&self.home)?;
        let file = self.path();
        let tmp = self.home.join(format!("projects.json.{}.tmp", std::process::id()));
        fs::write(&tmp, serde_json::to_string_pretty(reg)? + "\n")?;
        fs::rename(&tmp, &file)?;
        Ok(())
    }

    fn locked<T>(&self, f: impl FnOnce() -> Result<T>) -> Result<T> {
        fs::create_dir_all(&self.home)?;
        with_lock(&self.home.join("projects.json.lock"), DEFAULT_TIMEOUT, f)
    }

    pub fn list(&self) -> Vec<ProjectEntry> {
        self.read()
            .projects
            .iter()
            .enumerate()
            .map(|(i, p)| ProjectEntry {
                id: i + 1,
                name: p.name.clone(),
                root: p.root.clone(),
                exists: Path::new(&p.root).join(BARE_DIR).is_dir(),
            })
            .collect()
    }

    /// 番号（1 から）で引く
    pub fn get(&self, id: usize) -> Result<ProjectEntry> {
        self.list()
            .into_iter()
            .find(|p| p.id == id)
            .ok_or_else(|| KumieError::not_found(format!("プロジェクトが見つかりません: {id}")))
    }

    /// ルートで引く
    pub fn find(&self, root: &Path) -> Option<ProjectEntry> {
        let abs = real_path(root);
        self.list().into_iter().find(|p| real_path(Path::new(&p.root)) == abs)
    }

    pub fn register(&self, root: &Path) -> Result<Vec<ProjectEntry>> {
        let abs = real_path(root);
        if !abs.join(BARE_DIR).is_dir() {
            return Err(KumieError::new(
                ErrorCode::NotAProject,
                format!("{BARE_DIR} がありません: {}", path_str(&abs)),
            ));
        }
        self.locked(|| {
            let mut reg = self.read();
            if !reg.projects.iter().any(|p| real_path(Path::new(&p.root)) == abs) {
                let name = abs.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
                reg.projects.push(RegistryItem { root: path_str(&abs), name });
                self.write(&reg)?;
            }
            Ok(())
        })?;
        Ok(self.list())
    }

    pub fn unregister(&self, root: &Path) -> Result<Vec<ProjectEntry>> {
        let abs = real_path(root);
        self.locked(|| {
            let mut reg = self.read();
            reg.projects.retain(|p| real_path(Path::new(&p.root)) != abs);
            self.write(&reg)
        })?;
        Ok(self.list())
    }
}
