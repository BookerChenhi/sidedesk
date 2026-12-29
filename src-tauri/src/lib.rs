mod ai;
mod db;
mod holidays;

use std::fs;
use std::sync::Mutex;

use rusqlite::params;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, State, WindowEvent};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt as AutostartExt};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_opener::OpenerExt;

use crate::ai::{
    read_api_key, read_tavily_key, send_ai_chat, test_connection, test_tavily_connection,
    write_api_key, write_tavily_key, AiChatRequest, AiChatResponse, AiConfig, AiTestResult,
};
use crate::db::{
    export_zip_backup, import_zip_backup, load_snapshot, now_str, open_and_init,
    read_attachment_as_data_url, resolve_data_dir, run_rollover_internal, save_attachment_file,
    today_str, AppSnapshot, CalendarEvent, DbState, MemoItem, ProjectItem, ProjectUpdate,
    QuickItem, TodoItem,
};
use crate::holidays::HolidayItem;

#[tauri::command]
fn load_all_data(state: State<'_, DbState>) -> Result<AppSnapshot, String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    load_snapshot(&conn, &state.data_dir)
}

#[tauri::command]
fn save_setting(state: State<'_, DbState>, key: String, value: String) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO kv_settings(key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn run_daily_rollover(state: State<'_, DbState>) -> Result<usize, String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    run_rollover_internal(&conn, &today_str())
}

