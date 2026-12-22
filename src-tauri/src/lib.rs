use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::fs;
use std::fs::OpenOptions;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_updater::UpdaterExt;

/* ------------------------------------------------------------------ */
/* persistent logs                                                     */
/* ------------------------------------------------------------------ */

const MAX_LOG_BYTES: u64 = 2 * 1024 * 1024;
const LOG_FILE_NAME: &str = "terai.log";
static LOG_LOCK: Mutex<()> = Mutex::new(());

fn logs_dir(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_data_dir().ok().map(|d| d.join("logs"))
}

fn log_file_path(app: &AppHandle) -> Option<PathBuf> {
    logs_dir(app).map(|d| d.join(LOG_FILE_NAME))
}

fn utc_timestamp() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    let (h, mi, s) = (rem / 3600, (rem % 3600) / 60, rem % 60);
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = y + if m <= 2 { 1 } else { 0 };
    format!("{:04}-{:02}-{:02} {:02}:{:02}:{:02}Z", y, m, d, h, mi, s)
}

fn scrub_secrets(input: &str) -> String {
    let mut out: Vec<String> = Vec::new();
    let mut redact_next = false;
    for raw in input.split_whitespace() {
        if redact_next {
            out.push("[redacted]".to_string());
            redact_next = false;
            continue;
        }
        let token = raw.trim_matches(|c: char| matches!(c, '"' | '\'' | ',' | ';' | '(' | ')' | '[' | ']'));
        let lower = token.to_ascii_lowercase();
        if lower == "bearer" || lower.ends_with("bearer") {
            out.push(raw.to_string());
            redact_next = true;
            continue;
        }
        if lower.starts_with("sk-")
            || lower.starts_with("sk_")
            || lower.starts_with("xai-")
            || lower.starts_with("aiza")
            || lower.starts_with("gsk_")
            || lower.starts_with("ghp_")
            || lower.starts_with("gho_")
            || lower.starts_with("github_pat_")
        {
            out.push("[redacted]".to_string());
            continue;
        }
        out.push(raw.to_string());
    }
    out.join(" ")
}

fn sanitize_log_message(message: &str) -> String {
    let mut clean = scrub_secrets(message).replace(['\r', '\n'], " ");
    if clean.chars().count() > 4000 {
        clean = clean.chars().take(4000).collect::<String>() + "...";
    }
    clean
}

fn append_log(app: &AppHandle, level: &str, category: &str, message: &str) {
    let Some(dir) = logs_dir(app) else { return };
    let _ = fs::create_dir_all(&dir);
    let path = dir.join(LOG_FILE_NAME);
    let _guard = match LOG_LOCK.lock() {
        Ok(g) => g,
        Err(_) => return,
    };
    if let Ok(meta) = fs::metadata(&path) {
        if meta.len() > MAX_LOG_BYTES {
            let prev = dir.join("terai.prev.log");
            let _ = fs::remove_file(&prev);
            let _ = fs::rename(&path, &prev);
        }
    }
    let line = format!(
        "{} [{}] [{}] {}\n",
        utc_timestamp(),
        level.to_ascii_uppercase(),
        category,
        sanitize_log_message(message)
    );
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(&path) {
        let _ = file.write_all(line.as_bytes());
    }
}

fn log_info(app: &AppHandle, category: &str, message: &str) {
    append_log(app, "INFO", category, message);
}

fn log_warn(app: &AppHandle, category: &str, message: &str) {
    append_log(app, "WARN", category, message);
}

fn log_error(app: &AppHandle, category: &str, message: &str) {
    append_log(app, "ERROR", category, message);
}

fn init_file_logging(app: &AppHandle) {
    if let Some(dir) = logs_dir(app) {
        let _ = fs::create_dir_all(&dir);
    }
    log_info(
        app,
        "app",
        &format!(
            "TerAI {} starting ({} {})",
            app.package_info().version,
            std::env::consts::OS,
            std::env::consts::ARCH
        ),
    );
}

#[derive(Serialize)]
struct LogInfo {
    path: String,
    dir: String,
    size: u64,
}

#[tauri::command]
fn get_log_info(app: AppHandle) -> LogInfo {
    let path = log_file_path(&app).unwrap_or_default();
    let dir = logs_dir(&app).unwrap_or_default();
    let size = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
    LogInfo {
        path: path.to_string_lossy().to_string(),
        dir: dir.to_string_lossy().to_string(),
        size,
    }
}

#[derive(Deserialize)]
struct FrontendLogEntry {
    level: String,
    message: String,
}

#[tauri::command]
fn log_frontend(app: AppHandle, entries: Vec<FrontendLogEntry>) {
    for entry in entries {
        let level = match entry.level.to_ascii_uppercase().as_str() {
            "ERROR" => "ERROR",
            "WARN" | "WARNING" => "WARN",
            "DEBUG" => "DEBUG",
            _ => "INFO",
        };
        append_log(&app, level, "frontend", &entry.message);
    }
}

#[tauri::command]
fn read_recent_logs(app: AppHandle, max_bytes: Option<usize>) -> Result<String, String> {
    let Some(path) = log_file_path(&app) else {
        return Ok(String::new());
    };
    let limit = max_bytes.unwrap_or(48 * 1024).clamp(1024, 512 * 1024);
    let bytes = match fs::read(&path) {
        Ok(b) => b,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(String::new()),
        Err(e) => return Err(format!("Could not read log file: {e}")),
    };
    let start = bytes.len().saturating_sub(limit);
    let mut text = String::from_utf8_lossy(&bytes[start..]).to_string();
    if start > 0 {
        text = format!("... (showing last {} KB)\n{}", limit / 1024, text);
    }
    Ok(text)
}

#[tauri::command]
fn open_logs_folder(app: AppHandle) -> Result<(), String> {
    let Some(dir) = logs_dir(&app) else {
        return Err("Log folder is unavailable.".to_string());
    };
    if let Err(e) = fs::create_dir_all(&dir) {
        log_error(&app, "logs", &format!("create log dir failed: {e}"));
        return Err(format!("Could not create log folder: {e}"));
    }
    #[cfg(windows)]
    {
        Command::new("explorer.exe")
            .arg(&dir)
            .spawn()
            .map_err(|e| {
                log_error(&app, "logs", &format!("open log folder failed: {e}"));
                format!("Could not open log folder: {e}")
            })?;
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = dir;
        Err("Opening the log folder is only supported on Windows.".to_string())
    }
}

#[cfg(windows)]
struct JobHandle(windows_sys::Win32::Foundation::HANDLE);

#[cfg(windows)]
unsafe impl Send for JobHandle {}

#[cfg(windows)]
impl Drop for JobHandle {
    fn drop(&mut self) {
        unsafe {
            windows_sys::Win32::Foundation::CloseHandle(self.0);
        }
    }
}

