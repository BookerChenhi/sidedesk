use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use base64::Engine;
use chrono::Local;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use uuid::Uuid;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::holidays::{builtin_holidays, HolidayItem};

pub struct DbState {
    pub data_dir: PathBuf,
    pub conn: Mutex<Connection>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarEvent {
    pub id: String,
    pub title: String,
    pub date: String,
    pub start_time: String,
    pub end_time: String,
    pub location: String,
    pub notes_html: String,
    pub repeat_rule: String, // "none" | "daily" | "workdays" | "weekly" | "weekly:1,3,5" | "biweekly" | "monthly" | "yearly"
    #[serde(default)]
    pub project_id: String,
    pub done: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TodoItem {
    pub id: String,
    pub title: String,
    pub is_today: bool,
    pub done: bool,
    pub important: bool,
    pub due_date: String,
    pub rolled_over: bool,
    pub today_date: String,
    pub notes_html: String,
    #[serde(default)]
    pub project_id: String,
    pub created_at: String,
    pub completed_at: Option<String>,
    pub sort_order: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectUpdate {
    pub id: String,
    pub project_id: String,
    pub content: String,
    pub deadline_change: String,
    pub images_json: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectItem {
    pub id: String,
    pub name: String,
    pub status: String, // "进行中" | "已完成" | "已暂停"
    pub pinned: bool,
    pub accent: String,
    pub deadline: String,
    pub info_html: String,
    pub summary_html: String,
    pub created_at: String,
    pub updated_at: String,
    pub sort_order: i64,
    pub updates: Vec<ProjectUpdate>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoItem {
    pub id: String,
    pub title: String,
    pub content_html: String,
    pub pinned: bool,
    pub accent: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickItem {
    pub id: String,
    pub name: String,
    pub category: String, // "软件" | "文件夹" | "网址" | "命令/常用语"
    pub target: String,
    pub badge: String,
    pub color_id: String,
    pub shortcut: String,
    pub sort_order: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSnapshot {
    pub data_dir: String,
    pub settings: HashMap<String, String>,
    pub events: Vec<CalendarEvent>,
    pub todos: Vec<TodoItem>,
    pub projects: Vec<ProjectItem>,
    pub memos: Vec<MemoItem>,
    pub quick_items: Vec<QuickItem>,
    pub holidays: Vec<HolidayItem>,
}

pub fn now_str() -> String {
    Local::now().format("%Y-%m-%d %H:%M").to_string()
}

pub fn today_str() -> String {
    Local::now().format("%Y-%m-%d").to_string()
}

pub fn resolve_data_dir(default_app_data: PathBuf) -> PathBuf {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            if dir.join("portable.flag").exists() || dir.join("data").is_dir() {
                return dir.join("data");
            }
        }
    }
    default_app_data
}

pub fn open_and_init(data_dir: &Path) -> Result<Connection, String> {
    fs::create_dir_all(data_dir).map_err(|e| e.to_string())?;
    fs::create_dir_all(data_dir.join("attachments")).map_err(|e| e.to_string())?;

    let db_path = data_dir.join("sidedesk.db");
    let conn = Connection::open(&db_path).map_err(|e| e.to_string())?;
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA foreign_keys = ON;
         PRAGMA synchronous = NORMAL;

         CREATE TABLE IF NOT EXISTS kv_settings (
             key TEXT PRIMARY KEY,
             value TEXT NOT NULL
         );

         CREATE TABLE IF NOT EXISTS events (
             id TEXT PRIMARY KEY,
             title TEXT NOT NULL,
             date TEXT NOT NULL,
             start_time TEXT NOT NULL DEFAULT '09:00',
             end_time TEXT NOT NULL DEFAULT '10:00',
             location TEXT NOT NULL DEFAULT '',
             notes_html TEXT NOT NULL DEFAULT '',
             repeat_rule TEXT NOT NULL DEFAULT 'none',
             project_id TEXT NOT NULL DEFAULT '',
             done INTEGER NOT NULL DEFAULT 0,
             created_at TEXT NOT NULL,
             updated_at TEXT NOT NULL
         );

         CREATE TABLE IF NOT EXISTS todos (
             id TEXT PRIMARY KEY,
             title TEXT NOT NULL,
             is_today INTEGER NOT NULL DEFAULT 1,
             done INTEGER NOT NULL DEFAULT 0,
             important INTEGER NOT NULL DEFAULT 0,
             due_date TEXT NOT NULL DEFAULT '',
             rolled_over INTEGER NOT NULL DEFAULT 0,
             today_date TEXT NOT NULL DEFAULT '',
             notes_html TEXT NOT NULL DEFAULT '',
             project_id TEXT NOT NULL DEFAULT '',
             created_at TEXT NOT NULL,
             completed_at TEXT,
             sort_order INTEGER NOT NULL DEFAULT 0
         );

         CREATE TABLE IF NOT EXISTS projects (
             id TEXT PRIMARY KEY,
             name TEXT NOT NULL,
             status TEXT NOT NULL DEFAULT '进行中',
             pinned INTEGER NOT NULL DEFAULT 0,
             accent TEXT NOT NULL DEFAULT '#2D8894',
             deadline TEXT NOT NULL DEFAULT '',
             info_html TEXT NOT NULL DEFAULT '',
             summary_html TEXT NOT NULL DEFAULT '',
             created_at TEXT NOT NULL,
             updated_at TEXT NOT NULL,
             sort_order INTEGER NOT NULL DEFAULT 0
         );

         CREATE TABLE IF NOT EXISTS project_updates (
             id TEXT PRIMARY KEY,
             project_id TEXT NOT NULL,
             content TEXT NOT NULL,
             deadline_change TEXT NOT NULL DEFAULT '',
             images_json TEXT NOT NULL DEFAULT '[]',
             created_at TEXT NOT NULL,
             updated_at TEXT NOT NULL,
             FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE
         );

         CREATE TABLE IF NOT EXISTS memos (
             id TEXT PRIMARY KEY,
             title TEXT NOT NULL,
             content_html TEXT NOT NULL DEFAULT '',
             pinned INTEGER NOT NULL DEFAULT 0,
             accent TEXT NOT NULL DEFAULT '#7561AC',
             created_at TEXT NOT NULL,
             updated_at TEXT NOT NULL
         );

         CREATE TABLE IF NOT EXISTS quick_items (
             id TEXT PRIMARY KEY,
             name TEXT NOT NULL,
             category TEXT NOT NULL DEFAULT '软件',
             target TEXT NOT NULL,
             badge TEXT NOT NULL DEFAULT '',
             color_id TEXT NOT NULL DEFAULT 'amber',
             shortcut TEXT NOT NULL DEFAULT '',
             sort_order INTEGER NOT NULL DEFAULT 0
         );

         CREATE TABLE IF NOT EXISTS holidays (
             date TEXT PRIMARY KEY,
             kind TEXT NOT NULL,
             name TEXT NOT NULL,
             full_name TEXT NOT NULL
         );",
    )
    .map_err(|e| e.to_string())?;

    // Idempotent migrations for older SideDesk databases
    let _ = conn.execute(
        "ALTER TABLE project_updates ADD COLUMN images_json TEXT NOT NULL DEFAULT '[]'",
        [],
    );
    let _ = conn.execute(
        "ALTER TABLE events ADD COLUMN project_id TEXT NOT NULL DEFAULT ''",
        [],
    );
    let _ = conn.execute(
        "ALTER TABLE todos ADD COLUMN project_id TEXT NOT NULL DEFAULT ''",
        [],
    );
    let _ = conn.execute(
        "INSERT OR IGNORE INTO kv_settings(key, value) VALUES ('clickOutsideCollapse', 'true')",
        [],
    );

    seed_defaults_if_needed(&conn)?;
    Ok(conn)
}

fn seed_defaults_if_needed(conn: &Connection) -> Result<(), String> {
    // Seed built-in holidays if empty
    let hol_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM holidays", [], |r| r.get(0))
        .unwrap_or(0);
    if hol_count == 0 {
        let mut stmt = conn
            .prepare("INSERT OR IGNORE INTO holidays(date, kind, name, full_name) VALUES (?1, ?2, ?3, ?4)")
            .map_err(|e| e.to_string())?;
        for h in builtin_holidays() {
            let _ = stmt.execute(params![h.date, h.kind, h.name, h.full_name]);
        }
    }

    // Seed default settings once
    let seeded: Option<String> = conn
        .query_row("SELECT value FROM kv_settings WHERE key='initialized_v1'", [], |r| r.get(0))
        .ok();
    if seeded.is_none() {
        let defaults = [
            ("initialized_v1", "true"),
            ("themeId", "paper"),
            ("customBgHex", "#F0F4F2"),
            ("alwaysOnTop", "true"),
            ("autoHideEnabled", "false"),
            ("autoRollover", "true"),
            ("wideMode", "false"),
            ("panelWidth", "540"),
            ("activeModule", "todo"),
            ("dockYRatio", "0.5"),
        ];
        for (k, v) in defaults {
            let _ = conn.execute(
                "INSERT OR IGNORE INTO kv_settings(key, value) VALUES (?1, ?2)",
                params![k, v],
            );
        }

        // Friendly initial quick-launcher starter items (fully editable & deletable by user!)
        let starters = [
            ("q_starter_1", "桌面文件夹", "文件夹", "%USERPROFILE%\\Desktop", "桌面", "amber", 0),
            ("q_starter_2", "下载目录", "文件夹", "%USERPROFILE%\\Downloads", "下载", "blue", 1),
            ("q_starter_3", "记事本", "软件", "notepad.exe", "笔记", "green", 2),
            ("q_starter_4", "计算器", "软件", "calc.exe", "计算", "teal", 3),
            ("q_starter_5", "示例常用语（可删改）", "命令/常用语", "您好，相关资料已整理完毕，请查收。", "复制", "purple", 4),
        ];
        for (id, name, cat, target, badge, cid, order) in starters {
            let _ = conn.execute(
                "INSERT OR IGNORE INTO quick_items(id, name, category, target, badge, color_id, shortcut, sort_order)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, '', ?7)",
                params![id, name, cat, target, badge, cid, order],
            );
        }
    }
    Ok(())
}

pub fn run_rollover_internal(conn: &Connection, today: &str) -> Result<usize, String> {
    let enabled: String = conn
        .query_row("SELECT value FROM kv_settings WHERE key='autoRollover'", [], |r| r.get(0))
        .unwrap_or_else(|_| "true".to_string());
    if enabled != "true" {
        return Ok(0);
    }
    let changed = conn
        .execute(
            "UPDATE todos
             SET rolled_over = 1, today_date = ?1
             WHERE is_today = 1 AND done = 0 AND today_date != '' AND today_date < ?1",
            params![today],
        )
        .map_err(|e| e.to_string())?;
    Ok(changed)
}

pub fn load_snapshot(conn: &Connection, data_dir: &Path) -> Result<AppSnapshot, String> {
    let today = today_str();
    let _ = run_rollover_internal(conn, &today);

    let mut settings = HashMap::new();
    {
        let mut stmt = conn.prepare("SELECT key, value FROM kv_settings").map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(|e| e.to_string())?;
        for r in rows.flatten() {
            settings.insert(r.0, r.1);
        }
    }

    let mut events = Vec::new();
    {
        let mut stmt = conn
            .prepare("SELECT id, title, date, start_time, end_time, location, notes_html, repeat_rule, project_id, done, created_at, updated_at FROM events ORDER BY date ASC, start_time ASC")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(CalendarEvent {
                    id: r.get(0)?,
                    title: r.get(1)?,
                    date: r.get(2)?,
                    start_time: r.get(3)?,
                    end_time: r.get(4)?,
                    location: r.get(5)?,
                    notes_html: r.get(6)?,
                    repeat_rule: r.get(7)?,
                    project_id: r.get(8)?,
                    done: r.get::<_, i64>(9)? != 0,
                    created_at: r.get(10)?,
                    updated_at: r.get(11)?,
                })
            })
            .map_err(|e| e.to_string())?;
        for r in rows.flatten() {
            events.push(r);
        }
    }

    let mut todos = Vec::new();
    {
        let mut stmt = conn
            .prepare("SELECT id, title, is_today, done, important, due_date, rolled_over, today_date, notes_html, project_id, created_at, completed_at, sort_order FROM todos ORDER BY done ASC, important DESC, sort_order ASC, created_at DESC")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(TodoItem {
                    id: r.get(0)?,
                    title: r.get(1)?,
                    is_today: r.get::<_, i64>(2)? != 0,
                    done: r.get::<_, i64>(3)? != 0,
                    important: r.get::<_, i64>(4)? != 0,
                    due_date: r.get(5)?,
                    rolled_over: r.get::<_, i64>(6)? != 0,
                    today_date: r.get(7)?,
                    notes_html: r.get(8)?,
                    project_id: r.get(9)?,
                    created_at: r.get(10)?,
                    completed_at: r.get(11)?,
                    sort_order: r.get(12)?,
                })
            })
            .map_err(|e| e.to_string())?;
        for r in rows.flatten() {
            todos.push(r);
        }
    }

