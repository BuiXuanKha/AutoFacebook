const DEFAULT_API_URL = "http://localhost:3847";
const DEFAULT_API_TOKEN = "autofb-dev-token-change-in-production";
const ADMIN_URL = "http://localhost:5174";

let searchTimer;
let currentActiveCaptureId = null;

function todayLocal() {
  return new Date().toLocaleDateString("en-CA");
}

function excerpt(text, max = 120) {
  const t = (text || "").replace(/\s+/g, " ").trim();
  if (!t) return "—";
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

function formatTime(iso) {
  try {
    return new Date(iso).toLocaleString("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

async function getApiConfig() {
  const data = await chrome.storage.sync.get({
    apiUrl: DEFAULT_API_URL,
    apiToken: DEFAULT_API_TOKEN,
  });
  return {
    apiUrl: (data.apiUrl || DEFAULT_API_URL).replace(/\/$/, ""),
    apiToken: (data.apiToken || DEFAULT_API_TOKEN).trim(),
  };
}

async function fetchActiveCapture() {
  const { apiUrl, apiToken } = await getApiConfig();
  try {
    const res = await fetch(`${apiUrl}/api/posting/active`, {
      headers: { Authorization: `Bearer ${apiToken}` },
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.active?.capture_id) {
      currentActiveCaptureId = data.active.capture_id;
      await chrome.storage.local.set({
        activeCaptureId: currentActiveCaptureId,
        activeSessionDate: data.active.session_date || todayLocal(),
      });
      return currentActiveCaptureId;
    }
  } catch {
    /* fallback storage */
  }
  const local = await chrome.storage.local.get(["activeCaptureId", "activeSessionDate"]);
  if (local.activeSessionDate === todayLocal() && local.activeCaptureId) {
    currentActiveCaptureId = local.activeCaptureId;
  } else {
    currentActiveCaptureId = null;
  }
  return currentActiveCaptureId;
}

async function setActiveCapture(captureId) {
  const { apiUrl, apiToken } = await getApiConfig();
  try {
    const res = await fetch(`${apiUrl}/api/posting/active`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiToken}`,
      },
      body: JSON.stringify({ capture_id: captureId }),
    });
    if (res.ok) {
      currentActiveCaptureId = captureId;
      await chrome.storage.local.set({
        activeCaptureId: captureId,
        activeSessionDate: todayLocal(),
      });
    }
    return res.ok;
  } catch {
    return false;
  }
}

function paintAssistButtons() {
  document.querySelectorAll(".lot-btn-assist").forEach((btn) => {
    const id = parseInt(btn.dataset.captureId, 10);
    const on = id === currentActiveCaptureId;
    btn.classList.toggle("is-done", on);
    btn.textContent = on ? "✓ Đã chọn đăng nhóm" : "Hỗ trợ đăng bài";
  });
}

async function fetchRecentLots(q) {
  const { apiUrl, apiToken } = await getApiConfig();
  const params = new URLSearchParams({ limit: "3" });
  if (q) params.set("q", q);

  const res = await fetch(`${apiUrl}/api/land-owners/recent-captures?${params}`, {
    headers: { Authorization: `Bearer ${apiToken}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data.items || [];
}

function renderList(items, activeHint = false) {
  const list = document.getElementById("list");
  const status = document.getElementById("status");
  list.innerHTML = "";

  if (!items.length) {
    status.hidden = false;
    status.className = "status";
    status.textContent = "Không có bài nào. Lưu bài trên Facebook hoặc đổi từ khóa.";
    return;
  }

  status.hidden = true;

  for (const row of items) {
    const li = document.createElement("li");
    li.className = "lot-item";

    const thumb = document.createElement("div");
    thumb.className = "lot-thumb";
    const urls = row.image_urls || [];
    if (urls[0]) {
      const img = document.createElement("img");
      img.src = urls[0];
      img.alt = "";
      img.referrerPolicy = "no-referrer";
      thumb.appendChild(img);
    } else {
      thumb.innerHTML = '<span class="lot-thumb-empty">Chưa có ảnh</span>';
    }

    const body = document.createElement("div");
    body.className = "lot-body";
    const name = document.createElement("p");
    name.className = "lot-name";
    name.textContent = row.display_name || "—";
    name.title = row.display_name || "";

    const text = document.createElement("p");
    text.className = "lot-text";
    text.textContent = excerpt(row.post_text_refined || row.post_text);

    const meta = document.createElement("p");
    meta.className = "lot-meta";
    const phone = (row.phones_found || row.phones || [])[0];
    meta.textContent = [formatTime(row.captured_at), phone].filter(Boolean).join(" · ");

    const actions = document.createElement("div");
    actions.className = "lot-actions";

    const btnAssist = document.createElement("button");
    btnAssist.type = "button";
    btnAssist.className = "lot-btn-assist";
    btnAssist.dataset.captureId = String(row.id);
    if (row.id === currentActiveCaptureId) {
      btnAssist.classList.add("is-done");
      btnAssist.textContent = "✓ Đã chọn đăng nhóm";
    } else {
      btnAssist.textContent = "Hỗ trợ đăng bài";
    }
    btnAssist.addEventListener("click", async (e) => {
      e.stopPropagation();
      btnAssist.disabled = true;
      const ok = await setActiveCapture(row.id);
      btnAssist.disabled = false;
      if (ok) {
        paintAssistButtons();
        const status = document.getElementById("status");
        status.hidden = false;
        status.className = "status";
        status.textContent =
          "Đã lưu — F5 Facebook vẫn giữ. Mở groups/joins xem hangtag Chưa/Đã đăng bài.";
      }
    });

    actions.appendChild(btnAssist);
    if (row.post_url) {
      const link = document.createElement("a");
      link.className = "lot-link-fb";
      link.href = row.post_url;
      link.target = "_blank";
      link.rel = "noreferrer";
      link.textContent = "FB";
      link.title = "Mở bài";
      actions.appendChild(link);
    }

    body.append(name, text, meta, actions);
    li.append(thumb, body);

    list.appendChild(li);
  }

  if (activeHint && currentActiveCaptureId) {
    status.hidden = false;
    status.className = "status";
    status.textContent = `Bài #${currentActiveCaptureId} đang bật đăng nhóm hôm nay.`;
  }
}

async function load(q = "") {
  const status = document.getElementById("status");
  status.hidden = false;
  status.className = "status";
  status.textContent = "Đang tải…";

  try {
    await fetchActiveCapture();
    const items = await fetchRecentLots(q);
    const hasActiveInList = items.some((r) => r.id === currentActiveCaptureId);
    renderList(items, hasActiveInList || !!currentActiveCaptureId);
    if (currentActiveCaptureId && !hasActiveInList) {
      status.hidden = false;
      status.className = "status";
      status.textContent = `Bài #${currentActiveCaptureId} vẫn đang bật (không nằm trong top 3 — tìm trên web).`;
    }
  } catch (e) {
    status.hidden = false;
    status.className = "status is-error";
    status.textContent = `${e.message}. Kiểm tra API + Options.`;
    document.getElementById("list").innerHTML = "";
  }
}

document.getElementById("search")?.addEventListener("input", (e) => {
  clearTimeout(searchTimer);
  const q = e.target.value.trim();
  searchTimer = setTimeout(() => load(q), 350);
});

document.getElementById("open-demo")?.addEventListener("click", (e) => {
  e.preventDefault();
  chrome.tabs.create({ url: chrome.runtime.getURL("demo.html") });
});

document.getElementById("open-options")?.addEventListener("click", (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});

document.getElementById("open-admin")?.addEventListener("click", () => {
  chrome.tabs.create({ url: ADMIN_URL });
});

load();