/// Kill-on-close Job Object: if TerAI exits or crashes, every process in the
/// tree (pi's node process and any bash/PowerShell tool grandchildren) dies too.
#[cfg(windows)]
fn make_kill_job(child: &Child) -> Option<JobHandle> {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
        SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };
    unsafe {
        let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if job.is_null() {
            return None;
        }
        let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        let set_ok = SetInformationJobObject(
            job,
            JobObjectExtendedLimitInformation,
            &info as *const _ as *const _,
            std::mem::size_of_val(&info) as u32,
        );
        if set_ok == 0 {
            CloseHandle(job);
            return None;
        }
        let process_handle = child.as_raw_handle() as windows_sys::Win32::Foundation::HANDLE;
        if AssignProcessToJobObject(job, process_handle) == 0 {
            CloseHandle(job);
            return None;
        }
        Some(JobHandle(job))
    }
}

struct PiProc {
    child: Child,
    stdin: Arc<Mutex<std::process::ChildStdin>>,
    #[cfg(windows)]
    job: Option<JobHandle>,
}

#[derive(Default)]
struct PiState {
    /// One pi process per open tab, keyed by the frontend tab id.
    procs: Mutex<HashMap<String, PiProc>>,
}

/// Per-tab generation tokens. The stdout reader thread only emits `pi://exit`
/// when its generation is still the active one for that tab, so killing a
/// previous process during a restart cannot produce a bogus "pi stopped
/// unexpectedly" event in the frontend.
static NEXT_GENERATION: AtomicU64 = AtomicU64::new(0);
static ACTIVE_GENS: LazyLock<Mutex<HashMap<String, u64>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

fn bump_generation(tab: &str) -> u64 {
    let generation = NEXT_GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    if let Ok(mut gens) = ACTIVE_GENS.lock() {
        gens.insert(tab.to_string(), generation);
    }
    generation
}

fn clear_generation(tab: &str) {
    if let Ok(mut gens) = ACTIVE_GENS.lock() {
        gens.remove(tab);
    }
}

fn is_active_generation(tab: &str, generation: u64) -> bool {
    ACTIVE_GENS
        .lock()
        .map(|gens| gens.get(tab) == Some(&generation))
        .unwrap_or(false)
}

fn home_dir() -> PathBuf {
    std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."))
}

fn agent_dir() -> PathBuf {
    if let Some(d) = std::env::var_os("PI_CODING_AGENT_DIR") {
        return PathBuf::from(d);
    }
    home_dir().join(".pi").join("agent")
}

fn install_root() -> PathBuf {
    agent_dir().join("install")
}

fn cli_path() -> Option<PathBuf> {
    let install = install_root();
    let version = fs::read_to_string(install.join("current-version"))
        .map(|s| s.trim().to_string())
        .unwrap_or_default();
    if version.is_empty() {
        return None;
    }
    let cli = install
        .join("releases")
        .join(&version)
        .join("node_modules")
        .join("@earendil-works")
        .join("pi-coding-agent")
        .join("dist")
        .join("bundle")
        .join("cli.js");
    if cli.is_file() {
        Some(cli)
    } else {
        None
    }
}

fn node_path() -> PathBuf {
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        let p = PathBuf::from(local)
            .join("pi-node")
            .join("current")
            .join("node.exe");
        if p.is_file() {
            return p;
        }
    }
    PathBuf::from("node")
}

fn pi_on_path() -> bool {
    if let Some(paths) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&paths) {
            for name in ["pi.cmd", "pi.exe", "pi.bat", "pi"] {
                if dir.join(name).is_file() {
                    return true;
                }
            }
        }
    }
    false
}

/// Environment variables from a parent pi/agent session that must not leak
/// into the pi process TerAI spawns.
const STRIPPED_ENV: [&str; 12] = [
    "PI_SESSION_FILE",
    "PI_SESSION_ID",
    "PI_PROVIDER",
    "PI_MODEL",
    "PI_REASONING_LEVEL",
    "PI_CODING_AGENT",
    "PI_PACKAGE_DIR",
    "PI_CODING_AGENT_SESSION_DIR",
    "PI_MANAGED_BIN_DIR",
    "PI_NPM_INSTALL_PREFIX",
    "PI_OFFLINE",
    "AI_AGENT",
];

fn finalize_pi_command(
    mut cmd: Command,
    install: Option<&PathBuf>,
    cwd: &str,
    session_path: Option<&str>,
    extension: Option<&Path>,
) -> Command {
    cmd.arg("--mode").arg("rpc");
    if let Some(ext) = extension {
        cmd.arg("-e").arg(ext);
    }
    if let Some(sp) = session_path {
        if !sp.trim().is_empty() {
            cmd.arg("--session").arg(sp);
        }
    }
    if let Some(root) = install {
        cmd.env("PI_MANAGED_INSTALL_ROOT", root);
    }
    for key in STRIPPED_ENV {
        cmd.env_remove(key);
    }
    if !cwd.trim().is_empty() {
        cmd.current_dir(cwd);
    }
    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }

    cmd
}

/// Primary invocation (managed install + bundled node) plus a `pi` on PATH
/// fallback command in case the primary cannot be spawned on the target PC.
const BUNDLED_EXTENSION_FILES: [(&str, &str); 3] = [
    (
        "index.ts",
        include_str!("../bundled-extensions/claude-rewind/index.ts"),
    ),
    (
        "upstream.ts",
        include_str!("../bundled-extensions/claude-rewind/upstream.ts"),
    ),
    (
        "LICENSE",
        include_str!("../bundled-extensions/claude-rewind/LICENSE"),
    ),
];

/// Materialize the bundled pi extension(s) into the app data folder and return
/// the entry point to pass to pi via `-e`.
fn ensure_bundled_extension(app: &AppHandle) -> Option<PathBuf> {
    let base = app
        .path()
        .app_data_dir()
        .ok()?
        .join("extensions")
        .join("claude-rewind");
    if let Ok(meta) = fs::symlink_metadata(&base) {
        if meta.file_type().is_symlink() || !meta.is_dir() {
            return None;
        }
    }
    if fs::create_dir_all(&base).is_err() {
        return None;
    }
    if fs::symlink_metadata(&base)
        .map(|m| m.file_type().is_symlink() || !m.is_dir())
        .unwrap_or(true)
    {
        return None;
    }
    for (name, content) in BUNDLED_EXTENSION_FILES {
        let dest = base.join(name);
        if let Ok(meta) = fs::symlink_metadata(&dest) {
            if meta.file_type().is_symlink() || meta.is_dir() {
                return None;
            }
        }
        let current = fs::read_to_string(&dest).ok();
        if current.as_deref() != Some(content) {
            let tmp = base.join(format!(".{name}.tmp-{}", std::process::id()));
            if fs::write(&tmp, content).is_err() {
                let _ = fs::remove_file(&tmp);
                return None;
            }
            if fs::rename(&tmp, &dest).is_err() {
                let _ = fs::remove_file(&dest);
                if fs::rename(&tmp, &dest).is_err() {
                    let _ = fs::remove_file(&tmp);
                    return None;
                }
            }
        }
    }
    let entry = base.join("index.ts");
    entry.is_file().then_some(entry)
}

