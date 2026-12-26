use serde_json::{json, Value};
use std::{
    collections::HashMap,
    io::{self, Read},
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex,
    },
};
use tauri::{Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

#[derive(Default)]
struct Handoffs(Mutex<HashMap<String, Value>>);

fn read_session(input: impl Read) -> Result<Value, String> {
    let session: Value =
        serde_json::from_reader(input.take(64 * 1024)).map_err(|_| "Malformed desktop session")?;
    if session["token"].as_str().unwrap_or_default().is_empty()
        || !session["user"]["uuid"].is_string()
    {
        return Err("Missing session data".into());
    }
    Ok(json!({"session":session}))
}

#[tauri::command]
fn take_session(window: WebviewWindow, state: State<Handoffs>) -> Result<Option<Value>, String> {
    Ok(state
        .0
        .lock()
        .map_err(|_| "Session unavailable")?
        .remove(window.label()))
}

#[tauri::command]
fn pop_out(
    window: WebviewWindow,
    state: State<Handoffs>,
    session: Value,
    context: Value,
) -> Result<(), String> {
    static NEXT: AtomicU64 = AtomicU64::new(1);
    let label = format!("document-{}", NEXT.fetch_add(1, Ordering::Relaxed));
    state
        .0
        .lock()
        .map_err(|_| "Session unavailable")?
        .insert(label.clone(), json!({"session":session,"context":context}));
    if let Err(err) = WebviewWindowBuilder::new(
        window.app_handle(),
        &label,
        WebviewUrl::App("index.html".into()),
    )
    .title("SSTPA Tools")
    .inner_size(1100., 800.)
    .build()
    {
        state
            .0
            .lock()
            .map_err(|_| "Session unavailable")?
            .remove(&label);
        return Err(err.to_string());
    }
    Ok(())
}

#[tauri::command]
fn shutdown(window: WebviewWindow) {
    if window.label() == "main" {
        window.app_handle().exit(0)
    } else {
        let _ = window.close();
    }
}

pub fn run() {
    let state = Handoffs::default();
    if std::env::args().any(|a| a == "--session-stdin") {
        let Ok(data) = read_session(io::stdin().lock()) else {
            eprintln!("Invalid launcher session");
            return;
        };
        state.0.lock().unwrap().insert("main".into(), data);
    }
    tauri::Builder::default()
        .manage(state)
        .invoke_handler(tauri::generate_handler![take_session, pop_out, shutdown])
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                if let Ok(mut pending) = window.state::<Handoffs>().0.lock() {
                    pending.remove(window.label());
                }
                if window.label() == "main" {
                    window.app_handle().exit(0);
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("Failed to run SSTPA workspace");
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn handoff_requires_token_and_user() {
        assert!(read_session(&b"{}"[..]).is_err());
        assert!(read_session(&br#"{"token":"abc","user":{"uuid":"123"}}"#[..]).is_ok());
    }
}
