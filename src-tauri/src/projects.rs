//! Projects on disk: one .aia file each, in one folder.
use std::{fs, io::Write, path::{Path, PathBuf}, time::{SystemTime, UNIX_EPOCH}};

#[derive(serde::Serialize, Debug, PartialEq)]
pub struct ProjectFile {
    pub name: String,
    pub created: u64,
    pub modified: u64,
}

fn millis(time: std::io::Result<SystemTime>) -> u64 {
    time.ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as u64)
}

/// The page may name files only inside the folder, so nothing but letters, digits and _ is accepted.
fn path(dir: &Path, name: &str) -> Result<PathBuf, String> {
    let valid = name.starts_with(|c: char| c.is_ascii_alphabetic()) && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_');
    let device = ["CON", "PRN", "AUX", "NUL"].iter().any(|d| d.eq_ignore_ascii_case(name))
        || (name.len() == 4 && ["COM", "LPT"].iter().any(|d| d.eq_ignore_ascii_case(&name[..3])) && name.as_bytes()[3].is_ascii_digit());
    if valid && !device { Ok(dir.join(format!("{name}.aia"))) } else { Err(format!("Така назва не підходить: {name}")) }
}

pub fn list(dir: &Path) -> Result<Vec<ProjectFile>, String> {
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let mut files: Vec<_> = fs::read_dir(dir)
        .map_err(|e| e.to_string())?
        .flatten()
        .map(|entry| entry.path())
        .filter(|p| p.extension().is_some_and(|e| e == "aia"))
        .filter_map(|p| {
            let meta = fs::metadata(&p).ok()?;
            Some(ProjectFile { name: p.file_stem()?.to_str()?.to_owned(), created: millis(meta.created()), modified: millis(meta.modified()) })
        })
        .collect();
    files.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(files)
}

pub fn read(dir: &Path, name: &str) -> Result<Vec<u8>, String> {
    fs::read(path(dir, name)?).map_err(|e| format!("Не вдалося прочитати {name}.aia: {e}"))
}

/// Replaces the file in one step: a crash or a full disk leaves the previous version whole.
pub fn write(dir: &Path, name: &str, bytes: &[u8], create: bool) -> Result<(), String> {
    let target = path(dir, name)?;
    if create && target.exists() {
        return Err(format!("Файл {name}.aia вже є"));
    }
    replace(&target, bytes).map_err(|e| format!("Не вдалося зберегти {name}.aia: {e}"))
}

fn replace(target: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let created = fs::metadata(target).and_then(|m| m.created()).ok();
    let temporary = target.with_extension("tmp");
    let mut file = fs::File::create(&temporary)?;
    file.write_all(bytes)?;
    if let Some(created) = created {
        keep_created(&file, created);
    }
    file.sync_all()?;
    drop(file);
    fs::rename(temporary, target)
}

/// The editor shows the creation date; without this it would change with every save.
#[cfg(any(target_os = "macos", windows))]
fn keep_created(file: &fs::File, created: SystemTime) {
    #[cfg(target_os = "macos")]
    use std::os::macos::fs::FileTimesExt;
    #[cfg(windows)]
    use std::os::windows::fs::FileTimesExt;
    let _ = file.set_times(fs::FileTimes::new().set_created(created));
}
#[cfg(not(any(target_os = "macos", windows)))]
fn keep_created(_: &fs::File, _: SystemTime) {}

pub fn remove(dir: &Path, name: &str) -> Result<(), String> {
    fs::remove_file(path(dir, name)?).map_err(|e| format!("Не вдалося видалити {name}.aia: {e}"))
}

/// Saves a copy next to files that are there already, never over them.
pub fn export(dir: &Path, file: &str, bytes: &[u8]) -> Result<PathBuf, String> {
    let name = file.strip_suffix(".aia").ok_or("Експортувати можна лише .aia")?;
    let first = path(dir, name)?;
    for n in 0..1000 {
        let target = if n == 0 { first.clone() } else { dir.join(format!("{name} ({n}).aia")) };
        match fs::File::create_new(&target) {
            Ok(mut f) => return f.write_all(bytes).map(|_| target).map_err(|e| e.to_string()),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(format!("Не вдалося зберегти {file}: {e}")),
        }
    }
    Err(format!("Забагато файлів із назвою {name}"))
}

fn pref_path(dir: &Path, key: &str) -> Result<PathBuf, String> {
    if ["settings", "backpack"].contains(&key) { Ok(dir.join(format!("{key}.json"))) } else { Err(format!("Невідоме налаштування: {key}")) }
}

pub fn read_pref(dir: &Path, key: &str) -> Result<String, String> {
    match fs::read_to_string(pref_path(dir, key)?) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        other => other.map_err(|e| e.to_string()),
    }
}

pub fn write_pref(dir: &Path, key: &str, value: &str) -> Result<(), String> {
    let target = pref_path(dir, key)?;
    fs::create_dir_all(dir).and_then(|_| replace(&target, value.as_bytes())).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("aia-projects-{}-{name}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn saves_lists_and_removes() {
        let d = dir("save");
        write(&d, "Gra", b"1", true).unwrap();
        let created = list(&d).unwrap()[0].created;
        std::thread::sleep(std::time::Duration::from_millis(30));
        write(&d, "Gra", b"2", false).unwrap();
        assert_eq!(read(&d, "Gra").unwrap(), b"2");
        let files = list(&d).unwrap();
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].created, created);
        assert!(files[0].modified > created);
        remove(&d, "Gra").unwrap();
        assert!(list(&d).unwrap().is_empty());
    }

    #[test]
    fn a_new_project_never_replaces_a_file() {
        let d = dir("create");
        write(&d, "Gra", b"1", true).unwrap();
        assert!(write(&d, "Gra", b"2", true).is_err());
        assert_eq!(read(&d, "Gra").unwrap(), b"1");
    }

    #[test]
    fn names_cannot_leave_the_folder() {
        let d = dir("names");
        for name in ["../x", "a/b", "a\\b", "", "C:x", ".x", "con", "Lpt1", "a.b", "кіт"] {
            assert!(write(&d, name, b"", true).is_err(), "{name}");
            assert!(read(&d, name).is_err() && remove(&d, name).is_err());
        }
        assert!(export(&d, "../x.aia", b"").is_err() && export(&d, "x.exe", b"").is_err());
        assert!(write_pref(&d, "../settings", "").is_err());
    }

    #[test]
    fn export_keeps_older_copies() {
        let d = dir("export");
        assert_eq!(export(&d, "Gra.aia", b"1").unwrap(), d.join("Gra.aia"));
        assert_eq!(export(&d, "Gra.aia", b"2").unwrap(), d.join("Gra (1).aia"));
        assert_eq!(fs::read(d.join("Gra.aia")).unwrap(), b"1");
    }

    #[test]
    fn preferences_are_empty_until_saved() {
        let d = dir("prefs").join("new");
        assert_eq!(read_pref(&d, "settings").unwrap(), "");
        write_pref(&d, "settings", "{}").unwrap();
        assert_eq!(read_pref(&d, "settings").unwrap(), "{}");
    }
}