/// Reject characters cmd.exe would interpret when the fallback `cmd /C pi` path
/// is used; the managed direct-spawn path does not need this restriction.
fn cmd_fallback_arg_safe(arg: &str) -> bool {
    !arg
        .chars()
        .any(|c| matches!(c, '"' | '&' | '|' | '<' | '>' | '^' | '(' | ')' | '%' | '!' | '\r' | '\n' | '\0'))
}

fn build_pi_commands(
    cwd: &str,
    session_path: Option<&str>,
    extension: Option<&Path>,
) -> Result<(Command, Option<Command>), String> {
    let install = install_root();
    let fallback_safe = extension
        .and_then(|p| p.to_str())
        .map(cmd_fallback_arg_safe)
        .unwrap_or_else(|| extension.is_none())
        && session_path.map(cmd_fallback_arg_safe).unwrap_or(true);
    let make_path_fallback = || {
        let mut c = Command::new("cmd");
        c.args(["/C", "pi"]);
        finalize_pi_command(c, None, cwd, session_path, extension)
    };
    match cli_path() {
        Some(cli) => {
            let mut c = Command::new(node_path());
            c.arg(cli);
            Ok((
                finalize_pi_command(c, Some(&install), cwd, session_path, extension),
                fallback_safe.then(make_path_fallback),
            ))
        }
        None => {
            if !fallback_safe {
                return Err(
                    "Cannot safely launch pi through cmd.exe because a path contains shell metacharacters. \
                     Install pi with the managed installer or use a simpler path."
                        .to_string(),
                );
            }
            Ok((make_path_fallback(), None))
        }
    }
}

fn take_and_kill(mut proc: PiProc) {
    drop(proc.stdin);
    // Give pi a brief moment to notice the closed stdin before force-killing.
    thread::sleep(std::time::Duration::from_millis(30));
    #[cfg(windows)]
    {
        // Closing the job object kills the whole process tree.
        let _ = proc.job.take();
    }
    let _ = proc.child.kill();
    let _ = proc.child.wait();
}

fn kill_tab(state: &PiState, tab: &str) {
    if let Ok(mut guard) = state.procs.lock() {
        if let Some(p) = guard.remove(tab) {
            take_and_kill(p);
        }
    }
}

fn kill_all(state: &PiState) {
    if let Ok(mut gens) = ACTIVE_GENS.lock() {
        gens.clear();
    }
    if let Ok(mut guard) = state.procs.lock() {
        for (_, p) in guard.drain() {
            take_and_kill(p);
        }
    }
}

#[derive(Serialize, serde::Deserialize)]
struct WindowState {
    x: i32,
    y: i32,
    w: u32,
    h: u32,
}

fn window_state_file(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|d| d.join("window-state.json"))
}

fn restore_window_state(app: &AppHandle) {
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    let Some(path) = window_state_file(app) else {
        return;
    };
    let Ok(raw) = fs::read_to_string(path) else {
        return;
    };
    let Ok(s) = serde_json::from_str::<WindowState>(&raw) else {
        return;
    };
    // Respect the configured minimum window size.
    if s.w < 760 || s.h < 560 {
        return;
    }
    // Refuse positions that would leave the window mostly off-screen (e.g.
    // after unplugging a monitor): require a reasonable overlap with a monitor.
    if let Ok(monitors) = win.available_monitors() {
        if !monitors.is_empty() {
            let visible = monitors.iter().any(|m| {
                let mp = m.position();
                let ms = m.size();
                let ix = (s.x + s.w as i32).min(mp.x + ms.width as i32) - s.x.max(mp.x);
                let iy = (s.y + s.h as i32).min(mp.y + ms.height as i32) - s.y.max(mp.y);
                ix >= 120 && iy >= 80
            });
            if !visible {
                return;
            }
        }
    }
    let _ = win.set_size(tauri::PhysicalSize::new(s.w, s.h));
    let _ = win.set_position(tauri::PhysicalPosition::new(s.x, s.y));
}

fn save_window_state(win: &tauri::Window) {
    if win.is_minimized().unwrap_or(false) {
        return;
    }
    let Ok(pos) = win.outer_position() else {
        return;
    };
    let Ok(size) = win.inner_size() else {
        return;
    };
    let app = win.app_handle();
    let Some(path) = window_state_file(app) else {
        return;
    };
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let s = WindowState {
        x: pos.x,
        y: pos.y,
        w: size.width,
        h: size.height,
    };
    if let Ok(json) = serde_json::to_string(&s) {
        let _ = fs::write(path, json);
    }
}

