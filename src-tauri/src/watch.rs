use std::{fs, path::{Path, PathBuf}, time::SystemTime};

/// The most recently changed .aia file in the folder, if it changed after `since`.
pub fn newest_aia(dir: &Path, since: SystemTime) -> Option<(PathBuf, SystemTime)> {
    fs::read_dir(dir)
        .ok()?
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.extension().is_some_and(|e| e.eq_ignore_ascii_case("aia")))
        .filter_map(|path| {
            let modified = fs::metadata(&path).ok()?.modified().ok()?;
            (modified > since).then_some((path, modified))
        })
        .max_by_key(|(_, modified)| *modified)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    fn dir(name: &str, files: &[(&str, u64)]) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("aia-watch-{}-{name}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        for (file, seconds) in files {
            let f = fs::File::create(dir.join(file)).unwrap();
            f.set_modified(at(*seconds)).unwrap();
        }
        dir
    }
    fn at(seconds: u64) -> SystemTime {
        SystemTime::UNIX_EPOCH + Duration::from_secs(seconds)
    }

    #[test]
    fn picks_the_newest_copy_whatever_the_browser_named_it() {
        let d = dir("newest", &[("Game.aia", 10), ("Game (1).AIA", 30), ("photo.png", 40)]);
        assert_eq!(newest_aia(&d, at(0)).unwrap().0, d.join("Game (1).AIA"));
    }

    #[test]
    fn ignores_files_that_were_there_before() {
        let d = dir("old", &[("Game.aia", 10)]);
        assert!(newest_aia(&d, at(10)).is_none());
    }

    #[test]
    fn missing_folder_is_not_an_error() {
        assert!(newest_aia(Path::new("/no/such/folder"), at(0)).is_none());
    }
}
