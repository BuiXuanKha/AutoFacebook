const DEFAULT_API_URL = "http://localhost:3847";
/** Token dev — trùng file `.env` ở thư mục gốc project */
const DEFAULT_API_TOKEN = "autofb-dev-token-change-in-production";

function todayVn() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });
}

function normalizeGroupName(name) {
  return (name || "").replace(/\s+/g, " ").trim().toLowerCase();
}

function parseFbUserId(raw) {
  const id = String(raw || "").trim();
  return /^\d{5,20}$/.test(id) ? id : null;
}

async function readFbUserIdFromCookies() {
  const bases = [
    "https://www.facebook.com/",
    "https://m.facebook.com/",
    "https://facebook.com/",
  ];
  const names = ["c_user", "i_user"];
  for (const url of bases) {
    for (const name of names) {
      try {
        const c = await chrome.cookies.get({ url, name });
        const id = parseFbUserId(c?.value);
        if (id) return id;
      } catch {
        /* ignore */
      }
    }
  }
  return null;
}

/** Cookie (nick đang đăng nhập) là nguồn đúng — không tin `document.cookie` còn sót nick cũ */
async function resolveFbUserId(message) {
  const fromCookie = await readFbUserIdFromCookies();
  if (fromCookie) return fromCookie;
  return parseFbUserId(message?.fb_user_id);
}

async function fetchGroupBlocks(apiUrl, apiToken, fbUserId) {
  if (!fbUserId) return [];
  try {
    const res = await fetch(
      `${apiUrl.replace(/\/$/, "")}/api/posting/group-blocks?fb_user_id=${encodeURIComponent(fbUserId)}`,
      { headers: { Authorization: `Bearer ${apiToken}` } }
    );
    const data = await res.json().catch(() => ({}));
    return res.ok ? data.items || [] : [];
  } catch {
    return [];
  }
}