#[tauri::command]
fn start_pi(
    app: AppHandle,
    state: State<'_, PiState>,
    tab: String,
    cwd: String,
    session_path: Option<String>,
) -> Result<(), String> {
    if !cwd.trim().is_empty() && !Path::new(&cwd).is_dir() {
        let msg = format!("Workspace folder does not exist: {cwd}");
        log_warn(&app, "pi", &msg);
        return Err(msg);
    }

    // Invalidate this tab's old process before stopping it so its exit event is ignored.
    let generation = bump_generation(&tab);

    let mut guard = state.procs.lock().map_err(|_| "state lock poisoned")?;
    if let Some(old) = guard.remove(&tab) {
        take_and_kill(old);
    }

    let extension = ensure_bundled_extension(&app);
    if extension.is_none() {
        log_warn(&app, "pi", "bundled rewind extension is unavailable");
    }
    let (mut cmd, fallback) = match build_pi_commands(&cwd, session_path.as_deref(), extension.as_deref()) {
        Ok(v) => v,
        Err(e) => {
            log_error(&app, "pi", &format!("build pi command failed: {e}"));
            return Err(e);
        }
    };
    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(primary_err) => match fallback {
            Some(mut fb) => fb.spawn().map_err(|e| {
                let msg = format!("Failed to start pi: {primary_err} (fallback `pi` also failed: {e})");
                log_error(&app, "pi", &format!("tab={tab} {msg}"));
                msg
            })?,
            None => {
                let msg = format!("Failed to start pi: {primary_err}");
                log_error(&app, "pi", &format!("tab={tab} {msg}"));
                return Err(msg);
            }
        },
    };
    log_info(
        &app,
        "pi",
        &format!(
            "started tab={} pid={} cwd={} session={}",
            tab,
            child.id(),
            cwd,
            session_path.as_deref().unwrap_or("(new)")
        ),
    );

    let stdin = match child.stdin.take() {
        Some(s) => s,
        None => {
            let _ = child.kill();
            return Err("pi stdin unavailable".to_string());
        }
    };
    let stdout = match child.stdout.take() {
        Some(s) => s,
        None => {
            let _ = child.kill();
            return Err("pi stdout unavailable".to_string());
        }
    };
    let stderr = match child.stderr.take() {
        Some(s) => s,
        None => {
            let _ = child.kill();
            return Err("pi stderr unavailable".to_string());
        }
    };
    let stdin = Arc::new(Mutex::new(stdin));

    // Attach the child to a kill-on-close job object (Windows) before any
    // grandchildren can be spawned by tools.
    #[cfg(windows)]
    let job = make_kill_job(&child);

    // stdout: strict LF-delimited JSONL protocol records, tagged with the tab id
    let app_out = app.clone();
    let tab_out = tab.clone();
    thread::spawn(move || {
        let mut reader = BufReader::new(stdout);
        let mut buf: Vec<u8> = Vec::new();
        loop {
            buf.clear();
            match reader.read_until(b'\n', &mut buf) {
                Ok(0) => break,
                Ok(_) => {
                    let text = String::from_utf8_lossy(&buf);
                    let line = text.trim_end_matches(['\r', '\n']);
                    if line.trim().is_empty() {
                        continue;
                    }
                    match serde_json::from_str::<Value>(line) {
                        Ok(v) => {
                            let _ = app_out.emit(
                                "pi://event",
                                serde_json::json!({ "tab": tab_out, "event": v }),
                            );
                        }
                        Err(e) => {
                            log_error(
                                &app_out,
                                "pi",
                                &format!("tab={} protocol parse error: {e}: {}", tab_out, truncate(line, 200)),
                            );
                            let _ = app_out.emit(
                                "pi://stderr",
                                serde_json::json!({
                                    "tab": tab_out,
                                    "line": format!("protocol parse error: {e}: {}", truncate(line, 200))
                                }),
                            );
                        }
                    }
                }
                Err(_) => break,
            }
        }
        if is_active_generation(&tab_out, generation) {
            log_warn(&app_out, "pi", &format!("tab={tab_out} process exited unexpectedly"));
            let _ = app_out.emit("pi://exit", serde_json::json!({ "tab": tab_out }));
        }
    });

    // stderr: diagnostics forwarded to the frontend log buffer
    let app_err = app.clone();
    let tab_err = tab.clone();
    thread::spawn(move || {
        let reader = BufReader::new(stderr);
        for line in reader.lines().map_while(Result::ok) {
            if line.trim().is_empty() {
                continue;
            }
            append_log(&app_err, "STDERR", &format!("pi:stderr:{tab_err}"), &line);
            let _ = app_err.emit(
                "pi://stderr",
                serde_json::json!({ "tab": tab_err, "line": truncate(&line, 1000) }),
            );
        }
    });

    guard.insert(
        tab,
        PiProc {
            child,
            stdin,
            #[cfg(windows)]
            job,
        },
    );
    Ok(())
}

#[tauri::command]
fn send_pi(app: AppHandle, state: State<'_, PiState>, tab: String, command: Value) -> Result<(), String> {
    let mut line = serde_json::to_string(&command).map_err(|e| e.to_string())?;
    line.push('\n');
    // Clone the stdin handle and release the process-state lock before writing,
    // so a full pipe can never block stop_pi/start_pi.
    let stdin = {
        let guard = state.procs.lock().map_err(|_| "state lock poisoned")?;
        guard
            .get(&tab)
            .ok_or_else(|| {
                let msg = "pi is not running";
                log_error(&app, "pi", &format!("send tab={tab}: {msg}"));
                msg
            })?
            .stdin
            .clone()
    };
    let mut s = stdin.lock().map_err(|_| "stdin lock poisoned")?;
    if let Err(e) = s.write_all(line.as_bytes()) {
        log_error(&app, "pi", &format!("send tab={tab} write failed: {e}"));
        return Err(format!("write failed: {e}"));
    }
    if let Err(e) = s.flush() {
        log_error(&app, "pi", &format!("send tab={tab} flush failed: {e}"));
        return Err(format!("flush failed: {e}"));
    }
    Ok(())
}

#[tauri::command]
fn stop_pi(app: AppHandle, state: State<'_, PiState>, tab: String) -> Result<(), String> {
    log_info(&app, "pi", &format!("stop requested tab={tab}"));
    clear_generation(&tab);
    kill_tab(&state, &tab);
    Ok(())
}

#[derive(Serialize)]
struct PiInfo {
    home: String,
    agent_dir: String,
    sessions_dir: String,
    node: String,
    cli: String,
    pi_found: bool,
}

#[tauri::command]
fn get_pi_info() -> PiInfo {
    let cli = cli_path();
    PiInfo {
        home: home_dir().to_string_lossy().to_string(),
        agent_dir: agent_dir().to_string_lossy().to_string(),
        sessions_dir: agent_dir().join("sessions").to_string_lossy().to_string(),
        node: node_path().to_string_lossy().to_string(),
        cli: cli
            .as_ref()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default(),
        pi_found: cli.is_some() || pi_on_path(),
    }
}

/// Locate the sign-in helper script: bundled next to the installed app
/// (`pi-payload/scripts/pi-login.ps1`) or in the source tree for dev runs.
fn login_script_path() -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("pi-payload").join("scripts").join("pi-login.ps1"));
            candidates.push(dir.join("pi-scripts").join("pi-login.ps1"));
            if let Some(parent) = dir.parent() {
                candidates.push(parent.join("pi-payload").join("scripts").join("pi-login.ps1"));
            }
        }
    }
    candidates.push(
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("pi-payload")
            .join("scripts")
            .join("pi-login.ps1"),
    );
    candidates.into_iter().find(|p| p.is_file())
}

/// Open a visible PowerShell console window that walks the user through
/// `pi auth login <provider>` (browser sign-in or API key).
#[tauri::command]
fn open_pi_login() -> Result<(), String> {
    #[cfg(windows)]
    {
        let script = login_script_path()
            .ok_or("The sign-in helper script is missing. Reinstall TerAI to repair it.")?;
        Command::new("powershell.exe")
            .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"])
            .arg(&script)
            .spawn()
            .map_err(|e| format!("Could not open the sign-in window: {e}"))?;
        Ok(())
    }
    #[cfg(not(windows))]
    {
        Err("The sign-in helper is only available on Windows".to_string())
    }
}

#[derive(Serialize)]
struct SessionInfo {
    path: String,
    id: String,
    name: Option<String>,
    first_user: String,
    cwd: String,
    updated_ms: u64,
    preview: String,
    messages: u32,
}

fn truncate(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        s.to_string()
    } else {
        let mut out: String = s.chars().take(max).collect();
        out.push('…');
        out
    }
}

