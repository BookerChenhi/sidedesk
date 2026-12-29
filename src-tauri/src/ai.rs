use std::fs;
use std::path::Path;
use std::time::{Duration, Instant};

use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiConfig {
    pub api_url: String,
    pub api_key: String,
    pub model: String,
    pub tavily_api_key: String,
    pub supports_vision: bool,
    pub enable_web_search: bool,
    pub enable_local_query: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiTestResult {
    pub ok: bool,
    pub latency_ms: u128,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebSearchSource {
    pub title: String,
    pub url: String,
    pub snippet: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiChatHistoryItem {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiChatRequest {
    pub prompt: String,
    pub images: Vec<String>, // data:image/...;base64,...
    pub history: Vec<AiChatHistoryItem>,
    pub local_context: String,
    pub use_web_search: bool,
    pub today_date: String,
    pub weekday: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiChatResponse {
    pub raw_content: String,
    pub used_web_search: bool,
    pub web_search_provider: String, // "tavily" | "duckduckgo" | ""
    pub web_search_error: Option<String>,
    pub sources: Vec<WebSearchSource>,
}

/// API keys are stored in dedicated local secret files excluded from ZIP backups, logs, and chat history.
pub fn read_secret_file(data_dir: &Path, filename: &str) -> String {
    fs::read_to_string(data_dir.join(filename))
        .unwrap_or_default()
        .trim()
        .to_string()
}

pub fn write_secret_file(data_dir: &Path, filename: &str, key: &str) -> Result<(), String> {
    fs::create_dir_all(data_dir).map_err(|e| e.to_string())?;
    let trimmed = key.trim();
    let path = data_dir.join(filename);
    if trimmed.is_empty() {
        if path.exists() {
            let _ = fs::remove_file(path);
        }
    } else {
        fs::write(path, trimmed).map_err(|e| format!("保存密钥失败: {e}"))?;
    }
    Ok(())
}

pub fn read_api_key(data_dir: &Path) -> String {
    read_secret_file(data_dir, "ai_secret.key")
}

pub fn write_api_key(data_dir: &Path, key: &str) -> Result<(), String> {
    write_secret_file(data_dir, "ai_secret.key", key)
}

pub fn read_tavily_key(data_dir: &Path) -> String {
    read_secret_file(data_dir, "tavily_secret.key")
}

pub fn write_tavily_key(data_dir: &Path, key: &str) -> Result<(), String> {
    write_secret_file(data_dir, "tavily_secret.key", key)
}

fn build_endpoint(base: &str) -> Result<String, String> {
    let trimmed = base.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err("请先在 AI 设置中填写 API 地址".into());
    }
    if !trimmed.starts_with("http://") && !trimmed.starts_with("https://") {
        return Err("API 地址格式不正确，请以 https:// 或 http:// 开头".into());
    }
    if trimmed.ends_with("/chat/completions") {
        Ok(trimmed.to_string())
    } else {
        Ok(format!("{}/chat/completions", trimmed))
    }
}

fn build_http_client(timeout_secs: u64) -> Result<Client, String> {
    Client::builder()
        .timeout(Duration::from_secs(timeout_secs))
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) SideDesk/1.2")
        .build()
        .map_err(|e| format!("初始化网络客户端失败: {e}"))
}

pub async fn test_connection(config: &AiConfig) -> AiTestResult {
    let start = Instant::now();
    let endpoint = match build_endpoint(&config.api_url) {
        Ok(e) => e,
        Err(msg) => {
            return AiTestResult {
                ok: false,
                latency_ms: 0,
                message: msg,
            }
        }
    };
    if config.api_key.trim().is_empty() {
        return AiTestResult {
            ok: false,
            latency_ms: 0,
            message: "请先填写模型 API Key".into(),
        };
    }
    if config.model.trim().is_empty() {
        return AiTestResult {
            ok: false,
            latency_ms: 0,
            message: "请先填写模型名称".into(),
        };
    }

    let client = match build_http_client(20) {
        Ok(c) => c,
        Err(msg) => {
            return AiTestResult {
                ok: false,
                latency_ms: 0,
                message: msg,
            }
        }
    };

    let body = json!({
        "model": config.model.trim(),
        "messages": [
            { "role": "user", "content": "请回复 OK" }
        ],
        "max_tokens": 12,
        "temperature": 0
    });

    match client
        .post(&endpoint)
        .bearer_auth(config.api_key.trim())
        .json(&body)
        .send()
        .await
    {
        Ok(resp) => {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            let latency_ms = start.elapsed().as_millis();
            if status.is_success() {
                AiTestResult {
                    ok: true,
                    latency_ms,
                    message: format!("模型连接成功（耗时 {} ms）", latency_ms),
                }
            } else if status.as_u16() == 401 || status.as_u16() == 403 {
                AiTestResult {
                    ok: false,
                    latency_ms,
                    message: format!("API Key 无效或无权限（HTTP {}）", status.as_u16()),
                }
            } else if status.as_u16() == 404 {
                AiTestResult {
                    ok: false,
                    latency_ms,
                    message: "API 地址或模型名称不存在（HTTP 404）".into(),
                }
            } else {
                let brief: String = text.chars().take(180).collect();
                AiTestResult {
                    ok: false,
                    latency_ms,
                    message: format!("请求失败（HTTP {}）：{}", status.as_u16(), brief),
                }
            }
        }
        Err(e) => {
            let latency_ms = start.elapsed().as_millis();
            let msg = if e.is_timeout() {
                "连接超时，请检查网络或 API 地址".into()
            } else {
                format!("网络连接失败：{}", e)
            };
            AiTestResult {
                ok: false,
                latency_ms,
                message: msg,
            }
        }
    }
}

/// Calls Tavily Search API with search_depth strictly fixed to "basic" (1 credit/call, never auto_parameters).
pub async fn run_tavily_search(
    tavily_key: &str,
    query: &str,
    max_results: usize,
) -> Result<Vec<WebSearchSource>, String> {
    let key = tavily_key.trim();
    if key.is_empty() {
        return Err("未配置 Tavily API Key".into());
    }
    let client = build_http_client(20)?;
    let body = json!({
        "query": query.trim(),
        "search_depth": "basic",
        "max_results": max_results
    });

    let resp = client
        .post("https://api.tavily.com/search")
        .bearer_auth(key)
        .json(&body)
        .send()
        .await
        .map_err(|e| {
            if e.is_timeout() {
                "Tavily 搜索请求超时".to_string()
            } else {
                format!("Tavily 网络连接失败: {e}")
            }
        })?;

    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        if status.as_u16() == 401 || status.as_u16() == 403 {
            return Err("Tavily API Key 无效或额度已用尽".into());
        }
        let brief: String = text.chars().take(180).collect();
        return Err(format!("Tavily 搜索失败（HTTP {}）：{}", status.as_u16(), brief));
    }

    let data: Value =
        serde_json::from_str(&text).map_err(|e| format!("解析 Tavily 返回数据失败: {e}"))?;
    let mut results = Vec::new();
    if let Some(arr) = data.get("results").and_then(|v| v.as_array()) {
        for item in arr.iter().take(max_results) {
            let title = item.get("title").and_then(|v| v.as_str()).unwrap_or("").trim();
            let url = item.get("url").and_then(|v| v.as_str()).unwrap_or("").trim();
            let content = item.get("content").and_then(|v| v.as_str()).unwrap_or("").trim();
            if !url.is_empty() {
                results.push(WebSearchSource {
                    title: if title.is_empty() { url.to_string() } else { title.to_string() },
                    url: url.to_string(),
                    snippet: content.chars().take(500).collect(),
                });
            }
        }
    }
    Ok(results)
}

pub async fn test_tavily_connection(tavily_key: &str) -> AiTestResult {
    let start = Instant::now();
    if tavily_key.trim().is_empty() {
        return AiTestResult {
            ok: false,
            latency_ms: 0,
            message: "请先填写 Tavily API Key".into(),
        };
    }
    match run_tavily_search(tavily_key, "2026 中国法定节假日", 2).await {
        Ok(list) => AiTestResult {
            ok: true,
            latency_ms: start.elapsed().as_millis(),
            message: format!(
                "Tavily 搜索测试成功，返回 {} 条结果（耗时 {} ms，已锁定 basic 模式）",
                list.len(),
                start.elapsed().as_millis()
            ),
        },
        Err(err) => AiTestResult {
            ok: false,
            latency_ms: start.elapsed().as_millis(),
            message: err,
        },
    }
}

fn strip_html_tags(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut in_tag = false;
    for ch in input.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out.replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&nbsp;", " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn extract_attr(tag: &str, attr: &str) -> Option<String> {
    let needle = format!("{}=\"", attr);
    let idx = tag.find(&needle)?;
    let rest = &tag[idx + needle.len()..];
    let end = rest.find('"')?;
    Some(rest[..end].to_string())
}

fn decode_ddg_href(raw: &str) -> String {
    if let Some(pos) = raw.find("uddg=") {
        let rest = &raw[pos + 5..];
        let encoded = rest.split('&').next().unwrap_or(rest);
        if let Ok(decoded) = urlencoding::decode(encoded) {
            return decoded.into_owned();
        }
    }
    if raw.starts_with("//") {
        format!("https:{}", raw)
    } else {
        raw.to_string()
    }
}

pub async fn run_duckduckgo_fallback(query: &str) -> Result<Vec<WebSearchSource>, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok(vec![]);
    }
    let client = build_http_client(12)?;
    let encoded = urlencoding::encode(trimmed);
    let url = format!("https://html.duckduckgo.com/html/?q={}", encoded);

    let resp = client
        .get(&url)
        .header("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.8")
        .send()
        .await
        .map_err(|e| {
            if e.is_timeout() {
                "内置联网搜索超时（建议填写 Tavily API Key 获得更快更稳定的搜索）".to_string()
            } else {
                format!("内置联网搜索失败: {e}")
            }
        })?;

    if !resp.status().is_success() {
        return Err(format!("联网搜索引擎返回 HTTP {}", resp.status().as_u16()));
    }

    let html = resp.text().await.map_err(|e| format!("读取搜索结果失败: {e}"))?;
    let mut results = Vec::new();

    for chunk in html.split("result__a").skip(1) {
        if results.len() >= 5 {
            break;
        }
        let open_end = match chunk.find('>') {
            Some(i) => i,
            None => continue,
        };
        let attrs = &chunk[..open_end];
        let href_raw = match extract_attr(attrs, "href") {
            Some(h) => h,
            None => continue,
        };
        let after_open = &chunk[open_end + 1..];
        let close_a = match after_open.find("</a>") {
            Some(i) => i,
            None => continue,
        };
        let title = strip_html_tags(&after_open[..close_a]);
        if title.is_empty() {
            continue;
        }

        let mut snippet = String::new();
        if let Some(snip_idx) = after_open.find("result__snippet") {
            let snip_part = &after_open[snip_idx..];
            if let Some(s_open) = snip_part.find('>') {
                let s_body = &snip_part[s_open + 1..];
                let s_end = s_body
                    .find("</a>")
                    .or_else(|| s_body.find("</div>"))
                    .unwrap_or_else(|| s_body.len().min(360));
                snippet = strip_html_tags(&s_body[..s_end]);
            }
        }

        let final_url = decode_ddg_href(&href_raw);
        if final_url.starts_with("http://") || final_url.starts_with("https://") {
            results.push(WebSearchSource {
                title,
                url: final_url,
                snippet,
            });
        }
    }

    Ok(results)
}

pub async fn send_ai_chat(config: &AiConfig, req: &AiChatRequest) -> Result<AiChatResponse, String> {
    let endpoint = build_endpoint(&config.api_url)?;
    if config.api_key.trim().is_empty() {
        return Err("请先在右上角「API 设置」中配置模型 API Key".into());
    }
    if config.model.trim().is_empty() {
        return Err("请先在右上角「API 设置」中填写模型名称".into());
    }
    if !req.images.is_empty() && !config.supports_vision {
        return Err("当前模型未开启「支持图片识别」，请在 API 设置中更换支持视觉能力的模型并开启图片识别，或改为粘贴文字。".into());
    }

    // Step 1: Optional web search (Prefer Tavily basic if configured; gracefully degrade on any error)
    let mut sources: Vec<WebSearchSource> = Vec::new();
    let mut used_web_search = false;
    let mut web_search_provider = String::new();
    let mut web_search_error: Option<String> = None;

    if req.use_web_search && !req.prompt.trim().is_empty() {
        if !config.tavily_api_key.trim().is_empty() {
            match run_tavily_search(&config.tavily_api_key, &req.prompt, 5).await {
                Ok(found) if !found.is_empty() => {
                    used_web_search = true;
                    web_search_provider = "tavily".to_string();
                    sources = found;
                }
                Ok(_) => {
                    web_search_error = Some("Tavily 未搜到相关公开网页，已自动退回模型直接回答。".into());
                }
                Err(err) => {
                    web_search_error = Some(format!("{}（已自动退回模型直接回答）", err));
                }
            }
        } else {
            match run_duckduckgo_fallback(&req.prompt).await {
                Ok(found) if !found.is_empty() => {
                    used_web_search = true;
                    web_search_provider = "duckduckgo".to_string();
                    sources = found;
                }
                Ok(_) => {
                    web_search_error = Some("内置搜索未匹配到网页结果（建议在 API 设置填入 Tavily Key 获得更稳定搜索），已退回模型直接回答。".into());
                }
                Err(err) => {
                    web_search_error = Some(format!("{}（已退回模型直接回答）", err));
                }
            }
        }
    }

    let system_prompt = format!(
        r##"你是 SideDesk 桌面办公工具的内置 AI 助手。今天是 {today}（{weekday}）。

你的核心职责：
1. 识别用户粘贴的聊天记录、截图或直接指令中的日程、待办、项目、项目更新、项目信息、总结&备注、快捷入口、软件设置。
2. 回答用户关于当前工具本地数据的查询（只基于下面提供的本地数据，严禁编造不存在的日程、待办、项目或周别）。
3. 如果提供了联网搜索资料，请根据搜到的内容回答并标明 [1][2] 引用编号；资料里没有的直说不知道；清晰区分「事实来源摘要」与「AI 整理总结」。
4. 绝不绕过用户确认直接修改数据——所有新增、修改、删除必须生成结构化的操作计划供用户预览确认。

【输出格式要求】
请始终输出一个合法的 JSON 对象（可直接输出 JSON 或用 ```json ... ``` 包裹）：
{{
  "answer": "给用户的清晰中文回复（引用联网资料时标 [1][2]）",
  "factSummary": "若使用了联网查询，在此简述查到的客观事实；否则留空字符串",
  "clarification": "若操作对象不唯一或缺少必要信息（如多个同名会议），在此写出需要用户确认的问题；否则留空字符串",
  "operations": [
    {{
      "action": "create" | "update" | "delete",
      "module": "event" | "todo" | "project" | "project_update" | "project_info" | "project_summary" | "quick" | "setting" | "memo",
      "targetId": "修改或删除时填写本地数据中对应的真实 id；新增项目更新/项目信息/总结备注时填写对应 projectId；新建留空",
      "targetName": "操作对象简短名称",
      "beforeSummary": "修改或删除前的完整原内容摘要（新增时留空）",
      "afterSummary": "新增或修改后的完整内容摘要（删除时留空）",
      "impactScope": "简述影响范围",
      "needsStrongConfirm": true 或 false（删除操作、修改已有重要内容时为 true）,
      "payload": {{
        // 根据 module 提供对应字段：
        // event: {{ "title": "", "date": "YYYY-MM-DD", "startTime": "HH:MM", "endTime": "HH:MM", "location": "", "notes": "", "repeatRule": "none|daily|weekly|monthly|yearly", "done": false }}
        // todo: {{ "title": "", "isToday": true, "done": false, "important": false, "dueDate": "YYYY-MM-DD或空", "notes": "" }}
        // project: {{ "name": "", "status": "进行中|已完成|已暂停", "deadline": "YYYY-MM-DD或空", "pinned": false, "accent": "#2D8894" }}
        // project_update: {{ "projectId": "", "projectName": "", "updateId": "修改/删除某条更新时填", "content": "", "deadlineChange": "YYYY-MM-DD或空", "createdAt": "可选自定义时间 YYYY-MM-DD HH:MM，不改留空" }}
        // project_info / project_summary: {{ "projectId": "", "projectName": "", "mode": "append|replace|remove_text", "content": "" }}
        // quick: {{ "name": "", "category": "软件|文件夹|网址|命令/常用语", "target": "路径/网址/支持多行文本", "badge": "", "colorId": "blue|green|teal|purple|amber|rose" }}
        // setting: {{ "themeId": "paper|sage|mist|apricot|lilac|charcoal", "alwaysOnTop": true, "clickOutsideCollapse": true, "week1AnchorYear": "2026", "week1AnchorDate": "YYYY-MM-DD" }}
        // memo: {{ "title": "", "content": "" }}
      }}
    }}
  ]
}}

如果用户只是普通提问、查询信息，请让 "operations": []。
日期请一律换算为具体 YYYY-MM-DD（参考今天是 {today}）。"##,
        today = req.today_date,
        weekday = req.weekday
    );

    let mut messages: Vec<Value> = vec![json!({ "role": "system", "content": system_prompt })];

    if !req.local_context.trim().is_empty() {
        messages.push(json!({
            "role": "system",
            "content": format!("【当前工具内的本地数据快照（仅作查询与匹配 ID 使用，禁止编造）】\n{}", req.local_context)
        }));
    }

    if !sources.is_empty() {
        let web_text = sources
            .iter()
            .enumerate()
            .map(|(i, s)| format!("[{}] {}\n{}\n{}", i + 1, s.title, s.url, s.snippet))
            .collect::<Vec<_>>()
            .join("\n\n");
        messages.push(json!({
            "role": "system",
            "content": format!(
                "【联网搜索资料（来源：{}），请根据下面搜到的资料回答问题，引用时标 [1][2] 编号，资料里没有的直说不知道】\n\n{}",
                if web_search_provider == "tavily" { "Tavily" } else { "公开搜索" },
                web_text
            )
        }));
    }

    for h in req.history.iter().rev().take(6).rev() {
        messages.push(json!({
            "role": h.role,
            "content": h.content
        }));
    }

    if req.images.is_empty() {
        messages.push(json!({
            "role": "user",
            "content": req.prompt
        }));
    } else {
        let mut parts: Vec<Value> = vec![json!({
            "type": "text",
            "text": if req.prompt.trim().is_empty() {
                "请识别这些图片中的日程、待办、项目更新或其他关键信息，并按要求生成操作预览。"
            } else {
                req.prompt.as_str()
            }
        })];
        for img in &req.images {
            parts.push(json!({
                "type": "image_url",
                "image_url": { "url": img }
            }));
        }
        messages.push(json!({
            "role": "user",
            "content": parts
        }));
    }

    let client = build_http_client(90)?;
    let body = json!({
        "model": config.model.trim(),
        "messages": messages,
        "temperature": 0.2
    });

    let resp = client
        .post(&endpoint)
        .bearer_auth(config.api_key.trim())
        .json(&body)
        .send()
        .await
        .map_err(|e| {
            if e.is_timeout() {
                "AI 请求超时（90秒），请稍后重试或精简输入内容".to_string()
            } else {
                format!("网络连接失败：{}", e)
            }
        })?;

    let status = resp.status();
    let resp_text = resp.text().await.unwrap_or_default();

    if !status.is_success() {
        if status.as_u16() == 401 || status.as_u16() == 403 {
            return Err(format!("API Key 无效或无权限（HTTP {}）", status.as_u16()));
        }
        if status.as_u16() == 404 {
            return Err("API 地址或模型名称不正确（HTTP 404）".into());
        }
        let lower = resp_text.to_lowercase();
        if !req.images.is_empty()
            && (lower.contains("image") || lower.contains("vision") || lower.contains("multimodal"))
        {
            return Err("当前模型似乎不支持图片识别，请在 API 设置中更换支持视觉的模型，或改为粘贴文字。".into());
        }
        let brief: String = resp_text.chars().take(240).collect();
        return Err(format!("AI 接口返回错误（HTTP {}）：{}", status.as_u16(), brief));
    }

    let parsed: Value = serde_json::from_str(&resp_text)
        .map_err(|e| format!("AI 接口返回了非 JSON 响应：{}", e))?;

    let content = parsed
        .pointer("/choices/0/message/content")
        .and_then(|v| {
            if let Some(s) = v.as_str() {
                Some(s.to_string())
            } else if let Some(arr) = v.as_array() {
                let joined = arr
                    .iter()
                    .filter_map(|p| p.get("text").and_then(|t| t.as_str()))
                    .collect::<Vec<_>>()
                    .join("\n");
                if joined.is_empty() { None } else { Some(joined) }
            } else {
                None
            }
        })
        .ok_or_else(|| "AI 返回内容为空或格式不受支持".to_string())?;

    Ok(AiChatResponse {
        raw_content: content,
        used_web_search,
        web_search_provider,
        web_search_error,
        sources,
    })
}
