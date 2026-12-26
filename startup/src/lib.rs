use serde_json::{json, Value};
use std::{
    env,
    io::Write,
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};
use tauri::{Manager, State, WebviewWindow};

const API: &str = "http://127.0.0.1:8080/api";
#[derive(Default)]
struct Backend(Mutex<Option<Child>>);
fn agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .proxy(None)
        .max_redirects(0)
        .timeout_global(Some(Duration::from_secs(5)))
        .build()
        .into()
}
fn binary(env_name: &str, name: &str) -> Result<Command, String> {
    let path = match env::var_os(env_name) {
        Some(p) => PathBuf::from(p),
        None => env::current_exe()
            .map_err(|e| e.to_string())?
            .with_file_name(format!("{name}{}", env::consts::EXE_SUFFIX)),
    };
    if !path.is_absolute() || !path.is_file() {
        return Err(format!(
            "Cannot find {name}. Set {env_name} to its absolute executable path."
        ));
    }
    Ok(Command::new(path))
}
fn status(client: &ureq::Agent) -> Option<bool> {
    let mut response = client
        .get(format!("{API}/auth/bootstrap-status"))
        .call()
        .ok()?;
    let value: Value = response.body_mut().read_json().ok()?;
    value["needsRootAdmin"].as_bool()
}

#[tauri::command]
async fn connect(state: State<'_, Backend>) -> Result<bool, String> {
    let client = agent();
    if let Some(bootstrap) = status(&client) {
        return Ok(bootstrap);
    }
    let mut owned = state.0.lock().map_err(|_| "Launcher unavailable")?;
    if let Some(child) = owned.as_mut() {
        if child.try_wait().map_err(|e| e.to_string())?.is_some() {
            *owned = None;
        }
    }
    if owned.is_none() {
        let mut command = binary("SSTPA_BACKEND_BIN", "sstpa-backend")?;
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(windows_sys::Win32::System::Threading::CREATE_NEW_PROCESS_GROUP);
        }
        *owned = Some(
            command
                .stdin(Stdio::null())
                .spawn()
                .map_err(|e| e.to_string())?,
        );
    }
    let deadline = Instant::now() + Duration::from_secs(45);
    while Instant::now() < deadline {
        if let Some(exit) = owned
            .as_mut()
            .unwrap()
            .try_wait()
            .map_err(|e| e.to_string())?
        {
            *owned = None;
            return Err(format!("Local backend exited ({exit})."));
        }
        if let Some(bootstrap) = status(&client) {
            return Ok(bootstrap);
        }
        thread::sleep(Duration::from_millis(250));
    }
    Err("Backend did not become ready. Check its configuration and retry.".into())
}

fn authenticate(
    api: &str,
    client: &ureq::Agent,
    credentials: Value,
    bootstrap: bool,
) -> Result<Value, String> {
    // The contract accepts password, not a reusable password digest. Only the backend
    // compares the SHA-384 verifier. Never store credentials or log response bodies.
    if bootstrap {
        client
            .post(format!("{api}/auth/bootstrap"))
            .send_json(&credentials)
            .map_err(|_| "Root account creation failed. Check account details and reconnect.")?;
    }
    let mut reply = client
        .post(format!("{api}/auth/login"))
        .send_json(json!({"userName":credentials["userName"],"password":credentials["password"]}))
        .map_err(|_| "Sign in failed. Check credentials and backend availability.")?;
    let session: Value = reply
        .body_mut()
        .read_json()
        .map_err(|_| "Invalid login response")?;
    if session["token"].as_str().unwrap_or_default().is_empty()
        || !session["user"]["uuid"].is_string()
    {
        return Err("Missing authenticated session".into());
    }
    let mut user = json!({});
    for key in [
        "uuid",
        "userName",
        "displayName",
        "email",
        "role",
        "isAdmin",
    ] {
        user[key] = session["user"][key].clone();
    }
    Ok(json!({"token":session["token"],"user":user}))
}

fn logout(client: &ureq::Agent, session: &Value) {
    let _ = client
        .post(format!("{API}/auth/logout"))
        .header(
            "Authorization",
            format!("Bearer {}", session["token"].as_str().unwrap()),
        )
        .send_empty();
}