fn collapse(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn extract_text(content: &Value) -> String {
    match content {
        Value::String(s) => s.clone(),
        Value::Array(items) => items
            .iter()
            .filter_map(|it| match it {
                Value::Object(o) => match o.get("type").and_then(|t| t.as_str()) {
                    Some("text") => o
                        .get("text")
                        .and_then(|t| t.as_str())
                        .map(|s| s.to_string()),
                    Some("image") => Some("[image]".to_string()),
                    _ => None,
                },
                _ => None,
            })
            .collect::<Vec<_>>()
            .join(" "),
        _ => String::new(),
    }
}

fn parse_session_file(path: &PathBuf, updated_ms: u64) -> Option<SessionInfo> {
    let content = fs::read_to_string(path).ok()?;
    let mut id = String::new();
    let mut cwd = String::new();
    let mut name: Option<String> = None;
    let mut first_user = String::new();
    let mut preview = String::new();
    let mut messages: u32 = 0;

    for line in content.lines() {
        if line.trim().is_empty() {
            continue;
        }
        let Ok(v) = serde_json::from_str::<Value>(line) else {
            continue;
        };
        match v.get("type").and_then(|t| t.as_str()) {
            Some("session") => {
                id = v
                    .get("id")
                    .and_then(|x| x.as_str())
                    .unwrap_or("")
                    .to_string();
                cwd = v
                    .get("cwd")
                    .and_then(|x| x.as_str())
                    .unwrap_or("")
                    .to_string();
            }
            Some("session_info") => {
                name = v
                    .get("name")
                    .and_then(|x| x.as_str())
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty());
            }
            Some("message") => {
                let Some(msg) = v.get("message") else { continue };
                let role = msg.get("role").and_then(|r| r.as_str()).unwrap_or("");
                if role != "user" && role != "assistant" {
                    continue;
                }
                messages += 1;
                let text = collapse(&extract_text(msg.get("content").unwrap_or(&Value::Null)));
                if text.is_empty() {
                    continue;
                }
                if role == "user" && first_user.is_empty() {
                    first_user = truncate(&text, 60);
                }
                preview = truncate(&text, 110);
            }
            _ => {}
        }
    }

    if id.is_empty() {
        // Tolerate header-less files by deriving the id from the file name
        // ("<timestamp>_<id>.jsonl") so they still appear in the sidebar.
        let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("");
        if let Some((_, tail)) = stem.rsplit_once('_') {
            if !tail.is_empty() {
                id = tail.to_string();
            }
        }
        if id.is_empty() {
            return None;
        }
    }
    Some(SessionInfo {
        path: path.to_string_lossy().to_string(),
        id,
        name,
        first_user,
        cwd,
        updated_ms,
        preview,
        messages,
    })
}

#[tauri::command]
fn list_sessions() -> Result<Vec<SessionInfo>, String> {
    let dir = agent_dir().join("sessions");
    let mut out: Vec<SessionInfo> = Vec::new();
    let Ok(groups) = fs::read_dir(&dir) else {
        return Ok(out);
    };
    for group in groups.flatten() {
        let group_path = group.path();
        if !group_path.is_dir() {
            continue;
        }
        let Ok(files) = fs::read_dir(&group_path) else {
            continue;
        };
        for file in files.flatten() {
            let p = file.path();
            if p.extension().and_then(|e| e.to_str()) != Some("jsonl") {
                continue;
            }
            let updated_ms = file
                .metadata()
                .ok()
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);
            if let Some(info) = parse_session_file(&p, updated_ms) {
                out.push(info);
            }
        }
    }
    out.sort_by(|a, b| b.updated_ms.cmp(&a.updated_ms));
    Ok(out)
}

#[tauri::command]
fn delete_session(path: String) -> Result<(), String> {
    let sessions_dir = agent_dir().join("sessions");
    let target = fs::canonicalize(&path).map_err(|e| format!("Session file not found: {e}"))?;
    let root = fs::canonicalize(&sessions_dir)
        .map_err(|e| format!("Sessions folder is unavailable: {e}"))?;
    if !target.starts_with(&root) {
        return Err("Refusing to delete a file outside the pi sessions folder".to_string());
    }
    // Reject symlinks / reparse points so a link cannot redirect the delete.
    if let Ok(meta) = fs::symlink_metadata(&target) {
        if meta.file_type().is_symlink() {
            return Err("Refusing to delete a symlinked session file".to_string());
        }
    }
    if target.extension().and_then(|e| e.to_str()) != Some("jsonl") {
        return Err("Refusing to delete a file that is not a session (.jsonl)".to_string());
    }
    fs::remove_file(&target).map_err(|e| format!("Could not delete session: {e}"))?;
    Ok(())
}

fn iso_utc_now() -> String {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default();
    let secs = now.as_secs() as i64;
    let millis = now.subsec_millis();
    let days = secs.div_euclid(86_400);
    let sod = secs.rem_euclid(86_400);
    let (hour, minute, second) = (sod / 3600, (sod % 3600) / 60, sod % 60);
    // Civil date from days since 1970-01-01 (Howard Hinnant's algorithm).
    let z = days + 719_468;
    let era = (if z >= 0 { z } else { z - 146_096 }) / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let mut year = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = mp + if mp < 10 { 3 } else { -9 };
    if month <= 2 {
        year += 1;
    }
    format!("{year:04}-{month:02}-{day:02}T{hour:02}:{minute:02}:{second:02}.{millis:03}Z")
}

/// Rename a session that is not currently open in a tab by appending a
/// `session_info` entry (same format pi's SessionManager.appendSessionInfo uses).
#[tauri::command]
fn rename_session(path: String, name: String) -> Result<(), String> {
    let clean = name.split_whitespace().collect::<Vec<_>>().join(" ");
    if clean.is_empty() {
        return Err("Session name cannot be empty".to_string());
    }
    if clean.chars().count() > 120 {
        return Err("Session name is too long (max 120 characters)".to_string());
    }
    let sessions_dir = agent_dir().join("sessions");
    let target = fs::canonicalize(&path).map_err(|e| format!("Session file not found: {e}"))?;
    let root = fs::canonicalize(&sessions_dir)
        .map_err(|_| "Sessions folder is unavailable".to_string())?;
    if !target.starts_with(&root) {
        return Err("Refusing to rename a file outside the pi sessions folder".to_string());
    }
    if let Ok(meta) = fs::symlink_metadata(&target) {
        if meta.file_type().is_symlink() {
            return Err("Refusing to rename a symlinked session file".to_string());
        }
    }
    if target.extension().and_then(|e| e.to_str()) != Some("jsonl") {
        return Err("Refusing to rename a file that is not a session (.jsonl)".to_string());
    }
    let content = fs::read_to_string(&target).map_err(|e| format!("Could not read session: {e}"))?;
    let mut parent_id: Option<String> = None;
    for line in content.lines().rev() {
        if line.trim().is_empty() {
            continue;
        }
        if let Ok(v) = serde_json::from_str::<Value>(line) {
            parent_id = v.get("id").and_then(|x| x.as_str()).map(|s| s.to_string());
        }
        break;
    }
    let entry_id = {
        let mut attempt = 0u64;
        loop {
            let nanos = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos() as u64)
                .unwrap_or(0);
            let mixed = nanos
                .wrapping_mul(0x9E37_79B9_7F4A_7C15)
                .rotate_left(17)
                ^ attempt.wrapping_mul(0xBF58_476D_1CE4_E5B9);
            let cand = format!("{:08x}", (mixed ^ (mixed >> 32)) as u32);
            if !content.contains(&format!("\"{cand}\"")) {
                break cand;
            }
            attempt += 1;
        }
    };
    let entry = serde_json::json!({
        "type": "session_info",
        "id": entry_id,
        "parentId": parent_id,
        "timestamp": iso_utc_now(),
        "name": clean,
    });
    let mut file = fs::OpenOptions::new()
        .append(true)
        .open(&target)
        .map_err(|e| format!("Could not open session: {e}"))?;
    if !content.is_empty() && !content.ends_with('\n') {
        file.write_all(b"\n")
            .map_err(|e| format!("Could not update session: {e}"))?;
    }
    let mut line = serde_json::to_string(&entry).map_err(|e| e.to_string())?;
    line.push('\n');
    file.write_all(line.as_bytes())
        .map_err(|e| format!("Could not update session: {e}"))?;
    Ok(())
}

