//! 人間向けの表示（ARC-002）。機械向けは `--json` を使う。

use kumie_core::{BranchWork, RemoteWork, SizeSource, TreeInfo, UsageList, WorktreeInfo, estimate_tokens};

/// 表示幅（全角文字は 2）
fn width(s: &str) -> usize {
    s.chars().map(|c| if ('\u{3000}'..='\u{ffff}').contains(&c) { 2 } else { 1 }).sum()
}

pub fn table(rows: &[Vec<String>]) -> String {
    if rows.is_empty() {
        return String::new();
    }
    let cols = rows[0].len();
    let widths: Vec<usize> =
        (0..cols).map(|i| rows.iter().map(|r| r.get(i).map(|c| width(c)).unwrap_or(0)).max().unwrap_or(0)).collect();
    rows.iter()
        .map(|r| {
            r.iter()
                .enumerate()
                .map(|(i, c)| {
                    if i == r.len() - 1 {
                        c.clone()
                    } else {
                        format!("{c}{}", " ".repeat(widths[i].saturating_sub(width(c))))
                    }
                })
                .collect::<Vec<_>>()
                .join("  ")
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn s(v: &str) -> String {
    v.to_string()
}

pub fn format_worktrees(list: &[WorktreeInfo]) -> String {
    if list.is_empty() {
        return s("Worktree はまだありません。`kumie add <name>` で作成します。");
    }
    let mut rows = vec![["NAME", "BRANCH", "ASSIGNEE", "STATUS", "CHANGES", "PUSH", "SPARSE", "TASK"].map(s).to_vec()];
    for w in list {
        let m = &w.meta;
        rows.push(vec![
            format!("{}{}", w.name, if w.missing { " (missing)" } else { "" }),
            w.branch.clone().unwrap_or_else(|| w.head.chars().take(8).collect()),
            m.assignee.clone().unwrap_or_else(|| s("-")),
            m.status.clone().unwrap_or_else(|| s("-")),
            w.dirty.to_string(),
            w.ahead.map(|a| a.to_string()).unwrap_or_else(|| s("-")),
            w.sparse.as_ref().map(|d| d.join(",")).unwrap_or_else(|| s("(all)")),
            m.task.clone().unwrap_or_else(|| s("-")),
        ]);
    }
    table(&rows)
}

pub fn format_worktree(w: &WorktreeInfo) -> String {
    let m = &w.meta;
    let dash = |v: &Option<String>| v.clone().unwrap_or_else(|| s("-"));
    let push = match w.ahead {
        None => s("(no upstream)"),
        Some(a) => format!(
            "{a} ahead / {} behind {}",
            w.behind.unwrap_or(0),
            w.upstream.clone().unwrap_or_default()
        ),
    };
    [
        format!("name:      {}", w.name),
        format!("path:      {}", w.path),
        format!("branch:    {}", w.branch.clone().unwrap_or_else(|| s("(detached)"))),
        format!("assignee:  {}", dash(&m.assignee)),
        format!("env:       {}", dash(&m.environment)),
        format!("status:    {}", dash(&m.status)),
        format!("task:      {}", dash(&m.task)),
        format!("note:      {}", dash(&m.note)),
        format!("changes:   {}", w.dirty),
        format!("push:      {push}"),
        format!("sparse:    {}", w.sparse.as_ref().map(|d| d.join(", ")).unwrap_or_else(|| s("(all)"))),
    ]
    .join("\n")
}

fn human(bytes: u64) -> String {
    if bytes < 1024 {
        format!("{bytes} B")
    } else if bytes < 1024 * 1024 {
        format!("{:.1} KB", bytes as f64 / 1024.0)
    } else {
        format!("{:.1} MB", bytes as f64 / 1024.0 / 1024.0)
    }
}

pub fn format_tree(t: &TreeInfo, depth: usize) -> String {
    let size_of = |bytes: u64, sized: u64, files: u64| {
        if t.size_source == SizeSource::None || sized == 0 {
            s("-")
        } else {
            format!("{} ~{} tok{}", human(bytes), estimate_tokens(bytes), if sized < files { "+" } else { "" })
        }
    };
    let r = &t.root_files;
    let mut rows = vec![["DIR", "FILES", "SIZE / TOKENS"].map(s).to_vec()];
    rows.push(vec![s("(root files)"), r.files.to_string(), size_of(r.bytes, r.sized_files, r.files)]);
    for d in &t.dirs {
        let level = d.path.split('/').count();
        if level > depth {
            continue;
        }
        let last = d.path.rsplit('/').next().unwrap_or("");
        rows.push(vec![
            format!("{}{last}/", "  ".repeat(level - 1)),
            d.files.to_string(),
            size_of(d.bytes, d.sized_files, d.files),
        ]);
    }
    let src = match t.size_source {
        SizeSource::Github => "GitHub API",
        SizeSource::Local => "checked-out files only",
        SizeSource::None => "unknown",
    };
    let short: String = t.commit.chars().take(8).collect();
    format!("{} ({short})  files: {}  size source: {src}\n{}", t.reference, t.total_files, table(&rows))
}

/// FR-060 の一覧
pub fn format_branches(list: &[BranchWork]) -> String {
    if list.is_empty() {
        return s("Worktree に紐づいていないブランチはありません。");
    }
    let mut rows = vec![["BRANCH", "WHERE", "AHEAD/BEHIND", "MERGED", "AGENT (推測)", "IN USE", "LAST COMMIT", "SUBJECT"].map(s).to_vec()];
    rows.extend(list.iter().map(|b| {
        let place = match (b.local, b.remote) {
            (true, true) => "local+remote",
            (true, false) => "local",
            _ => "remote",
        };
        let ab = match (b.ahead, b.behind) {
            (Some(a), Some(c)) => format!("+{a}/-{c}"),
            _ => s("-"),
        };
        let users: Vec<String> = b.usage.iter().map(|u| u.who()).collect();
        vec![
            b.branch.clone(),
            s(place),
            ab,
            s(if b.merged { "yes" } else { "no" }),
            b.agent.clone().unwrap_or_else(|| s("-")),
            if users.is_empty() { s("-") } else { users.join(",") },
            b.last_commit_at.clone(),
            b.subject.clone(),
        ]
    }));
    table(&rows)
}

/// FR-036 の記録
pub fn format_usage(u: &UsageList) -> String {
    let me = u.me.as_ref().map(|m| format!("{}@{}", m.user, m.host)).unwrap_or_else(|| s("（user.name が未設定）"));
    let mut text = format!("自分: {me}\n");
    if u.branches.is_empty() {
        text.push_str("使用中の記録はありません。");
    } else {
        let mut rows = vec![["BRANCH", "USER@HOST", "WORKTREE", "ASSIGNEE", "SINCE"].map(s).to_vec()];
        for (b, rs) in &u.branches {
            for r in rs {
                rows.push(vec![
                    b.clone(),
                    r.who(),
                    r.worktree.clone().unwrap_or_else(|| s("-")),
                    r.assignee.clone().unwrap_or_else(|| s("-")),
                    r.since.clone(),
                ]);
            }
        }
        text.push_str(&table(&rows));
    }
    text
}

pub fn format_remote(list: &[RemoteWork]) -> String {
    if list.is_empty() {
        return s("Worktree に紐づいていないリモートブランチはありません。");
    }
    let mut rows = vec![["BRANCH", "AGENT (推測)", "LAST COMMIT", "SUBJECT"].map(s).to_vec()];
    rows.extend(list.iter().map(|r| {
        vec![r.branch.clone(), r.agent.clone().unwrap_or_else(|| s("-")), r.last_commit_at.clone(), r.subject.clone()]
    }));
    table(&rows)
}
