//! 作業文脈ファイル（FR-032）。エージェントが最初に読むことを想定した Markdown。

use crate::error::Result;
use crate::remote_board::DEFAULT_BRANCH;
use crate::types::{CONTEXT_FILE, WorktreeMeta};
use serde::Serialize;
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContextInput {
    pub name: String,
    pub path: String,
    pub branch: Option<String>,
    pub sparse: Option<Vec<String>>,
    pub meta: WorktreeMeta,
    pub task_url: Option<String>,
    pub board_dir: String,
    pub project_root: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeContext {
    #[serde(flatten)]
    pub input: ContextInput,
    pub markdown: String,
}

fn q(s: &str) -> String {
    if s.chars().any(|c| c.is_whitespace() || c == '"' || c == '\'') {
        format!("\"{}\"", s.replace('"', "\\\""))
    } else {
        s.to_string()
    }
}

pub fn render_context(c: &ContextInput) -> String {
    let m = &c.meta;
    let task = match m.task.as_deref() {
        Some(t) => match c.task_url.as_deref() {
            Some(u) if u != t => format!("{t}（{u}）"),
            _ => t.to_string(),
        },
        None => "（未設定）".to_string(),
    };
    let mut scope: Vec<String> = Vec::new();
    match &c.sparse {
        Some(dirs) => {
            scope.push("次のディレクトリだけがチェックアウトされている（Cone モードのスパースチェックアウト）。".into());
            scope.push("ルート直下と、これらの祖先ディレクトリの直下のファイルも見える。それ以外は意図的に除外している。".into());
            scope.push("除外された場所のファイルが必要なら、推測で作らず、ローカルホワイトボードか担当者に相談すること。".into());
            scope.push(String::new());
            scope.extend(dirs.iter().map(|d| format!("- `{d}/`")));
        }
        None => scope.push("リポジトリ全体がチェックアウトされている。".into()),
    }
    let note = m.note.as_deref().map(|n| n.replace("\r\n", " / ").replace('\n', " / "));
    let mut out: Vec<String> = vec![
        format!("# Kumie 作業文脈: {}", c.name),
        String::new(),
        "このファイルは Kumie が生成する（Git 管理外）。手で編集せず、`kumie assign` 等で更新する。".into(),
        String::new(),
        "## 割り当て".into(),
        String::new(),
        format!("- Worktree: `{}`", c.path),
        format!("- ブランチ: `{}`", c.branch.as_deref().unwrap_or("(detached)")),
        format!("- 担当: {}", m.assignee.as_deref().unwrap_or("（未指定）")),
        format!("- 実行環境: {}", m.environment.as_deref().unwrap_or("local")),
        format!("- タスク: {task}"),
        format!("- 状態: {}", m.status.as_deref().unwrap_or("（未設定）")),
        format!("- メモ: {}", note.as_deref().filter(|n| !n.is_empty()).unwrap_or("（なし）")),
        String::new(),
        "## 見えている範囲".into(),
        String::new(),
    ];
    out.extend(scope);
    // 担当が未指定の Worktree からの追記は、投稿者名の指定が要る（FR-040）
    let author = if m.assignee.is_none() { " --author <投稿者名>" } else { "" };
    out.extend([
        String::new(),
        "## ホワイトボード".into(),
        String::new(),
        "単に「ボード（board）」と言われたら、読むときは両方を読む（`kumie board list`・`kumie board show <ファイル名>`）。書くときは、ローカルとリモートのどちらに書くかを指示した人に確認する。".into(),
        String::new(),
        format!("ローカルホワイトボード: この PC の全 Worktree 共通、Git 管理外。場所は `{}`", c.board_dir),
        String::new(),
        "- 一覧: `kumie local-board list`".into(),
        "- 読む: `kumie local-board show <ファイル名>`".into(),
        format!("- 追記: `kumie local-board append <ファイル名> --text {}{author}`", q("本文")),
        String::new(),
        format!(
            "リモートホワイトボード: origin の Orphan ブランチ `{DEFAULT_BRANCH}`。他の PC とも共有され、書くたびにコミットして push される。"
        ),
        String::new(),
        "- 一覧: `kumie remote-board list`".into(),
        "- 読む: `kumie remote-board show <ファイル名>`".into(),
        format!("- 追記: `kumie remote-board append <ファイル名> --text {}{author}`", q("本文")),
        String::new(),
        "## 状態の申告".into(),
        String::new(),
        "この Worktree の中で実行すると、自分の割り当てが更新される。".into(),
        String::new(),
        "- 作業中: `kumie status set active --note \"いまやっていること\"`".into(),
        "- 確認待ち: `kumie status set review`".into(),
        "- 詰まった: `kumie status set blocked --note \"理由\"`".into(),
        String::new(),
    ]);
    out.join("\n")
}

pub fn write_context_file(c: &ContextInput) -> Result<()> {
    fs::write(Path::new(&c.path).join(CONTEXT_FILE), render_context(c))?;
    Ok(())
}