static ATTACHMENT_SEQ: AtomicU64 = AtomicU64::new(0);

fn attachments_root(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("App data folder unavailable: {e}"))?;
    Ok(base.join("attachments"))
}

fn sanitize_attachment_name(name: &str) -> String {
    let base = Path::new(name)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("file");
    let cleaned: String = base
        .chars()
        .map(|c| {
            if c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') {
                '_'
            } else {
                c
            }
        })
        .collect();
    let mut trimmed = cleaned.trim_matches(|c: char| c == '.' || c == ' ').to_string();
    if trimmed.is_empty() {
        return "file".to_string();
    }
    // Avoid Windows reserved device names (CON, NUL, COM1, ...).
    let stem = trimmed.split('.').next().unwrap_or("").to_ascii_uppercase();
    let reserved = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || (stem.len() == 4
            && (stem.starts_with("COM") || stem.starts_with("LPT"))
            && stem.as_bytes()[3].is_ascii_digit()
            && stem.as_bytes()[3] != b'0');
    if reserved {
        trimmed.insert(0, '_');
    }
    trimmed.chars().take(140).collect()
}

const MAX_ATTACHMENT_BYTES: u64 = 80 * 1024 * 1024;

#[derive(Serialize)]
struct SavedAttachment {
    name: String,
    path: String,
    size: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ClipboardFile {
    path: String,
    name: String,
    is_dir: bool,
    size: u64,
}

fn new_attachment_dest(app: &AppHandle, name: &str) -> Result<(PathBuf, String), String> {
    let root = attachments_root(app)?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let seq = ATTACHMENT_SEQ.fetch_add(1, Ordering::SeqCst);
    let dir = root.join(format!("{stamp}-{seq}"));
    fs::create_dir_all(&dir).map_err(|e| format!("Could not create attachments folder: {e}"))?;
    let safe = sanitize_attachment_name(name);
    Ok((dir.join(&safe), safe))
}

/// Save any uploaded/pasted/dropped file into the app's attachments folder so the
/// agent can read it with its normal tools. Returns the absolute path.
#[tauri::command]
fn save_attachment(app: AppHandle, name: String, data_base64: String) -> Result<SavedAttachment, String> {
    use base64::Engine as _;
    if data_base64.len() as u64 > MAX_ATTACHMENT_BYTES.saturating_mul(4) / 3 + 1024 {
        return Err("File is too large (max 80 MB)".to_string());
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data_base64.as_bytes())
        .map_err(|e| format!("Invalid file data: {e}"))?;
    if bytes.len() as u64 > MAX_ATTACHMENT_BYTES {
        return Err("File is too large (max 80 MB)".to_string());
    }
    let (dest, safe) = new_attachment_dest(&app, &name)?;
    if let Err(e) = fs::write(&dest, &bytes) {
        if let Some(parent) = dest.parent() {
            let _ = fs::remove_dir_all(parent);
        }
        return Err(format!("Could not save file: {e}"));
    }
    Ok(SavedAttachment {
        name: safe,
        path: dest.to_string_lossy().to_string(),
        size: bytes.len() as u64,
    })
}

#[cfg(windows)]
fn clipboard_drop_paths() -> Vec<String> {
    use windows_sys::Win32::System::DataExchange::{
        CloseClipboard, GetClipboardData, IsClipboardFormatAvailable, OpenClipboard,
    };
    use windows_sys::Win32::UI::Shell::{DragQueryFileW, HDROP};
    const CF_HDROP: u32 = 15;
    unsafe {
        if IsClipboardFormatAvailable(CF_HDROP) == 0 {
            return Vec::new();
        }
        if OpenClipboard(std::ptr::null_mut()) == 0 {
            return Vec::new();
        }
        let handle = GetClipboardData(CF_HDROP);
        let mut paths = Vec::new();
        if !handle.is_null() {
            let hdrop = handle as HDROP;
            let count = DragQueryFileW(hdrop, u32::MAX, std::ptr::null_mut(), 0);
            for i in 0..count {
                let len = DragQueryFileW(hdrop, i, std::ptr::null_mut(), 0);
                if len == 0 {
                    continue;
                }
                let mut buf = vec![0u16; len as usize + 1];
                let got = DragQueryFileW(hdrop, i, buf.as_mut_ptr(), buf.len() as u32);
                if got == 0 {
                    continue;
                }
                buf.truncate(got as usize);
                if let Ok(text) = String::from_utf16(&buf) {
                    paths.push(text);
                }
            }
        }
        let _ = CloseClipboard();
        paths
    }
}

#[cfg(not(windows))]
fn clipboard_drop_paths() -> Vec<String> {
    Vec::new()
}

/// Read Unicode text currently on the Windows clipboard (for context-menu Paste).
#[cfg(windows)]
fn clipboard_text() -> Option<String> {
    use windows_sys::Win32::System::DataExchange::{
        CloseClipboard, GetClipboardData, IsClipboardFormatAvailable, OpenClipboard,
    };
    use windows_sys::Win32::System::Memory::{GlobalLock, GlobalUnlock};
    const CF_UNICODETEXT: u32 = 13;
    unsafe {
        if IsClipboardFormatAvailable(CF_UNICODETEXT) == 0 {
            return None;
        }
        for _ in 0..6 {
            if OpenClipboard(std::ptr::null_mut()) == 0 {
                std::thread::sleep(std::time::Duration::from_millis(15));
                continue;
            }
            let handle = GetClipboardData(CF_UNICODETEXT);
            let mut text = None;
            if !handle.is_null() {
                let ptr = GlobalLock(handle);
                if !ptr.is_null() {
                    let wide = ptr as *const u16;
                    let mut len = 0usize;
                    while *wide.add(len) != 0 && len < 50_000_000 {
                        len += 1;
                    }
                    text = Some(String::from_utf16_lossy(std::slice::from_raw_parts(wide, len)));
                    GlobalUnlock(handle);
                }
            }
            CloseClipboard();
            return text;
        }
        None
    }
}

#[cfg(not(windows))]
fn clipboard_text() -> Option<String> {
    None
}

#[tauri::command]
fn read_clipboard_text() -> Option<String> {
    clipboard_text()
}

#[cfg(windows)]
fn set_clipboard_text(text: &str) -> Result<(), String> {
    use windows_sys::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData,
    };
    use windows_sys::Win32::Foundation::GlobalFree;
    use windows_sys::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};
    const CF_UNICODETEXT: u32 = 13;
    let wide: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
    let bytes = wide.len() * 2;
    unsafe {
        let mut opened = false;
        for _ in 0..6 {
            if OpenClipboard(std::ptr::null_mut()) != 0 {
                opened = true;
                break;
            }
            std::thread::sleep(Duration::from_millis(15));
        }
        if !opened {
            return Err("Could not open the clipboard.".to_string());
        }
        let result = (|| -> Result<(), String> {
            if EmptyClipboard() == 0 {
                return Err("Could not clear the clipboard.".to_string());
            }
            let hmem = GlobalAlloc(GMEM_MOVEABLE, bytes);
            if hmem.is_null() {
                return Err("Could not allocate clipboard memory.".to_string());
            }
            let ptr = GlobalLock(hmem);
            if ptr.is_null() {
                GlobalFree(hmem);
                return Err("Could not lock clipboard memory.".to_string());
            }
            std::ptr::copy_nonoverlapping(wide.as_ptr(), ptr as *mut u16, wide.len());
            GlobalUnlock(hmem);
            if SetClipboardData(CF_UNICODETEXT, hmem).is_null() {
                GlobalFree(hmem);
                return Err("Could not write to the clipboard.".to_string());
            }
            Ok(())
        })();
        CloseClipboard();
        result
    }
}

