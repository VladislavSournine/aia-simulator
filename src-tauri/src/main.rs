#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod watch;

use std::{fs, path::{Path, PathBuf}, sync::Mutex, thread, time::{Duration, SystemTime}};
use tauri::{ipc::Response, AppHandle, Emitter, Manager, State};

const POLL: Duration = Duration::from_secs(1);

/// The export found last. The page can read this file only, never a path of its own choice.
#[derive(Default)]
struct Latest(Mutex<Option<PathBuf>>);

#[tauri::command]
fn read_latest(latest: State<Latest>) -> Result<Response, String> {
    let path = latest.0.lock().unwrap().clone().ok_or("Немає нового файлу")?;
    fs::read(path).map(Response::new).map_err(|e| e.to_string())
}

fn watch_folder(app: AppHandle, dir: &Path) {
    let mut since = SystemTime::now();
    let mut previous = None;
    loop {
        thread::sleep(POLL);
        let Some((path, modified)) = watch::newest_aia(dir, since) else { continue };
        let size = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
        let current = Some((path.clone(), modified, size));
        // Wait until the browser has finished writing: nothing changed for one poll.
        if size == 0 || current != previous {
            previous = current;
            continue;
        }
        since = modified;
        let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
        *app.state::<Latest>().0.lock().unwrap() = Some(path);
        let _ = app.emit("aia-exported", name);
    }
}

fn main() {
    tauri::Builder::default()
        .manage(Latest::default())
        .invoke_handler(tauri::generate_handler![read_latest])
        .setup(|app| {
            if let Ok(dir) = app.path().download_dir() {
                let handle = app.handle().clone();
                thread::spawn(move || watch_folder(handle, &dir));
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("не вдалося запустити вікно");
}
