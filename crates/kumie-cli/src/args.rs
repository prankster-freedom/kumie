//! 引数の解釈（ARC-002）。不明なオプションや値の欠落は誤り（終了コード 2）にする。

use std::collections::HashMap;

#[derive(Clone, Copy)]
struct Spec {
    long: &'static str,
    short: Option<char>,
    takes_value: bool,
}

const SPECS: &[Spec] = &[
    Spec { long: "json", short: None, takes_value: false },
    Spec { long: "root", short: None, takes_value: true },
    Spec { long: "help", short: Some('h'), takes_value: false },
    Spec { long: "version", short: Some('v'), takes_value: false },
    Spec { long: "branch", short: Some('b'), takes_value: true },
    Spec { long: "base", short: None, takes_value: true },
    Spec { long: "sparse", short: None, takes_value: true },
    Spec { long: "assignee", short: Some('a'), takes_value: true },
    Spec { long: "env", short: None, takes_value: true },
    Spec { long: "task", short: Some('t'), takes_value: true },
    Spec { long: "status", short: Some('s'), takes_value: true },
    Spec { long: "note", short: Some('n'), takes_value: true },
    Spec { long: "force", short: Some('f'), takes_value: false },
    Spec { long: "stash", short: None, takes_value: false },
    Spec { long: "ref", short: None, takes_value: true },
    Spec { long: "depth", short: None, takes_value: true },
    Spec { long: "text", short: None, takes_value: true },
    Spec { long: "file", short: None, takes_value: true },
    Spec { long: "author", short: None, takes_value: true },
    Spec { long: "overwrite", short: None, takes_value: false },
    Spec { long: "local", short: None, takes_value: false },
    Spec { long: "remote", short: None, takes_value: false },
    Spec { long: "with", short: Some('w'), takes_value: true },
];

#[derive(Debug, Default)]
pub struct Args {
    pub positionals: Vec<String>,
    values: HashMap<&'static str, String>,
    flags: Vec<&'static str>,
}

impl Args {
    pub fn get(&self, long: &str) -> Option<&str> {
        self.values.get(long).map(String::as_str)
    }

    pub fn flag(&self, long: &str) -> bool {
        self.flags.contains(&long)
    }
}

fn find_long(name: &str) -> Option<Spec> {
    SPECS.iter().copied().find(|s| s.long == name)
}

fn find_short(c: char) -> Option<Spec> {
    SPECS.iter().copied().find(|s| s.short == Some(c))
}

pub fn parse(argv: &[String]) -> Result<Args, String> {
    let mut a = Args::default();
    let mut i = 0;
    let mut only_positionals = false;
    while i < argv.len() {
        let arg = &argv[i];
        i += 1;
        if only_positionals || arg == "-" || !arg.starts_with('-') {
            a.positionals.push(arg.clone());
            continue;
        }
        if arg == "--" {
            only_positionals = true;
            continue;
        }
        let (spec, inline) = if let Some(rest) = arg.strip_prefix("--") {
            let (name, inline) = match rest.split_once('=') {
                Some((n, v)) => (n, Some(v.to_string())),
                None => (rest, None),
            };
            (find_long(name).ok_or_else(|| format!("不明なオプションです: --{name}"))?, inline)
        } else {
            let mut chars = arg[1..].chars();
            let c = chars.next().unwrap_or('-');
            let rest: String = chars.collect();
            let spec = find_short(c).ok_or_else(|| format!("不明なオプションです: -{c}"))?;
            (spec, (!rest.is_empty()).then_some(rest))
        };
        if spec.takes_value {
            let v = match inline {
                Some(v) => v,
                None if i < argv.len() => {
                    i += 1;
                    argv[i - 1].clone()
                }
                None => return Err(format!("--{} に値を指定してください", spec.long)),
            };
            a.values.insert(spec.long, v);
        } else {
            if inline.is_some() {
                return Err(format!("--{} は値をとりません", spec.long));
            }
            a.flags.push(spec.long);
        }
    }
    Ok(a)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn v(s: &[&str]) -> Vec<String> {
        s.iter().map(|x| x.to_string()).collect()
    }

    #[test]
    fn parses_options_and_positionals() {
        let a = parse(&v(&["add", "wt", "--sparse=a,b", "-b", "feat", "--json", "--note", "x y"])).unwrap();
        assert_eq!(a.positionals, v(&["add", "wt"]));
        assert_eq!(a.get("sparse"), Some("a,b"));
        assert_eq!(a.get("branch"), Some("feat"));
        assert_eq!(a.get("note"), Some("x y"));
        assert!(a.flag("json"));
    }

    #[test]
    fn rejects_unknown_and_missing_value() {
        assert!(parse(&v(&["list", "--bogus"])).is_err());
        assert!(parse(&v(&["add", "--branch"])).is_err());
        assert!(parse(&v(&["--json=1"])).is_err());
    }
}