#[cfg(not(windows))]
fn set_clipboard_text(_text: &str) -> Result<(), String> {
    Err("Native clipboard writing is only supported on Windows.".to_string())
}

#[tauri::command]
fn write_clipboard_text(text: String) -> Result<(), String> {
    set_clipboard_text(&text)
}

/// List files/folders currently on the clipboard as an Explorer-style file drop.
#[tauri::command]
fn list_clipboard_files() -> Vec<ClipboardFile> {
    clipboard_drop_paths()
        .into_iter()
        .map(|path| {
            let p = PathBuf::from(&path);
            let name = p
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("file")
                .to_string();
            let (is_dir, size) = match fs::metadata(&p) {
                Ok(meta) => (meta.is_dir(), if meta.is_dir() { 0 } else { meta.len() }),
                Err(_) => (false, 0),
            };
            ClipboardFile {
                path,
                name,
                is_dir,
                size,
            }
        })
        .collect()
}

/// Copy a file that already exists on disk (e.g. pasted from Explorer's clipboard)
/// into the attachments folder without sending its bytes through JS.
#[tauri::command]
fn save_attachment_from_path(app: AppHandle, path: String) -> Result<SavedAttachment, String> {
    let src = PathBuf::from(&path);
    let meta = fs::metadata(&src).map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => "File not found".to_string(),
        std::io::ErrorKind::PermissionDenied => "Permission denied".to_string(),
        _ => format!("Could not read file: {e}"),
    })?;
    if meta.is_dir() {
        return Err("Folders can't be attached — select individual files".to_string());
    }
    if meta.len() > MAX_ATTACHMENT_BYTES {
        return Err("File is too large (max 80 MB)".to_string());
    }
    let name = src
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("file");
    let (dest, safe) = new_attachment_dest(&app, name)?;
    let copied = match fs::copy(&src, &dest) {
        Ok(n) => n,
        Err(e) => {
            if let Some(parent) = dest.parent() {
                let _ = fs::remove_dir_all(parent);
            }
            return Err(match e.kind() {
                std::io::ErrorKind::PermissionDenied => "Permission denied".to_string(),
                _ => format!("Could not copy file: {e}"),
            });
        }
    };
    if copied > MAX_ATTACHMENT_BYTES {
        if let Some(parent) = dest.parent() {
            let _ = fs::remove_dir_all(parent);
        }
        return Err("File is too large (max 80 MB)".to_string());
    }
    Ok(SavedAttachment {
        name: safe,
        path: dest.to_string_lossy().to_string(),
        size: copied,
    })
}

/// Remove a previously staged attachment (only files inside the attachments folder).
#[tauri::command]
fn remove_attachment(app: AppHandle, path: String) -> Result<(), String> {
    let root = attachments_root(&app)?;
    let root_c = fs::canonicalize(&root).map_err(|e| format!("Attachments folder unavailable: {e}"))?;
    let target = fs::canonicalize(&path).map_err(|e| format!("File not found: {e}"))?;
    if !target.starts_with(&root_c) {
        return Err("Refusing to remove a file outside the attachments folder".to_string());
    }
    fs::remove_file(&target).map_err(|e| format!("Could not remove file: {e}"))?;
    if let Some(parent) = target.parent() {
        if parent != root_c {
            let _ = fs::remove_dir(parent);
        }
    }
    Ok(())
}

/// Turn off browser-style WebView2 menus and browser shortcut keys so the app
/// behaves like a desktop application instead of a web page.
#[cfg(windows)]
fn harden_webview(window: &tauri::WebviewWindow) {
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Settings3;
    use windows_core::Interface;

    let _ = window.with_webview(|webview| unsafe {
        let controller = webview.controller();
        let Ok(core) = controller.CoreWebView2() else {
            return;
        };
        let Ok(settings) = core.Settings() else {
            return;
        };
        // No "Back / Refresh / Save as / Print / More tools" menu.
        let _ = settings.SetAreDefaultContextMenusEnabled(false);
        // No Ctrl+R / F5 / Ctrl+P / Ctrl+F browser shortcuts.
        if let Ok(settings3) = settings.cast::<ICoreWebView2Settings3>() {
            let _ = settings3.SetAreBrowserAcceleratorKeysEnabled(false);
        }
    });
}

#[cfg(not(windows))]
fn harden_webview(_window: &tauri::WebviewWindow) {}