#[tauri::command]
async fn launch(window: WebviewWindow, credentials: Value, bootstrap: bool) -> Result<(), String> {
    let mut command = binary("SSTPA_WORKSPACE_BIN", "sstpa-workspace")?;
    let client = agent();
    let session = authenticate(API, &client, credentials, bootstrap)?;
    let mut workspace = command
        .arg("--session-stdin")
        .stdin(Stdio::piped())
        .spawn()
        .map_err(|e| {
            logout(&client, &session);
            e.to_string()
        })?;
    let mut pipe = workspace.stdin.take().ok_or("Missing session pipe")?;
    let result = pipe.write_all(session.to_string().as_bytes());
    drop(pipe);
    if result.is_err() {
        logout(&client, &session);
        let _ = workspace.wait();
        return Err("Workspace did not accept the session".into());
    }
    let _ = window.hide();
    let app = window.app_handle().clone();
    thread::spawn(move || {
        let status = workspace.wait();
        logout(&client, &session);
        app.exit(if status.is_ok_and(|s| s.success()) {
            0
        } else {
            1
        });
    });
    Ok(())
}

// Signal the Go server's graceful shutdown handler. Never terminate the datastore,
// force-kill a slow transaction, or signal a server we did not spawn.
fn stop(child: &mut Child) {
    if !matches!(child.try_wait(), Ok(None)) {
        return;
    }
    #[cfg(unix)]
    unsafe {
        libc::kill(child.id() as libc::pid_t, libc::SIGINT);
    }
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::System::Console::*;
        AttachConsole(child.id());
        GenerateConsoleCtrlEvent(CTRL_BREAK_EVENT, child.id());
        FreeConsole();
    }
    let deadline = Instant::now() + Duration::from_secs(30);
    while Instant::now() < deadline {
        if !matches!(child.try_wait(), Ok(None)) {
            return;
        }
        thread::sleep(Duration::from_millis(100));
    }
    eprintln!("Backend still draining after 30 seconds. Leaving it running.");
}
pub fn run() {
    tauri::Builder::default()
        .manage(Backend::default())
        .invoke_handler(tauri::generate_handler![connect, launch])
        .build(tauri::generate_context!())
        .expect("Failed to start SSTPA launcher")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                if let Ok(mut owned) = app.state::<Backend>().0.lock() {
                    if let Some(mut child) = owned.take() {
                        stop(&mut child)
                    }
                }
            }
        });
}
#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{BufRead, BufReader, Read},
        net::TcpListener,
    };

    #[test]
    fn bootstrap_then_login_returns_only_session_fields() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let api = format!("http://{}/api", listener.local_addr().unwrap());
        let handle = thread::spawn(move || {
            for endpoint in ["bootstrap", "login"] {
                let (mut socket, _) = listener.accept().unwrap();
                let mut reader = BufReader::new(&socket);
                let mut first = String::new();
                reader.read_line(&mut first).unwrap();
                assert!(first.starts_with(&format!("POST /api/auth/{endpoint} ")));
                let mut length = 0;
                for header in reader.by_ref().lines() {
                    let line = header.unwrap().to_lowercase();
                    if line.is_empty() {
                        break;
                    }
                    if let Some(n) = line.strip_prefix("content-length:") {
                        length = n.trim().parse().unwrap()
                    }
                }
                let mut body = vec![0; length];
                reader.read_exact(&mut body).unwrap();
                let sent: Value = serde_json::from_slice(&body).unwrap();
                assert_eq!(sent["userName"], "operator");
                assert_eq!(sent["password"], "test-only");
                let response = if endpoint == "bootstrap" {
                    "{}"
                } else {
                    r#"{"token":"test-token","user":{"uuid":"u","userName":"operator","unrelated":"omit"}}"#
                };
                write!(
                    socket,
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{response}",
                    response.len()
                )
                .unwrap();
            }
        });
        let data = authenticate(
            &api,
            &agent(),
            json!({"userName":"operator","password":"test-only"}),
            true,
        )
        .unwrap();
        assert_eq!(data["token"], "test-token");
        assert!(data["user"].get("unrelated").is_none());
        assert!(!data.to_string().contains("test-only"));
        handle.join().unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn graceful_stop_reaps_owned_process() {
        let mut child = Command::new("sh")
            .args([
                "-c",
                "trap 'exit 0' INT; echo ready; while :; do sleep 0.1; done",
            ])
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let mut ready = String::new();
        BufReader::new(child.stdout.take().unwrap())
            .read_line(&mut ready)
            .unwrap();
        assert_eq!(ready.trim(), "ready");
        stop(&mut child);
        assert!(child.try_wait().unwrap().unwrap().success());
    }
}