    let mut updates_by_proj: HashMap<String, Vec<ProjectUpdate>> = HashMap::new();
    {
        let mut stmt = conn
            .prepare("SELECT id, project_id, content, deadline_change, images_json, created_at, updated_at FROM project_updates ORDER BY created_at DESC")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(ProjectUpdate {
                    id: r.get(0)?,
                    project_id: r.get(1)?,
                    content: r.get(2)?,
                    deadline_change: r.get(3)?,
                    images_json: r.get(4)?,
                    created_at: r.get(5)?,
                    updated_at: r.get(6)?,
                })
            })
            .map_err(|e| e.to_string())?;
        for r in rows.flatten() {
            updates_by_proj.entry(r.project_id.clone()).or_default().push(r);
        }
    }

    let mut projects = Vec::new();
    {
        let mut stmt = conn
            .prepare("SELECT id, name, status, pinned, accent, deadline, info_html, summary_html, created_at, updated_at, sort_order FROM projects ORDER BY pinned DESC, sort_order ASC, updated_at DESC")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                let id: String = r.get(0)?;
                Ok(ProjectItem {
                    updates: Vec::new(),
                    id,
                    name: r.get(1)?,
                    status: r.get(2)?,
                    pinned: r.get::<_, i64>(3)? != 0,
                    accent: r.get(4)?,
                    deadline: r.get(5)?,
                    info_html: r.get(6)?,
                    summary_html: r.get(7)?,
                    created_at: r.get(8)?,
                    updated_at: r.get(9)?,
                    sort_order: r.get(10)?,
                })
            })
            .map_err(|e| e.to_string())?;
        for mut p in rows.flatten() {
            p.updates = updates_by_proj.remove(&p.id).unwrap_or_default();
            projects.push(p);
        }
    }

    let mut memos = Vec::new();
    {
        let mut stmt = conn
            .prepare("SELECT id, title, content_html, pinned, accent, created_at, updated_at FROM memos ORDER BY pinned DESC, updated_at DESC")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(MemoItem {
                    id: r.get(0)?,
                    title: r.get(1)?,
                    content_html: r.get(2)?,
                    pinned: r.get::<_, i64>(3)? != 0,
                    accent: r.get(4)?,
                    created_at: r.get(5)?,
                    updated_at: r.get(6)?,
                })
            })
            .map_err(|e| e.to_string())?;
        for r in rows.flatten() {
            memos.push(r);
        }
    }

    let mut quick_items = Vec::new();
    {
        let mut stmt = conn
            .prepare("SELECT id, name, category, target, badge, color_id, shortcut, sort_order FROM quick_items ORDER BY sort_order ASC, name ASC")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(QuickItem {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    category: r.get(2)?,
                    target: r.get(3)?,
                    badge: r.get(4)?,
                    color_id: r.get(5)?,
                    shortcut: r.get(6)?,
                    sort_order: r.get(7)?,
                })
            })
            .map_err(|e| e.to_string())?;
        for r in rows.flatten() {
            quick_items.push(r);
        }
    }

    let mut holidays = Vec::new();
    {
        let mut stmt = conn
            .prepare("SELECT date, kind, name, full_name FROM holidays ORDER BY date ASC")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(HolidayItem {
                    date: r.get(0)?,
                    kind: r.get(1)?,
                    name: r.get(2)?,
                    full_name: r.get(3)?,
                })
            })
            .map_err(|e| e.to_string())?;
        for r in rows.flatten() {
            holidays.push(r);
        }
    }

    Ok(AppSnapshot {
        data_dir: data_dir.to_string_lossy().to_string(),
        settings,
        events,
        todos,
        projects,
        memos,
        quick_items,
        holidays,
    })
}