#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err("Only http(s) links can be opened".to_string());
    }
    if url.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err("Refusing to open a malformed URL".to_string());
    }
    #[cfg(windows)]
    {
        // explorer.exe receives the URL directly as a single argument (no shell),
        // so cmd.exe metacharacters in the URL cannot be interpreted.
        Command::new("explorer.exe")
            .arg(&url)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    {
        Command::new("xdg-open")
            .arg(&url)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

/* ------------------------------------------------------------------ */
/* auto-updater                                                        */
/* ------------------------------------------------------------------ */

/// Default update feed: the latest published GitHub release of Galaxib/terai.
/// If you fork or rename the repository, update this URL (it can also be
/// overridden per install from Settings → Updates).
const DEFAULT_UPDATE_FEED: &str =
    "https://github.com/Galaxib/terai/releases/latest/download/latest.json";

#[derive(Serialize)]
struct UpdateInfo {
    version: String,
    current_version: String,
    date: Option<String>,
    body: Option<String>,
}

fn friendly_update_error(err: tauri_plugin_updater::Error) -> String {
    let msg = err.to_string();
    let lower = msg.to_lowercase();
    if msg.contains("404") || lower.contains("not found") {
        "No update manifest was found at that URL (404). Check the update feed URL.".to_string()
    } else if lower.contains("timed out") || lower.contains("timeout") {
        "The update server took too long to respond.".to_string()
    } else if lower.contains("dns") || lower.contains("connect") || lower.contains("error sending request") {
        "Could not reach the update server. Check your internet connection and feed URL.".to_string()
    } else {
        msg
    }
}

fn build_updater(
    app: &AppHandle,
    endpoint: Option<&str>,
) -> Result<tauri_plugin_updater::Updater, String> {
    let override_feed = endpoint.map(str::trim).filter(|s| !s.is_empty());
    let feed = match override_feed {
        Some(url) => url.to_string(),
        None => DEFAULT_UPDATE_FEED.to_string(),
    };
    if feed.contains("OWNER/REPO") {
        return Err("not-configured".to_string());
    }
    let url: tauri::Url = feed.parse().map_err(|e| format!("Invalid update feed URL: {e}"))?;
    let host = url.host_str().unwrap_or("");
    let is_https = url.scheme() == "https";
    let is_local_http = url.scheme() == "http"
        && (host == "localhost" || host == "127.0.0.1" || host == "::1" || host == "[::1]");
    if !is_https && !is_local_http {
        return Err(
            "The update feed URL must use HTTPS (http://localhost is allowed for testing).".to_string(),
        );
    }
    let builder = app
        .updater_builder()
        .endpoints(vec![url])
        .map_err(|e| e.to_string())?
        .timeout(Duration::from_secs(25));
    builder.build().map_err(|e| e.to_string())
}

#[tauri::command]
async fn check_update(app: AppHandle, endpoint: Option<String>) -> Result<Option<UpdateInfo>, String> {
    let updater = match build_updater(&app, endpoint.as_deref()) {
        Ok(u) => u,
        Err(e) => {
            log_warn(&app, "updater", &format!("check failed: {e}"));
            return Err(e);
        }
    };
    let update = match updater.check().await {
        Ok(u) => u,
        Err(e) => {
            let msg = friendly_update_error(e);
            log_warn(&app, "updater", &format!("check failed: {msg}"));
            return Err(msg);
        }
    };
    if let Some(u) = &update {
        log_info(&app, "updater", &format!("update available: {}", u.version));
    }
    Ok(update.map(|u| UpdateInfo {
        version: u.version.clone(),
        current_version: u.current_version.clone(),
        date: u.date.map(|d| d.to_string()),
        body: u.body.clone(),
    }))
}

#[tauri::command]
async fn install_update(
    app: AppHandle,
    endpoint: Option<String>,
    version: String,
) -> Result<(), String> {
    log_info(&app, "updater", &format!("installing update {version}"));
    let updater = build_updater(&app, endpoint.as_deref())?;
    let update = match updater.check().await {
        Ok(u) => u,
        Err(e) => {
            let msg = friendly_update_error(e);
            log_error(&app, "updater", &format!("install check failed: {msg}"));
            return Err(msg);
        }
    };
    let update = match update {
        Some(u) => u,
        None => {
            let msg = "No update is available anymore. Check again.".to_string();
            log_warn(&app, "updater", &msg);
            return Err(msg);
        }
    };
    if update.version != version {
        let msg = format!(
            "The update changed on the server (expected {version}, found {}). Check again.",
            update.version
        );
        log_warn(&app, "updater", &msg);
        return Err(msg);
    }
    let app_progress = app.clone();
    let app_finish = app.clone();
    if let Err(e) = update
        .download_and_install(
            move |chunk_len, total| {
                let _ = app_progress.emit(
                    "updater://progress",
                    serde_json::json!({ "chunk": chunk_len, "total": total }),
                );
            },
            move || {
                let _ = app_finish.emit("updater://installing", ());
            },
        )
        .await
    {
        let msg = format!("Update failed: {e}");
        log_error(&app, "updater", &msg);
        return Err(msg);
    }
    log_info(&app, "updater", &format!("update {version} downloaded and launched"));
    Ok(())
}

#[tauri::command]
fn get_app_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

/// Turn the native window's frosted-glass backdrop on or off. The window is
/// created transparent, so the Acrylic backdrop blurs whatever is behind the
/// app while the web UI paints translucent surfaces on top.
#[tauri::command]
fn set_window_glass(window: tauri::WebviewWindow, enabled: bool, dark: bool) -> Result<(), String> {
    #[cfg(windows)]
    {
        use tauri::window::{Effect, EffectsBuilder};
        if enabled {
            let theme = if dark { tauri::Theme::Dark } else { tauri::Theme::Light };
            window.set_theme(Some(theme)).map_err(|e| e.to_string())?;
            window
                .set_effects(EffectsBuilder::new().effect(Effect::Acrylic).build())
                .map_err(|e| e.to_string())?;
        } else {
            let clear: Option<tauri::utils::config::WindowEffectsConfig> = None;
            window.set_effects(clear).map_err(|e| e.to_string())?;
            window.set_theme(None).map_err(|e| e.to_string())?;
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = (window, enabled, dark);
        Ok(())
    }
}

pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(PiState::default())
        .invoke_handler(tauri::generate_handler![
            start_pi,
            send_pi,
            stop_pi,
            get_pi_info,
            list_sessions,
            delete_session,
            rename_session,
            save_attachment,
            save_attachment_from_path,
            list_clipboard_files,
            read_clipboard_text,
            write_clipboard_text,
            remove_attachment,
            open_url,
            open_pi_login,
            check_update,
            install_update,
            get_app_version,
            set_window_glass,
            get_log_info,
            log_frontend,
            read_recent_logs,
            open_logs_folder
        ])
        .setup(|app| {
            init_file_logging(app.handle());
            restore_window_state(app.handle());
            if let Some(win) = app.get_webview_window("main") {
                harden_webview(&win);
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { .. } = event {
                save_window_state(window);
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building TerAI");

    app.run(|app_handle, event| {
        if let tauri::RunEvent::Exit = event {
            log_info(app_handle, "app", "exiting");
            if let Some(state) = app_handle.try_state::<PiState>() {
                kill_all(&state);
            }
        }
    });
}
