//! `.kumie/metadata.json` の読み書き（FR-030、ARC-010）。

use crate::error::{KumieError, Result};
use crate::lock::{DEFAULT_TIMEOUT, with_lock};
use crate::types::{ASSIGNEES, ENVIRONMENTS, MetadataFile, STATUSES, WorktreeMeta};
use crate::util::iso_now;
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

static TMP_SEQ: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone)]
pub struct MetadataStore {
    pub file: PathBuf,
    meta_dir: PathBuf,
    lock_file: PathBuf,
}

impl MetadataStore {
    pub fn new(meta_dir: &Path) -> Self {
        MetadataStore {
            file: meta_dir.join("metadata.json"),
            lock_file: meta_dir.join("metadata.lock"),
            meta_dir: meta_dir.to_path_buf(),
        }
    }

    pub fn read(&self) -> Result<MetadataFile> {
        match fs::read_to_string(&self.file) {
            Ok(text) => Ok(serde_json::from_str(&text).unwrap_or_default()),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(MetadataFile::default()),
            Err(e) => Err(e.into()),
        }
    }

    pub fn get(&self, name: &str) -> Result<WorktreeMeta> {
        Ok(self.read()?.worktrees.remove(name).unwrap_or_default())
    }

    fn write(&self, data: &MetadataFile) -> Result<()> {
        fs::create_dir_all(&self.meta_dir)?;
        let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
        let tmp = self.meta_dir.join(format!("metadata.json.{}.{seq}.tmp", std::process::id()));
        fs::write(&tmp, serde_json::to_string_pretty(data)? + "\n")?;
        fs::rename(&tmp, &self.file)?;
        Ok(())
    }

    /// 指定した属性だけを更新する。空文字は属性の削除とみなす。
    pub fn update(&self, name: &str, patch: &WorktreeMeta) -> Result<WorktreeMeta> {
        validate_meta(patch)?;
        fs::create_dir_all(&self.meta_dir)?;
        with_lock(&self.lock_file, DEFAULT_TIMEOUT, || {
            let mut data = self.read()?;
            let mut next = data.worktrees.get(name).cloned().unwrap_or_default();
            fn apply(slot: &mut Option<String>, v: &Option<String>) {
                match v.as_deref() {
                    None => {}
                    Some("") => *slot = None,
                    Some(s) => *slot = Some(s.to_string()),
                }
            }
            apply(&mut next.assignee, &patch.assignee);
            apply(&mut next.environment, &patch.environment);
            apply(&mut next.task, &patch.task);
            apply(&mut next.status, &patch.status);
            apply(&mut next.note, &patch.note);
            next.updated_at = Some(iso_now());
            data.worktrees.insert(name.to_string(), next.clone());
            self.write(&data)?;
            Ok(next)
        })
    }

    pub fn remove(&self, name: &str) -> Result<()> {
        fs::create_dir_all(&self.meta_dir)?;
        with_lock(&self.lock_file, DEFAULT_TIMEOUT, || {
            let mut data = self.read()?;
            if data.worktrees.remove(name).is_some() {
                self.write(&data)?;
            }
            Ok(())
        })
    }
}

/// 作業主体・状態・実行環境の値を検査する（空文字は削除の指定なので通す）
pub fn validate_meta(m: &WorktreeMeta) -> Result<()> {
    if let Some(a) = m.assignee.as_deref().filter(|s| !s.is_empty()) {
        let custom = a.strip_prefix("custom:").is_some_and(|n| !n.is_empty());
        if !ASSIGNEES.contains(&a) && !custom {
            return Err(KumieError::invalid(format!(
                "作業主体が不正です: {a}（{} / custom:<名前>）",
                ASSIGNEES.join(" / ")
            )));
        }
    }
    if let Some(s) = m.status.as_deref().filter(|s| !s.is_empty()) {
        if !STATUSES.contains(&s) {
            return Err(KumieError::invalid(format!("状態が不正です: {s}（{}）", STATUSES.join(" / "))));
        }
    }
    if let Some(e) = m.environment.as_deref().filter(|s| !s.is_empty()) {
        if !ENVIRONMENTS.contains(&e) {
            return Err(KumieError::invalid(format!("実行環境が不正です: {e}（{}）", ENVIRONMENTS.join(" / "))));
        }
    }
    Ok(())
}
