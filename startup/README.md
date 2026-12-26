# SSTPA desktop startup

Build the Go backend as `sstpa-backend`. Build the frontend with `npm run build` in the frontend directory, then run `cargo build --release --features custom-protocol --locked` in both Tauri crate directories. The Tauri v2 CLI can also run the frontend build hook and produce installers. Install the backend, workspace and launcher executables together or set the absolute paths in `SSTPA_BACKEND_BIN` and `SSTPA_WORKSPACE_BIN`. Use the platform executable suffix where applicable. Run `sstpa-startup` to sign in. Standalone launcher bundles require the other executables to be installed separately.

The launcher probes the loopback API on port 8080. If it starts a server, the process inherits the environment, including the backend's store configuration. The launcher authenticates via the documented bootstrap and login endpoints. The backend owns SHA-384 password verification. The launcher sends the token and user record through the workspace's standard input, with no password, command-line token or temporary credential file. The main webview consumes the session once through Tauri IPC. Standalone workspace launches use the frontend login flow.

The workspace shutdown action can call `shutdownWorkspace()` after resolving unsaved edits. Closing the main window also exits the workspace. The launcher revokes the session after workspace exit, signals only its own server and waits up to 30 seconds for graceful shutdown. A slow server is left running. The launcher does not stop Neo4j or an independently running server.

For local development, run the frontend Vite server before opening a workspace compiled without the custom protocol. Run `cargo test --locked` in each Rust crate to check the launcher and handoff logic.