pub fn save_attachment_file(data_dir: &Path, base64_data: &str, ext: &str) -> Result<String, String> {
    let clean_ext = ext
        .trim_start_matches('.')
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect::<String>()
        .to_lowercase();
    let final_ext = if clean_ext.is_empty() { "png".to_string() } else { clean_ext };

    let payload = match base64_data.split_once(",") {
        Some((_, b64)) => b64,
        None => base64_data,
    };
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(payload.trim())
        .map_err(|e| format!("图片解码失败: {e}"))?;

    let filename = format!("{}.{}", Uuid::new_v4(), final_ext);
    let attach_dir = data_dir.join("attachments");
    fs::create_dir_all(&attach_dir).map_err(|e| e.to_string())?;
    fs::write(attach_dir.join(&filename), bytes).map_err(|e| e.to_string())?;

    Ok(format!("attachments/{}", filename))
}

pub fn read_attachment_as_data_url(data_dir: &Path, rel_path: &str) -> Result<String, String> {
    let normalized = rel_path.replace('\\', "/");
    if normalized.contains("..") || !normalized.starts_with("attachments/") {
        return Err("非法附件路径".into());
    }
    let full = data_dir.join(&normalized);
    let bytes = fs::read(&full).map_err(|e| format!("无法读取图片: {e}"))?;
    let mime = match full.extension().and_then(|s| s.to_str()).unwrap_or("png").to_lowercase().as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        _ => "image/png",
    };
    let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
    Ok(format!("data:{};base64,{}", mime, b64))
}