async function getConfig() {
  const data = await chrome.storage.sync.get({
    apiUrl: DEFAULT_API_URL,
    apiToken: DEFAULT_API_TOKEN,
  });
  return {
    apiUrl: (data.apiUrl || DEFAULT_API_URL).trim(),
    apiToken: (data.apiToken || DEFAULT_API_TOKEN).trim(),
  };
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.sync.get({ apiToken: "", apiUrl: "" }, (data) => {
    const patch = {};
    if (!data.apiUrl) patch.apiUrl = DEFAULT_API_URL;
    if (!data.apiToken) patch.apiToken = DEFAULT_API_TOKEN;
    if (Object.keys(patch).length) chrome.storage.sync.set(patch);
  });
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === "GET_CONFIG") {
    getConfig().then((c) => sendResponse({ ok: true, config: c }));
    return true;
  }

  if (message.type === "TEST_API") {
    (async () => {
      const { apiUrl, apiToken } = await getConfig();
      try {
        const res = await fetch(`${apiUrl.replace(/\/$/, "")}/health`);
        const data = await res.json().catch(() => ({}));
        sendResponse({
          ok: res.ok,
          message: res.ok ? "API đang chạy" : data.error || res.statusText,
        });
      } catch (e) {
        sendResponse({
          ok: false,
          message: `Không kết nối được API — bật backend (port 3847)? ${e.message}`,
        });
      }
    })();
    return true;
  }

  if (message.type === "GET_POSTING_SESSION") {
    (async () => {
      const { apiUrl, apiToken } = await getConfig();
      try {
        const fbUserId = await resolveFbUserId(message);
        const activeRes = await fetch(`${apiUrl.replace(/\/$/, "")}/api/posting/active`, {
          headers: { Authorization: `Bearer ${apiToken}` },
        });
        const activeData = await activeRes.json().catch(() => ({}));
        const today = todayVn();
        let active = activeRes.ok ? activeData.active : null;
        const local = await chrome.storage.local.get(["activeCaptureId", "activeSessionDate"]);
        const localDay = String(local.activeSessionDate || "").slice(0, 10);

        if (!active?.capture_id && local.activeCaptureId && localDay === today) {
          active = {
            capture_id: local.activeCaptureId,
            session_date: local.activeSessionDate || today,
            _fromExtensionCache: true,
          };
        }
        if (!activeRes.ok && active?.capture_id) {
          // Popup đã chọn bài — joins vẫn gắn hangtag (API có thể lỗi token tạm thời)
          const fbUserIdEarly = await resolveFbUserId(message);
          if (!fbUserIdEarly) {
            sendResponse({
              ok: true,
              active,
              marks: [],
              fb_user_id: null,
              posting_date: today,
              posting_capture_id: active.capture_id,
              warn: activeData.error || "API lỗi — F5 hoặc kiểm tra token",
            });
            return;
          }
          const marksRes = await fetch(
            `${apiUrl.replace(/\/$/, "")}/api/posting/group-marks?capture_id=${active.capture_id}&date=${today}&fb_user_id=${encodeURIComponent(fbUserIdEarly)}`,
            { headers: { Authorization: `Bearer ${apiToken}` } }
          );
          const marksData = await marksRes.json().catch(() => ({ items: [] }));
          sendResponse({
            ok: true,
            active,
            marks: marksData.items || [],
            posting_date: today,
            posting_capture_id: active.capture_id,
            fb_user_id: fbUserIdEarly,
            warn: activeData.error || "API /active lỗi — dùng bài từ popup",
          });
          return;
        }
        if (!activeRes.ok) {
          sendResponse({ ok: false, error: activeData.error || activeRes.statusText });
          return;
        }
        if (!active?.capture_id) {
          const blocks = await fetchGroupBlocks(apiUrl, apiToken, fbUserId);
          sendResponse({ ok: true, active: null, marks: [], blocks, fb_user_id: fbUserId });
          return;
        }
        if (!fbUserId) {
          sendResponse({
            ok: true,
            active,
            marks: [],
            fb_user_id: null,
            posting_date: todayVn(),
            posting_capture_id: active.capture_id,
            warn: "Chưa đọc được nick Facebook — đăng nhập và F5",
          });
          return;
        }
        const marksRes = await fetch(
          `${apiUrl.replace(/\/$/, "")}/api/posting/group-marks?capture_id=${active.capture_id}&date=${today}&fb_user_id=${encodeURIComponent(fbUserId)}`,
          { headers: { Authorization: `Bearer ${apiToken}` } }
        );
        const marksData = await marksRes.json().catch(() => ({ items: [] }));
        const blocks = await fetchGroupBlocks(apiUrl, apiToken, fbUserId);
        sendResponse({
          ok: true,
          active,
          marks: marksData.items || [],
          blocks,
          posting_date: today,
          posting_capture_id: active.capture_id,
          fb_user_id: fbUserId,
        });
      } catch (e) {
        sendResponse({ ok: false, error: e.message });
      }
    })();
    return true;
  }

  if (message.type === "MARK_GROUPS_POSTED") {
    (async () => {
      const { apiUrl, apiToken } = await getConfig();
      const groups = Array.isArray(message.groups) ? message.groups : [];
      if (!groups.length) {
        sendResponse({ ok: false, error: "Không có nhóm để ghi" });
        return;
      }
      try {
        const fbUserId = await resolveFbUserId(message);
        if (!fbUserId) {
          sendResponse({ ok: false, error: "Chưa đọc được nick Facebook (cookie c_user)" });
          return;
        }
        let captureId = parseInt(message.capture_id, 10) || 0;
        if (!captureId) {
          const activeRes = await fetch(`${apiUrl.replace(/\/$/, "")}/api/posting/active`, {
            headers: { Authorization: `Bearer ${apiToken}` },
          });
          const activeData = await activeRes.json().catch(() => ({}));
          captureId = activeData.active?.capture_id;
        }
        if (!captureId) {
          sendResponse({ ok: false, error: "Chưa chọn bài đăng nhóm" });
          return;
        }
        const postedDate = (message.posted_date || todayVn()).slice(0, 10);
        let count = 0;
        let lastError = "";
        const base = apiUrl.replace(/\/$/, "");
        for (const g of groups) {
          let groupId = String(g.groupId || g.group_id || "").trim();
          const groupName = (g.groupName || g.group_name || "").trim() || null;
          if (!groupId && groupName) {
            groupId = `name:${normalizeGroupName(groupName)}`;
          }
          if (!groupId) continue;
          if (!/^\d{5,}$/.test(groupId) && !groupId.startsWith("name:")) continue;
          const res = await fetch(`${base}/api/posting/group-marks`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${apiToken}`,
            },
            body: JSON.stringify({
              capture_id: captureId,
              group_id: groupId,
              group_name: groupName,
              posted_date: postedDate,
              fb_user_id: fbUserId,
            }),
          });
          if (res.ok) count += 1;
          else {
            const data = await res.json().catch(() => ({}));
            lastError = data.error || res.statusText;
          }
        }
        await chrome.storage.local.set({
          activeCaptureId: captureId,
          activeSessionDate: todayVn(),
          lastFbUserId: fbUserId,
        });
        sendResponse({
          ok: count > 0,
          count,
          capture_id: captureId,
          fb_user_id: fbUserId,
          error: count ? undefined : lastError || "Không ghi được nhóm",
        });
      } catch (e) {
        sendResponse({ ok: false, error: e.message });
      }
    })();
    return true;
  }

  if (message.type === "MARK_GROUP_POSTED") {
    (async () => {
      const { apiUrl, apiToken } = await getConfig();
      try {
        const fbUserId = await resolveFbUserId(message);
        if (!fbUserId) {
          sendResponse({ ok: false, error: "Chưa đọc được nick Facebook (cookie c_user)" });
          return;
        }
        const activeRes = await fetch(`${apiUrl.replace(/\/$/, "")}/api/posting/active`, {
          headers: { Authorization: `Bearer ${apiToken}` },
        });
        const activeData = await activeRes.json().catch(() => ({}));
        const captureId = activeData.active?.capture_id;
        if (!captureId) {
          sendResponse({ ok: false, error: "Chưa chọn bài đăng nhóm" });
          return;
        }
        const res = await fetch(`${apiUrl.replace(/\/$/, "")}/api/posting/group-marks`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiToken}`,
          },
          body: JSON.stringify({
            capture_id: captureId,
            group_id: message.groupId,
            group_name: message.groupName,
            fb_user_id: fbUserId,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          sendResponse({ ok: false, error: data.error || res.statusText });
          return;
        }
        await chrome.storage.local.set({
          activeCaptureId: captureId,
          activeSessionDate: todayVn(),
          lastFbUserId: fbUserId,
        });
        sendResponse({ ok: true, fb_user_id: fbUserId });
      } catch (e) {
        sendResponse({ ok: false, error: e.message });
      }
    })();
    return true;
  }

  if (message.type === "MARK_GROUP_BLOCKED") {
    (async () => {
      const { apiUrl, apiToken } = await getConfig();
      try {
        const fbUserId = await resolveFbUserId(message);
        if (!fbUserId) {
          sendResponse({ ok: false, error: "Chưa đọc được nick Facebook (cookie c_user)" });
          return;
        }
        const groupId = String(message.groupId || message.group_id || "").trim();
        const groupIds = Array.isArray(message.groupIds) ? message.groupIds : [];
        if (!groupId && !groupIds.length) {
          sendResponse({ ok: false, error: "Không có nhóm để ghi" });
          return;
        }
        const res = await fetch(`${apiUrl.replace(/\/$/, "")}/api/posting/group-blocks`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiToken}`,
          },
          body: JSON.stringify({
            fb_user_id: fbUserId,
            group_id: groupId,
            group_ids: groupIds,
            group_name: message.groupName || message.group_name || null,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          sendResponse({ ok: false, error: data.error || res.statusText });
          return;
        }
        sendResponse({ ok: true, fb_user_id: fbUserId });
      } catch (e) {
        sendResponse({ ok: false, error: e.message });
      }
    })();
    return true;
  }

  if (message.type === "LOOKUP_SAVED_POSTS") {
    (async () => {
      const { apiUrl, apiToken } = await getConfig();
      const urls = Array.isArray(message.urls) ? message.urls.slice(0, 80) : [];
      if (!urls.length) {
        sendResponse({ ok: true, saved: [] });
        return;
      }
      try {
        const res = await fetch(`${apiUrl.replace(/\/$/, "")}/api/captures/lookup-saved`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiToken}`,
          },
          body: JSON.stringify({ urls }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          sendResponse({ ok: false, error: data.error || res.statusText });
          return;
        }
        sendResponse({ ok: true, saved: data.saved || [] });
      } catch (e) {
        sendResponse({ ok: false, error: e.message });
      }
    })();
    return true;
  }

  if (message.type === "FETCH_IMAGE_DATAURL") {
    (async () => {
      const url = message.url;
      if (!url || typeof url !== "string") {
        sendResponse({ ok: false, error: "URL không hợp lệ" });
        return;
      }
      try {
        const res = await fetch(url);
        if (!res.ok) {
          sendResponse({ ok: false, error: `HTTP ${res.status}` });
          return;
        }
        const buf = await res.arrayBuffer();
        if (buf.byteLength > 12 * 1024 * 1024) {
          sendResponse({ ok: false, error: "Ảnh quá lớn (>12MB)" });
          return;
        }
        const bytes = new Uint8Array(buf);
        let binary = "";
        const chunk = 0x8000;
        for (let i = 0; i < bytes.length; i += chunk) {
          binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
        }
        const type = res.headers.get("content-type") || "image/jpeg";
        sendResponse({ ok: true, dataUrl: `data:${type};base64,${btoa(binary)}` });
      } catch (e) {
        sendResponse({ ok: false, error: e.message });
      }
    })();
    return true;
  }

  if (message.type !== "SAVE_LAND_OWNER") return;

  (async () => {
    const { apiUrl, apiToken } = await getConfig();
    if (!apiToken) {
      sendResponse({
        ok: false,
        error: "Chưa có API token — mở Options và Lưu",
      });
      return;
    }
    const url = `${apiUrl.replace(/\/$/, "")}/api/land-owners`;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiToken}`,
        },
        body: JSON.stringify(message.payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const hint =
          res.status === 401
            ? " (sai token — xem Options)"
            : res.status === 502
              ? " (GPT/API xử lý bài)"
            : res.status === 503
              ? " (thiếu OPENAI_API_KEY)"
            : res.status === 500
              ? " (lỗi server — xem log backend)"
              : "";
        sendResponse({ ok: false, error: (data.error || res.statusText) + hint });
        return;
      }
      sendResponse({ ok: true, data });
    } catch (e) {
      sendResponse({
        ok: false,
        error: `Không gọi được API tại ${apiUrl}. Chạy backend + PostgreSQL trước. (${e.message})`,
      });
    }
  })();

  return true;
});