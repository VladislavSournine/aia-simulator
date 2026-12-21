#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod projects;
mod watch;

use std::{fs, path::{Path, PathBuf}, sync::Mutex, thread, time::{Duration, SystemTime}};
use tauri::{ipc::{InvokeBody, Request, Response}, http, AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};

const POLL: Duration = Duration::from_secs(1);

/// The export found last. The page can read this file only, never a path of its own choice.
#[derive(Default)]
struct Latest(Mutex<Option<PathBuf>>);

/// The file this program has just saved to Downloads itself: no need to open it as a new one.
#[derive(Default)]
struct Own(Mutex<Option<PathBuf>>);

#[tauri::command]
fn read_latest(latest: State<Latest>) -> Result<Response, String> {
    let path = latest.0.lock().unwrap().clone().ok_or("Немає нового файлу")?;
    fs::read(path).map(Response::new).map_err(|e| e.to_string())
}

fn projects_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().document_dir().map(|d| d.join("AIA Simulator")).map_err(|e| e.to_string())
}

fn header<'a>(request: &'a Request, name: &str) -> Result<&'a str, String> {
    request.headers().get(name).and_then(|v| v.to_str().ok()).ok_or_else(|| format!("Немає {name}"))
}

fn body<'a>(request: &'a Request) -> Result<&'a [u8], String> {
    match request.body() {
        InvokeBody::Raw(bytes) => Ok(bytes),
        InvokeBody::Json(_) => Err("Очікувалися байти".into()),
    }
}

#[tauri::command(async)]
fn list_projects(app: AppHandle) -> Result<Vec<projects::ProjectFile>, String> {
    projects::list(&projects_dir(&app)?)
}

#[tauri::command(async)]
fn read_project(app: AppHandle, name: &str) -> Result<Response, String> {
    projects::read(&projects_dir(&app)?, name).map(Response::new)
}

#[tauri::command(async)]
fn write_project(app: AppHandle, request: Request) -> Result<(), String> {
    projects::write(&projects_dir(&app)?, header(&request, "name")?, body(&request)?, header(&request, "create")? == "true")
}

#[tauri::command(async)]
fn remove_project(app: AppHandle, name: &str) -> Result<(), String> {
    projects::remove(&projects_dir(&app)?, name)
}

#[tauri::command(async)]
fn export_file(app: AppHandle, own: State<Own>, request: Request) -> Result<String, String> {
    let dir = app.path().download_dir().map_err(|e| e.to_string())?;
    let mut own = own.0.lock().unwrap();
    let path = projects::export(&dir, header(&request, "name")?, body(&request)?)?;
    let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
    *own = Some(path);
    Ok(name)
}

#[tauri::command(async)]
fn read_pref(app: AppHandle, key: &str) -> Result<String, String> {
    projects::read_pref(&app.path().app_config_dir().map_err(|e| e.to_string())?, key)
}

#[tauri::command(async)]
fn write_pref(app: AppHandle, key: &str, value: &str) -> Result<(), String> {
    projects::write_pref(&app.path().app_config_dir().map_err(|e| e.to_string())?, key, value)
}

/// alert() and confirm() for the web view on Mac, which has none. The page waits for the answer.
fn ask(app: &AppHandle, request: http::Request<Vec<u8>>, answer: impl FnOnce(bool) + Send + 'static) {
    let text = String::from_utf8_lossy(request.body()).into_owned();
    let buttons = if request.uri().path() == "/confirm" {
        MessageDialogButtons::OkCancelCustom("Так".into(), "Скасувати".into())
    } else {
        MessageDialogButtons::OkCustom("Гаразд".into())
    };
    let mut dialog = app.dialog().message(text).title("AIA Simulator").buttons(buttons);
    if let Some(window) = app.get_webview_window("main") {
        dialog = dialog.parent(&window);
    }
    dialog.show(answer);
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
        if app.state::<Own>().0.lock().unwrap().as_ref() == Some(&path) {
            continue;
        }
        let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
        *app.state::<Latest>().0.lock().unwrap() = Some(path);
        let _ = app.emit("aia-exported", name);
    }
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(Latest::default())
        .manage(Own::default())
        .invoke_handler(tauri::generate_handler![
            read_latest, list_projects, read_project, write_project, remove_project, export_file, read_pref, write_pref
        ])
        .register_asynchronous_uri_scheme_protocol("ask", |ctx, request, responder| {
            ask(ctx.app_handle(), request, move |yes| {
                let reply = http::Response::builder().header("Access-Control-Allow-Origin", "*").body(if yes { "yes" } else { "no" }.as_bytes().to_vec());
                responder.respond(reply.unwrap());
            });
        })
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