pub fn export_zip_backup(state: &DbState, dest_path: &str) -> Result<String, String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    let _ = conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");

    let file = File::create(dest_path).map_err(|e| format!("创建备份文件失败: {e}"))?;
    let mut zip = ZipWriter::new(file);
    let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    // Add database
    let db_path = state.data_dir.join("sidedesk.db");
    let db_bytes = fs::read(&db_path).map_err(|e| format!("读取数据库失败: {e}"))?;
    zip.start_file("sidedesk.db", opts).map_err(|e| e.to_string())?;
    zip.write_all(&db_bytes).map_err(|e| e.to_string())?;

    // Add all attachment files
    let attach_dir = state.data_dir.join("attachments");
    if attach_dir.is_dir() {
        for entry in fs::read_dir(&attach_dir).map_err(|e| e.to_string())?.flatten() {
            let p = entry.path();
            if p.is_file() {
                if let Some(fname) = p.file_name().and_then(|n| n.to_str()) {
                    let data = fs::read(&p).map_err(|e| e.to_string())?;
                    zip.start_file(format!("attachments/{}", fname), opts)
                        .map_err(|e| e.to_string())?;
                    zip.write_all(&data).map_err(|e| e.to_string())?;
                }
            }
        }
    }

    zip.finish().map_err(|e| e.to_string())?;
    Ok(dest_path.to_string())
}