#[tauri::command]
fn upsert_event(state: State<'_, DbState>, event: CalendarEvent) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO events(id, title, date, start_time, end_time, location, notes_html, repeat_rule, done, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
         ON CONFLICT(id) DO UPDATE SET
           title=excluded.title, date=excluded.date, start_time=excluded.start_time,
           end_time=excluded.end_time, location=excluded.location, notes_html=excluded.notes_html,
           repeat_rule=excluded.repeat_rule, done=excluded.done, updated_at=excluded.updated_at",
        params![
            event.id, event.title, event.date, event.start_time, event.end_time,
            event.location, event.notes_html, event.repeat_rule,
            if event.done { 1 } else { 0 }, event.created_at, event.updated_at
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn delete_event(state: State<'_, DbState>, id: String) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM events WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn upsert_todo(state: State<'_, DbState>, todo: TodoItem) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO todos(id, title, is_today, done, important, due_date, rolled_over, today_date, notes_html, created_at, completed_at, sort_order)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
         ON CONFLICT(id) DO UPDATE SET
           title=excluded.title, is_today=excluded.is_today, done=excluded.done,
           important=excluded.important, due_date=excluded.due_date, rolled_over=excluded.rolled_over,
           today_date=excluded.today_date, notes_html=excluded.notes_html,
           completed_at=excluded.completed_at, sort_order=excluded.sort_order",
        params![
            todo.id, todo.title,
            if todo.is_today { 1 } else { 0 },
            if todo.done { 1 } else { 0 },
            if todo.important { 1 } else { 0 },
            todo.due_date,
            if todo.rolled_over { 1 } else { 0 },
            todo.today_date, todo.notes_html, todo.created_at, todo.completed_at, todo.sort_order
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn delete_todo(state: State<'_, DbState>, id: String) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM todos WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn upsert_project(state: State<'_, DbState>, project: ProjectItem) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO projects(id, name, status, pinned, accent, deadline, info_html, summary_html, created_at, updated_at, sort_order)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
         ON CONFLICT(id) DO UPDATE SET
           name=excluded.name, status=excluded.status, pinned=excluded.pinned,
           accent=excluded.accent, deadline=excluded.deadline, info_html=excluded.info_html,
           summary_html=excluded.summary_html, updated_at=excluded.updated_at, sort_order=excluded.sort_order",
        params![
            project.id, project.name, project.status,
            if project.pinned { 1 } else { 0 },
            project.accent, project.deadline, project.info_html, project.summary_html,
            project.created_at, project.updated_at, project.sort_order
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn delete_project(state: State<'_, DbState>, id: String) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM projects WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn reorder_projects(state: State<'_, DbState>, ids: Vec<String>) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    for (idx, id) in ids.iter().enumerate() {
        let _ = conn.execute(
            "UPDATE projects SET sort_order = ?1 WHERE id = ?2",
            params![idx as i64, id],
        );
    }
    Ok(())
}

#[tauri::command]
fn add_project_update(
    state: State<'_, DbState>,
    id: String,
    project_id: String,
    content: String,
    deadline_change: String,
    images_json: Option<String>,
    custom_time: Option<String>,
) -> Result<ProjectUpdate, String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    let imgs = images_json.unwrap_or_else(|| "[]".to_string());
    let now = now_str();
    // Auto real-time timestamp by default; user can optionally customize it
    let created = custom_time
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| now.clone());

    conn.execute(
        "INSERT INTO project_updates(id, project_id, content, deadline_change, images_json, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![id, project_id, content, deadline_change, imgs, created, now],
    )
    .map_err(|e| e.to_string())?;

    if !deadline_change.is_empty() {
        let _ = conn.execute(
            "UPDATE projects SET deadline = ?1, updated_at = ?2 WHERE id = ?3",
            params![deadline_change, now, project_id],
        );
    } else {
        let _ = conn.execute(
            "UPDATE projects SET updated_at = ?1 WHERE id = ?2",
            params![now, project_id],
        );
    }

    Ok(ProjectUpdate {
        id,
        project_id,
        content,
        deadline_change,
        images_json: imgs,
        created_at: created,
        updated_at: now,
    })
}

#[tauri::command]
fn edit_project_update(
    state: State<'_, DbState>,
    id: String,
    content: String,
    deadline_change: String,
    images_json: Option<String>,
    custom_time: Option<String>,
) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    let imgs = images_json.unwrap_or_else(|| "[]".to_string());
    let ts = now_str();
    let edited_time = custom_time
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    if let Some(new_created) = edited_time {
        conn.execute(
            "UPDATE project_updates SET content = ?1, deadline_change = ?2, images_json = ?3, created_at = ?4, updated_at = ?5 WHERE id = ?6",
            params![content, deadline_change, imgs, new_created, ts, id],
        )
        .map_err(|e| e.to_string())?;
    } else {
        conn.execute(
            "UPDATE project_updates SET content = ?1, deadline_change = ?2, images_json = ?3, updated_at = ?4 WHERE id = ?5",
            params![content, deadline_change, imgs, ts, id],
        )
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn delete_project_update(state: State<'_, DbState>, id: String) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM project_updates WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn upsert_memo(state: State<'_, DbState>, memo: MemoItem) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO memos(id, title, content_html, pinned, accent, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(id) DO UPDATE SET
           title=excluded.title, content_html=excluded.content_html,
           pinned=excluded.pinned, accent=excluded.accent, updated_at=excluded.updated_at",
        params![
            memo.id, memo.title, memo.content_html,
            if memo.pinned { 1 } else { 0 },
            memo.accent, memo.created_at, memo.updated_at
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn delete_memo(state: State<'_, DbState>, id: String) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM memos WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn upsert_quick_item(state: State<'_, DbState>, item: QuickItem) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO quick_items(id, name, category, target, badge, color_id, shortcut, sort_order)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
         ON CONFLICT(id) DO UPDATE SET
           name=excluded.name, category=excluded.category, target=excluded.target,
           badge=excluded.badge, color_id=excluded.color_id, shortcut=excluded.shortcut,
           sort_order=excluded.sort_order",
        params![
            item.id, item.name, item.category, item.target,
            item.badge, item.color_id, item.shortcut, item.sort_order
        ],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn delete_quick_item(state: State<'_, DbState>, id: String) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM quick_items WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn reorder_quick_items(state: State<'_, DbState>, ids: Vec<String>) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    for (idx, id) in ids.iter().enumerate() {
        let _ = conn.execute(
            "UPDATE quick_items SET sort_order = ?1 WHERE id = ?2",
            params![idx as i64, id],
        );
    }
    Ok(())
}

#[tauri::command]
fn import_holidays_json(state: State<'_, DbState>, file_path: String) -> Result<usize, String> {
    let raw = fs::read_to_string(&file_path).map_err(|e| format!("读取文件失败: {e}"))?;
    let items: Vec<HolidayItem> =
        serde_json::from_str(&raw).map_err(|e| format!("JSON 格式不正确: {e}"))?;
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    let mut count = 0usize;
    for h in items {
        conn.execute(
            "INSERT INTO holidays(date, kind, name, full_name) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(date) DO UPDATE SET kind=excluded.kind, name=excluded.name, full_name=excluded.full_name",
            params![h.date, h.kind, h.name, h.full_name],
        )
        .map_err(|e| e.to_string())?;
        count += 1;
    }
    Ok(count)
}

#[tauri::command]
fn save_attachment(
    state: State<'_, DbState>,
    base64_data: String,
    ext: String,
) -> Result<String, String> {
    save_attachment_file(&state.data_dir, &base64_data, &ext)
}

#[tauri::command]
fn read_attachment_data_url(
    state: State<'_, DbState>,
    rel_path: String,
) -> Result<String, String> {
    read_attachment_as_data_url(&state.data_dir, &rel_path)
}

#[tauri::command]
fn export_backup(state: State<'_, DbState>, dest_path: String) -> Result<String, String> {
    export_zip_backup(&state, &dest_path)
}

#[tauri::command]
fn import_backup(state: State<'_, DbState>, src_path: String) -> Result<(), String> {
    import_zip_backup(&state, &src_path)
}

#[tauri::command]
fn export_text_file(dest_path: String, content: String) -> Result<(), String> {
    fs::write(&dest_path, content).map_err(|e| format!("导出文件失败: {e}"))
}

#[tauri::command]
fn open_data_folder(app: AppHandle, state: State<'_, DbState>) -> Result<(), String> {
    let dir_str = state.data_dir.to_string_lossy().to_string();
    app.opener()
        .open_path(dir_str, None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn open_external_url(app: AppHandle, url: String) -> Result<(), String> {
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| e.to_string())
}

fn expand_env_vars(input: &str) -> String {
    let mut out = input.to_string();
    for (k, v) in std::env::vars() {
        let token = format!("%{}%", k);
        if out.contains(&token) {
            out = out.replace(&token, &v);
        }
        let upper = format!("%{}%", k.to_uppercase());
        if out.contains(&upper) {
            out = out.replace(&upper, &v);
        }
    }
    out
}

#[tauri::command]
fn launch_quick_target(app: AppHandle, category: String, target: String) -> Result<(), String> {
    let expanded = expand_env_vars(target.trim());
    if expanded.is_empty() {
        return Err("目标路径为空".into());
    }

    if category == "网址" || expanded.starts_with("http://") || expanded.starts_with("https://") {
        app.opener()
            .open_url(&expanded, None::<&str>)
            .map_err(|e| format!("打开网址失败: {e}"))?;
        return Ok(());
    }

    if category == "命令/常用语" {
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            std::process::Command::new("cmd")
                .args(["/C", &expanded])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|e| format!("执行命令失败: {e}"))?;
        }
        #[cfg(not(target_os = "windows"))]
        {
            std::process::Command::new("sh")
                .args(["-c", &expanded])
                .spawn()
                .map_err(|e| format!("执行命令失败: {e}"))?;
        }
        return Ok(());
    }

    // Software or Folder: use OS native ShellExecuteW / opener
    app.opener()
        .open_path(&expanded, None::<&str>)
        .map_err(|e| format!("无法打开目标「{}」: {}", expanded, e))?;
    Ok(())
}

#[tauri::command]
fn set_window_mode(
    app: AppHandle,
    mode: String,
    panel_width: Option<f64>,
    dock_y_ratio: Option<f64>,
) -> Result<(), String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "主窗口不存在".to_string())?;

    let monitor = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten());

    let (work_x, work_y, work_w, work_h) = if let Some(m) = monitor {
        let scale = m.scale_factor();
        let wa = m.work_area();
        (
            wa.position.x as f64 / scale,
            wa.position.y as f64 / scale,
            wa.size.width as f64 / scale,
            wa.size.height as f64 / scale,
        )
    } else {
        (0.0, 0.0, 1920.0, 1040.0)
    };

    let ratio = dock_y_ratio.unwrap_or(0.5).clamp(0.1, 0.9);

    match mode.as_str() {
        "hidden" => {
            let w = 14.0;
            let h = 152.0;
            let x = work_x + work_w - w;
            let y = work_y + ((work_h - h) * ratio).clamp(16.0, (work_h - h - 16.0).max(16.0));
            window.set_size(LogicalSize::new(w, h)).map_err(|e| e.to_string())?;
            window.set_position(LogicalPosition::new(x, y)).map_err(|e| e.to_string())?;
        }
        "docked" => {
            let w = 62.0;
            let h = 420.0;
            let x = work_x + work_w - w - 6.0;
            let y = work_y + ((work_h - h) * ratio).clamp(16.0, (work_h - h - 16.0).max(16.0));
            window.set_size(LogicalSize::new(w, h)).map_err(|e| e.to_string())?;
            window.set_position(LogicalPosition::new(x, y)).map_err(|e| e.to_string())?;
        }
        "expanded" => {
            let desired = panel_width.unwrap_or(560.0);
            let w = desired.clamp(340.0, (work_w - 24.0).max(340.0));
            let h = (work_h - 24.0).max(520.0);
            let x = work_x + work_w - w - 6.0;
            let y = work_y + 12.0;
            window.set_size(LogicalSize::new(w, h)).map_err(|e| e.to_string())?;
            window.set_position(LogicalPosition::new(x, y)).map_err(|e| e.to_string())?;
            let _ = window.show();
            let _ = window.set_focus();
        }
        _ => {}
    }

    Ok(())
}

