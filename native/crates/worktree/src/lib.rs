use std::collections::HashSet;

fn paths(output: &str) -> impl Iterator<Item = &str> {
    output.split('\0').filter(|path| !path.is_empty())
}

fn ancestors(path: &str) -> impl Iterator<Item = &str> {
    path.match_indices('/').map(|(i, _)| &path[..i])
}

/// Select ignored paths for a worktree copy from NUL-delimited `git ls-files` results.
/// A wholly ignored directory can replace its files only if every file is eligible.
pub fn select(
    ignored: &str,
    included: &str,
    directories: &str,
    tracked: &str,
    excluded: &[String],
) -> Vec<String> {
    let included: HashSet<_> = paths(included).collect();
    let excluded: HashSet<_> = excluded
        .iter()
        .map(|s| s.strip_suffix('/').unwrap_or(s))
        .collect();
    let tracked: HashSet<_> = paths(tracked).collect();
    let tracked_dirs: HashSet<_> = tracked.iter().flat_map(|p| ancestors(p)).collect();
    let mut whole: HashSet<_> = paths(directories)
        .filter_map(|p| p.strip_suffix('/'))
        .collect();
    let mut files = Vec::new();
    for file in paths(ignored) {
        if included.contains(file)
            && !tracked.contains(file)
            && !tracked_dirs.contains(file)
            && !ancestors(file).any(|dir| excluded.contains(dir) || tracked.contains(dir))
        {
            files.push(file);
        } else {
            for dir in ancestors(file) {
                whole.remove(dir);
            }
        }
    }
    if files.is_empty() {
        return Vec::new();
    }
    let mut result = Vec::new();
    let mut collapsed = HashSet::new();
    for dir in paths(directories).filter_map(|p| p.strip_suffix('/')) {
        if whole.contains(dir) && collapsed.insert(dir) {
            result.push(dir.to_owned());
        }
    }
    result.extend(
        files
            .into_iter()
            .filter(|file| !ancestors(file).any(|dir| whole.contains(dir)))
            .map(str::to_owned),
    );
    result
}