pub fn import_zip_backup(state: &DbState, src_path: &str) -> Result<(), String> {
    let file = File::open(src_path).map_err(|e| format!("打开备份包失败: {e}"))?;
    let mut archive = ZipArchive::new(file).map_err(|e| format!("无效的 ZIP 备份文件: {e}"))?;

    // Verify sidedesk.db exists before replacing anything
    let mut db_bytes = Vec::new();
    {
        let mut db_entry = archive
            .by_name("sidedesk.db")
            .map_err(|_| "备份包中缺少 sidedesk.db，无法恢复".to_string())?;
        db_entry.read_to_end(&mut db_bytes).map_err(|e| e.to_string())?;
    }

    let mut conn_guard = state.conn.lock().map_err(|e| e.to_string())?;
    let _ = conn_guard.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");

    // Temporarily open in-memory connection to release Windows file locks on sidedesk.db
    let mem = Connection::open_in_memory().map_err(|e| e.to_string())?;
    let old_conn = std::mem::replace(&mut *conn_guard, mem);
    drop(old_conn);

    let db_path = state.data_dir.join("sidedesk.db");
    let bak_path = state.data_dir.join("sidedesk.db.bak");
    if db_path.exists() {
        let _ = fs::copy(&db_path, &bak_path);
    }
    let _ = fs::remove_file(state.data_dir.join("sidedesk.db-wal"));
    let _ = fs::remove_file(state.data_dir.join("sidedesk.db-shm"));

    fs::write(&db_path, &db_bytes).map_err(|e| format!("写入数据库失败: {e}"))?;

    // Extract attachments
    let attach_dir = state.data_dir.join("attachments");
    fs::create_dir_all(&attach_dir).map_err(|e| e.to_string())?;
    for i in 0..archive.len() {
        if let Ok(mut item) = archive.by_index(i) {
            let name = item.name().replace('\\', "/");
            if name.starts_with("attachments/") && !name.contains("..") && !name.ends_with('/') {
                if let Some(fname) = Path::new(&name).file_name() {
                    let mut buf = Vec::new();
                    if item.read_to_end(&mut buf).is_ok() {
                        let _ = fs::write(attach_dir.join(fname), buf);
                    }
                }
            }
        }
    }

    let new_conn = open_and_init(&state.data_dir)?;
    *conn_guard = new_conn;
    Ok(())
}