#[tauri::command]
fn set_always_on_top(app: AppHandle, state: State<'_, DbState>, enabled: bool) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("main") {
        window.set_always_on_top(enabled).map_err(|e| e.to_string())?;
    }
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    let _ = conn.execute(
        "INSERT INTO kv_settings(key, value) VALUES ('alwaysOnTop', ?1)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![if enabled { "true" } else { "false" }],
    );
    Ok(())
}

#[tauri::command]
fn get_autostart_enabled(app: AppHandle) -> Result<bool, String> {
    app.autolaunch().is_enabled().map_err(|e| e.to_string())
}

#[tauri::command]
fn set_autostart_enabled(app: AppHandle, enabled: bool) -> Result<(), String> {
    let manager = app.autolaunch();
    if enabled {
        manager.enable().map_err(|e| e.to_string())
    } else {
        manager.disable().map_err(|e| e.to_string())
    }
}

fn load_ai_config_internal(state: &DbState) -> Result<AiConfig, String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    let get_val = |k: &str, default: &str| -> String {
        conn.query_row("SELECT value FROM kv_settings WHERE key=?1", params![k], |r| {
            r.get::<_, String>(0)
        })
        .unwrap_or_else(|_| default.to_string())
    };
    Ok(AiConfig {
        api_url: get_val("ai_api_url", "https://openrouter.ai/api/v1"),
        api_key: read_api_key(&state.data_dir),
        model: get_val("ai_model", "nvidia/nemotron-3-super-120b-a12b:free"),
        tavily_api_key: read_tavily_key(&state.data_dir),
        supports_vision: get_val("ai_supports_vision", "false") == "true",
        enable_web_search: get_val("ai_enable_web_search", "true") == "true",
        enable_local_query: get_val("ai_enable_local_query", "true") == "true",
    })
}

#[tauri::command]
fn get_ai_config(state: State<'_, DbState>) -> Result<AiConfig, String> {
    load_ai_config_internal(&state)
}

#[tauri::command]
fn save_ai_config(state: State<'_, DbState>, config: AiConfig) -> Result<(), String> {
    // Store both API keys strictly in dedicated local secret files (excluded from ZIP backups & SQLite)
    write_api_key(&state.data_dir, &config.api_key)?;
    write_tavily_key(&state.data_dir, &config.tavily_api_key)?;

    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    let pairs = [
        ("ai_api_url", config.api_url.trim().to_string()),
        ("ai_model", config.model.trim().to_string()),
        (
            "ai_supports_vision",
            if config.supports_vision { "true" } else { "false" }.to_string(),
        ),
        (
            "ai_enable_web_search",
            if config.enable_web_search { "true" } else { "false" }.to_string(),
        ),
        (
            "ai_enable_local_query",
            if config.enable_local_query { "true" } else { "false" }.to_string(),
        ),
    ];
    for (k, v) in pairs {
        conn.execute(
            "INSERT INTO kv_settings(key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![k, v],
        )
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
async fn test_ai_connection(config: AiConfig) -> Result<AiTestResult, String> {
    Ok(test_connection(&config).await)
}

#[tauri::command]
async fn test_tavily_search(tavily_api_key: String) -> Result<AiTestResult, String> {
    Ok(test_tavily_connection(&tavily_api_key).await)
}

#[tauri::command]
async fn ai_chat(state: State<'_, DbState>, request: AiChatRequest) -> Result<AiChatResponse, String> {
    let config = load_ai_config_internal(&state)?;
    send_ai_chat(&config, &request).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec![]),
        ))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        let _ = app.emit("shortcut-toggle", ());
                    }
                })
                .build(),
        )
        .on_window_event(|window, event| {
            if let WindowEvent::Focused(false) = event {
                let _ = window.emit("window-blur", ());
            }
        })
        .setup(|app| {
            let default_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("SideDesk"));
            let data_dir = resolve_data_dir(default_dir);
            let conn = open_and_init(&data_dir).expect("failed to initialize SideDesk SQLite database");

            let saved_top: bool = conn
                .query_row("SELECT value FROM kv_settings WHERE key='alwaysOnTop'", [], |r| {
                    r.get::<_, String>(0)
                })
                .map(|v| v != "false")
                .unwrap_or(true);
            let saved_y: f64 = conn
                .query_row("SELECT value FROM kv_settings WHERE key='dockYRatio'", [], |r| {
                    r.get::<_, String>(0)
                })
                .ok()
                .and_then(|v| v.parse().ok())
                .unwrap_or(0.5);

            app.manage(DbState {
                data_dir,
                conn: Mutex::new(conn),
            });

            // Position initial fixed right-edge vertical dock cleanly
            let handle = app.handle().clone();
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.set_always_on_top(saved_top);
            }
            let _ = set_window_mode(handle.clone(), "docked".into(), None, Some(saved_y));

            // Register default global shortcut Alt+Q
            let alt_q = Shortcut::new(Some(Modifiers::ALT), Code::KeyQ);
            let _ = app.global_shortcut().register(alt_q);

            // System Tray Icon & Menu
            let toggle_i = MenuItem::with_id(app, "toggle", "展开 / 收起面板 (Alt+Q)", true, None::<&str>)?;
            let pin_i = MenuItem::with_id(app, "pin", "切换窗口置顶", true, None::<&str>)?;
            let dir_i = MenuItem::with_id(app, "data_dir", "打开本地数据目录", true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "退出 SideDesk", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&toggle_i, &pin_i, &dir_i, &quit_i])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("SideDesk 侧边桌面工具")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "toggle" => {
                        let _ = app.emit("tray-toggle", ());
                    }
                    "pin" => {
                        let _ = app.emit("tray-toggle-pin", ());
                    }
                    "data_dir" => {
                        if let Some(st) = app.try_state::<DbState>() {
                            let _ = app
                                .opener()
                                .open_path(st.data_dir.to_string_lossy().to_string(), None::<&str>);
                        }
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let _ = tray.app_handle().emit("tray-toggle", ());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _ = tray_builder.build(app)?;

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load_all_data,
            save_setting,
            run_daily_rollover,
            upsert_event,
            delete_event,
            upsert_todo,
            delete_todo,
            upsert_project,
            delete_project,
            reorder_projects,
            add_project_update,
            edit_project_update,
            delete_project_update,
            upsert_memo,
            delete_memo,
            upsert_quick_item,
            delete_quick_item,
            reorder_quick_items,
            import_holidays_json,
            save_attachment,
            read_attachment_data_url,
            export_backup,
            import_backup,
            export_text_file,
            open_data_folder,
            open_external_url,
            launch_quick_target,
            set_window_mode,
            set_always_on_top,
            get_autostart_enabled,
            set_autostart_enabled,
            get_ai_config,
            save_ai_config,
            test_ai_connection,
            test_tavily_search,
            ai_chat,
        ])
        .run(tauri::generate_context!())
        .expect("error while running SideDesk");
}
