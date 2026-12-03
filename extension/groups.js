const JOIN_PATH = /\/groups\/joins/i;

function isJoinsUrl() {
  return JOIN_PATH.test(location.pathname) || JOIN_PATH.test(location.href || "");
}
const GROUP_PATH = /^\/groups\/(\d+)/;

const TZ_VN = "Asia/Ho_Chi_Minh";

function todayLocal() {
  return new Date().toLocaleDateString("en-CA", { timeZone: TZ_VN });
}

let addGroupsSelectionSnapshot = [];
const addGroupsLiveCache = new Map();
/** Tên chuẩn → các id số thấy trên /groups/joins (nhiều id = trùng tên) */
const joinsNameToIds = new Map();

function sessionDateYmd(raw) {
  if (raw == null || raw === "") return todayLocal();
  const s = String(raw);
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) return d.toLocaleDateString("en-CA");
  return todayLocal();
}

function activeSessionIsToday(session) {
  return sessionDateYmd(session?.active?.session_date) === todayLocal();
}

function purgeHangtagsForOtherCaptures(captureId) {
  const wanted = String(captureId);
  for (const el of document.querySelectorAll("[data-scanpostfb-gid]")) {
    const cap = el.dataset.captureId;
    if (cap && cap !== wanted) el.remove();
  }
}

const joinsToastOnce = new Set();

function toastJoinsOnce(key, msg, kind = "ok") {
  if (joinsToastOnce.has(key)) return;
  joinsToastOnce.add(key);
  showToast(msg, kind);
}

function resetJoinsToasts() {
  joinsToastOnce.clear();
}

function removeJoinsPageBanners() {
  for (const id of [
    "scanpostfb-joins-banner",
    "scanpostfb-joins-active",
    "scanpostfb-joins-day-banner",
    "scanpostfb-joins-hint",
  ]) {
    document.getElementById(id)?.remove();
  }
}

function toastJoinsActiveSession(captureId, session) {
  const uid = session?.fb_user_id || lastSeenFbUserId || "";
  const nick = uid ? ` · nick #${uid}` : "";
  const key = `active|${captureId}|${uid}|${todayLocal()}`;
  if (session?.warn) {
    toastJoinsOnce(`${key}|warn`, `ScanPostFB: ${session.warn}`, "warn");
  }
  toastJoinsOnce(
    key,
    `ScanPostFB: Bài #${captureId}${nick} — hangtag Chưa/Đã theo nick, ngày ${todayLocal()}`,
    "ok"
  );
}

function applySessionFbUser(session) {
  const uid = session?.fb_user_id ? String(session.fb_user_id) : null;
  if (!uid) return;
  if (lastSeenFbUserId && lastSeenFbUserId !== uid) {
    resetJoinsToasts();
    showToast(`ScanPostFB: Đã đổi nick → FB #${uid}`, "ok");
    notifyMarksUpdated();
  }
  lastSeenFbUserId = uid;
}

function watchFacebookAccountSwitch() {
  const poll = async () => {
    const session = await requestBg("GET_POSTING_SESSION");
    if (session?.fb_user_id) applySessionFbUser(session);
  };
  setInterval(poll, 2500);
  window.addEventListener("focus", poll);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void poll();
  });
}

function parseGroupId(href) {
  return parseGroupRef(href)?.id || null;
}

function isViewGroupLabel(text) {
  const t = (text || "").replace(/\s+/g, " ").trim();
  if (!t || t.length > 60) return false;
  return /^(xem nhóm|view group|truy cập nhóm|visit group|truy cập|visit)(\s|$)/i.test(t);
}

function tokenFromGroupPath(pathname) {
  const m = String(pathname || "").match(/\/groups\/([^/?#]+)/i);
  if (!m) return null;
  let token = m[1];
  try {
    token = decodeURIComponent(token);
  } catch {
    /* giữ nguyên */
  }
  if (/^(joins|discover|feed|create)$/i.test(token)) return null;
  if (/^\d{5,}$/.test(token)) return { id: token, slug: null };
  if (token.length < 2 || token.length > 200 || /[/?#\s]/.test(token)) return null;
  return { id: null, slug: token };
}

/** Id số ưu tiên. Link tên ngắn (/groups/ten-nhom) vẫn nhận ra để gắn hangtag. */
function parseGroupRef(href) {
  if (!href) return null;
  let url;
  try {
    url = new URL(href, location.origin);
  } catch {
    return null;
  }
  const direct = tokenFromGroupPath(url.pathname);
  if (direct) return direct;
  const wrapped = url.searchParams.get("u") || url.searchParams.get("href");
  if (!wrapped) return null;
  try {
    return tokenFromGroupPath(new URL(wrapped).pathname);
  } catch {
    return null;
  }
}

/** Nhóm đang mở (URL /groups/{id}/…) — nơi bấm «Bạn viết gì đi…», không nằm trong modal Thêm nhóm */
function hostGroupFromUrl() {
  const m = location.pathname.match(GROUP_PATH);
  if (!m || JOIN_PATH.test(location.pathname)) return null;
  const groupId = m[1];
  if (!/^\d{5,}$/.test(groupId)) return null;
  const groupName =
    document.querySelector("h1")?.innerText?.trim() ||
    document.title.replace(/\s*\|\s*Facebook.*$/i, "").trim() ||
    null;
  return { groupId, groupName };
}

function rememberHostGroupIfAny() {
  const host = hostGroupFromUrl();
  if (host) rememberGroups([host]);
}

function linkDisplayName(anchor) {
  if (!anchor) return "";
  const fromText = (anchor.innerText || "").replace(/\s+/g, " ").trim();
  if (fromText.length >= 3 && !/^(xem nhóm|view group)$/i.test(fromText)) return fromText;
  const aria = (anchor.getAttribute("aria-label") || anchor.title || "").trim();
  return aria || fromText;
}

function showToast(msg, kind = "ok") {
  if (globalThis.__scanpostfbShowToast) {
    globalThis.__scanpostfbShowToast(msg, kind);
    return;
  }
  console.warn("[ScanPostFB]", msg);
}

let invalidatedContextWarned = false;
let fbUserWarned = false;
let lastSeenFbUserId = null;

function requestBg(type, payload = {}) {
  return new Promise((resolve) => {
    try {
      if (!chrome.runtime?.id) {
        resolve({
          ok: false,
          error: "Extension vừa reload — bấm F5 trang Facebook rồi thử lại",
          contextInvalid: true,
        });
        return;
      }
      chrome.runtime.sendMessage({ type, ...payload }, (res) => {
        const err = chrome.runtime.lastError;
        if (err) {
          const msg = err.message || String(err);
          const invalidated = /invalidated/i.test(msg);
          resolve({
            ok: false,
            error: invalidated ?
              "Extension vừa reload — bấm F5 trang Facebook rồi thử lại"
            : msg,
            contextInvalid: invalidated,
          });
          return;
        }
        resolve(res || { ok: false });
      });
    } catch (e) {
      const msg = e?.message || String(e);
      resolve({
        ok: false,
        error: /invalidated/i.test(msg) ?
          "Extension vừa reload — bấm F5 trang Facebook rồi thử lại"
        : msg,
        contextInvalid: /invalidated/i.test(msg),
      });
    }
  });
}

function warnContextInvalidated(error) {
  if (!error?.contextInvalid || invalidatedContextWarned) return;
  invalidatedContextWarned = true;
  showToast(error.error || "F5 trang Facebook sau khi reload extension", "warn");
}

function warnMissingFbUser(session) {
  if (session?.fb_user_id) {
    fbUserWarned = false;
    return;
  }
  if (!session?.active?.capture_id || fbUserWarned) return;
  fbUserWarned = true;
  showToast(session.warn || "ScanPostFB: Chưa đọc được nick Facebook — đăng nhập và F5", "warn");
}

const MAX_CROSSPOST_GROUPS = 9;
const MAX_AUTO_SELECT_TRIES = 16;
/** Đã auto-tick xong cho dialog + nick FB hiện tại */
const autoSelectDoneNick = new WeakMap();
const autoSelectTryCount = new WeakMap();
/** Tên chuẩn → id trong modal Thêm nhóm đang mở */
const addGroupsModalNameToId = new Map();
let autoSelectBusy = false;

function normalizeGroupName(name) {
  return (name || "")
    .replace(/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]\uFE0F?/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function buildPostedSetsFromMarks(marks) {
  const postedIds = new Set();
  const postedNames = new Set();
  for (const m of marks || []) {
    const id = String(m.group_id || "").trim();
    if (id) postedIds.add(id);
    const gn = normalizeGroupName(m.group_name);
    if (gn) postedNames.add(gn);
    if (id.startsWith("name:")) postedNames.add(id.slice(5).trim());
  }
  return { postedIds, postedNames };
}

function indexJoinsPageGroups() {
  joinsNameToIds.clear();
  if (!isJoinsUrl()) return;
  const root = joinsGridRoot();
  for (const card of joinsGroupCards(root)) {
    const ref = cardGroupRef(card);
    const norm = normalizeGroupName(elementLabel(cardTitleElement(card)));
    if (!ref?.id || !norm) continue;
    if (!joinsNameToIds.has(norm)) joinsNameToIds.set(norm, new Set());
    joinsNameToIds.get(norm).add(String(ref.id));
  }
}

function resolveNumericGroupId(name) {
  const norm = normalizeGroupName(name);
  if (!norm) return null;
  const set = joinsNameToIds.get(norm);
  if (!set || set.size !== 1) return null;
  return [...set][0];
}

function enrichGroupRecord(group) {
  let groupId = String(group.groupId || group.group_id || "").trim();
  const groupName = (group.groupName || group.group_name || "").trim() || null;
  if (/^\d{5,}$/.test(groupId)) {
    return { groupId, groupName };
  }
  const fromLink = resolveNumericGroupId(groupName || "");
  if (fromLink) {
    return { groupId: fromLink, groupName };
  }
  const norm = normalizeGroupName(groupName);
  if (norm) groupId = `name:${norm}`;
  return { groupId, groupName };
}

function isComposePostDialog(dialog) {
  if (!dialog?.querySelector?.('[contenteditable="true"]')) return false;
  const text = (dialog.innerText || "").slice(0, 900);
  return /tạo bài viết công khai|create a public post|tạo bài viết/i.test(text);
}

function findAddGroupsDialog() {
  for (const dialog of document.querySelectorAll('[role="dialog"], [aria-modal="true"]')) {
    if (isComposePostDialog(dialog)) continue;
    const checkboxes = findGroupPickerCheckboxes(dialog);
    if (checkboxes.length < 2) continue;
    const text = dialog.innerText || "";
    if (!/Thêm nhóm|Add groups/i.test(text)) continue;
  const looksLikePicker =
      /Tìm kiếm nhóm|Search groups/i.test(text) ||
      /nhóm.*bạn.*tham gia|groups you('ve| have) joined|chọn.*nhóm/i.test(text);
    if (!looksLikePicker) continue;
    return dialog;
  }
  return null;
}

function indexAddGroupsDialog(dialog) {
  addGroupsModalNameToId.clear();
  if (!dialog) return;
  for (const a of dialog.querySelectorAll('a[href*="/groups/"]')) {
    const gid = parseGroupId(a.href);
    const norm = normalizeGroupName(linkDisplayName(a));
    if (gid && norm) addGroupsModalNameToId.set(norm, String(gid));
  }
  for (const cb of findGroupPickerCheckboxes(dialog)) {
    const raw = extractGroupNameNear(cb);
    const norm = normalizeGroupName(raw);
    if (!norm) continue;
    let gid = extractGroupIdNear(cb);
    if (!gid) gid = addGroupsModalNameToId.get(norm) || null;
    if (gid) addGroupsModalNameToId.set(norm, String(gid));
  }
}

function findGroupPickerCheckboxes(dialog) {
  const nodes = [
    ...dialog.querySelectorAll('[role="checkbox"]'),
    ...dialog.querySelectorAll('input[type="checkbox"]'),
  ];
  const out = [];
  const seen = new Set();
  for (const cb of nodes) {
    if (!cb || seen.has(cb)) continue;
    seen.add(cb);
    if (!isVisible(cb)) continue;
    const label = (cb.getAttribute("aria-label") || "").toLowerCase();
    if (/tìm kiếm|search/i.test(label)) continue;
    out.push(cb);
  }
  return out;
}

function isCheckboxChecked(cb) {
  if (cb.getAttribute?.("role") === "checkbox") {
    return cb.getAttribute("aria-checked") === "true";
  }
  if (cb.type === "checkbox") return !!cb.checked;
  return false;
}

function checkboxRowTarget(cb) {
  return (
    cb.closest('[role="listitem"]') ||
    cb.closest('[role="row"]') ||
    cb.closest('[role="button"]') ||
    cb.parentElement?.parentElement
  );
}

function toggleCheckboxTo(cb, wantChecked) {
  const tryClick = (el) => {
    if (!el) return false;
    el.click();
    return isCheckboxChecked(cb) === wantChecked;
  };

  if (isCheckboxChecked(cb) === wantChecked) return true;
  if (tryClick(cb)) return true;

  const row = checkboxRowTarget(cb);
  if (tryClick(row)) return true;

  try {
    cb.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, view: window })
    );
  } catch {
    /* ignore */
  }
  return isCheckboxChecked(cb) === wantChecked;
}

function activateCheckbox(cb) {
  if (toggleCheckboxTo(cb, true)) return true;
  const row =
    cb.closest('[role="listitem"]') ||
    cb.closest('[role="row"]') ||
    cb.closest("li") ||
    checkboxRowTarget(cb);
  if (!row) return false;
  for (const el of row.querySelectorAll('[role="button"], [tabindex="0"], label')) {
    if (el === cb) continue;
    el.click();
    if (isCheckboxChecked(cb)) return true;
  }
  row.click();
  return isCheckboxChecked(cb);
}

function deactivateCheckbox(cb) {
  return toggleCheckboxTo(cb, false);
}

function countCheckedInAddGroupsDialog(dialog) {
  let n = 0;
  for (const cb of findGroupPickerCheckboxes(dialog)) {
    if (isCheckboxChecked(cb)) n += 1;
  }
  return n;
}

function findAddGroupsScrollRoot(dialog) {
  let best = null;
  let bestScore = 0;
  for (const el of dialog.querySelectorAll("div, ul")) {
    const st = getComputedStyle(el);
    if (!/(auto|scroll|overlay)/.test(st.overflowY)) continue;
    const delta = el.scrollHeight - el.clientHeight;
    if (delta < 24) continue;
    const checks = el.querySelectorAll('[role="checkbox"], input[type="checkbox"]').length;
    const score = checks * 120 + delta;
    if (score > bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best || dialog;
}

function scrollAddGroupsList(dialog) {
  const root = findAddGroupsScrollRoot(dialog);
  const prev = root.scrollTop;
  root.scrollTop = Math.min(
    root.scrollTop + Math.max(120, root.clientHeight * 0.82),
    root.scrollHeight
  );
  const moved = root.scrollTop > prev + 4;
  const atEnd = root.scrollTop + root.clientHeight >= root.scrollHeight - 12;
  return { moved, atEnd, root };
}

function extractGroupIdNear(node) {
  let el = node;
  for (let i = 0; i < 14 && el; i++) {
    const link =
      el.matches?.('a[href*="/groups/"]') ?
        el
      : el.querySelector?.('a[href*="/groups/"]');
    if (link?.href) {
      const gid = parseGroupId(link.href);
      if (gid) return gid;
    }
    el = el.parentElement;
  }
  return null;
}

function extractGroupNameNear(checkbox) {
  const aria = (checkbox.getAttribute?.("aria-label") || "").trim();
  if (aria.length >= 3 && aria.length <= 160) {
    const clean = aria
      .replace(/,\s*(đã chọn|selected|checked).*/i, "")
      .replace(/\s+/g, " ")
      .trim();
    if (clean.length >= 3 && !/^chọn$/i.test(clean)) return clean;
  }
  let el = checkbox.parentElement;
  for (let i = 0; i < 10 && el; i++) {
    const lines = (el.innerText || "")
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    const skip = /^(lần truy cập|last visited|vừa xong|đã chọn)/i;
    for (const line of lines) {
      if (line.length < 3 || line.length > 140) continue;
      if (skip.test(line)) continue;
      if (/^\d+\s*(giờ|phút|ngày|giây|hour|minute|day)/i.test(line)) continue;
      return line;
    }
    el = el.parentElement;
  }
  return "";
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function unmountAddGroupsAssist() {
  document.getElementById("scanpostfb-addgroups-assist")?.remove();
  document
    .querySelectorAll(".scanpostfb-addgroups-actions")
    .forEach((el) => el.remove());
}

function mountAddGroupsAssist(_dialog, onPick) {
  if (!findAddGroupsDialog()) {
    unmountAddGroupsAssist();
    return;
  }

  let wrap = document.getElementById("scanpostfb-addgroups-assist");
  if (wrap) return;

  wrap = document.createElement("div");
  wrap.id = "scanpostfb-addgroups-assist";
  wrap.className = "scanpostfb-addgroups-assist";

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "scanpostfb-pick-groups";
  btn.textContent = "Tick nhóm Chưa đăng (tối đa 9)";
  btn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    onPick(true);
  });

  const saveBtn = document.createElement("button");
  saveBtn.type = "button";
  saveBtn.className = "scanpostfb-save-groups";
  saveBtn.textContent = "Ghi nhóm đã chọn vào DB";
  saveBtn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    const dialog = findAddGroupsDialog();
    if (!dialog) return;
    refreshAddGroupsLiveCache(dialog);
    const groups = resolveSelectedGroupsForMarking({ dialog });
    void markGroupsPostedList(groups);
  });

  wrap.appendChild(btn);
  wrap.appendChild(saveBtn);

  (document.documentElement || document.body).appendChild(wrap);
}

function findHangtagAnchorNearCheckbox(cb) {
  let row = cb.parentElement;
  for (let i = 0; i < 8 && row; i++) {
    const link = row.querySelector('a[href*="/groups/"]');
    if (link) return link;
    const auto = row.querySelector('span[dir="auto"], strong, h3, h4');
    if (auto && (auto.innerText || "").trim().length > 2) return auto;
    row = row.parentElement;
  }
  return cb.parentElement;
}

/** Modal chọn nhóm: có thể dùng tên (đúng 1 dòng trong list) */
function groupIsPostedInModal(gid, gname, postedIds, postedNames) {
  if (gid && /^\d{5,}$/.test(String(gid)) && postedIds.has(String(gid))) return true;
  const norm = normalizeGroupName(gname);
  if (!norm) return false;
  if (postedIds.has(`name:${norm}`)) return true;
  if (postedNames.has(norm)) return true;
  return false;
}

/** Trang joins: Đã/Chưa đăng theo group_id trong DB (bài đang hỗ trợ đăng) */
function groupPostedStateOnJoins(gid, gname, marks) {
  const { postedIds, postedNames } = buildPostedSetsFromMarks(marks);
  const id = String(gid || "");
  if (/^\d{5,}$/.test(id) && postedIds.has(id)) return "done";
  const norm = normalizeGroupName(gname);
  if (norm && (postedNames.has(norm) || postedIds.has(`name:${norm}`))) return "done";
  return "pending";
}

function groupIsBlocked(gid, gname, blocks) {
  const ids = new Set();
  const names = new Set();
  for (const row of blocks || []) {
    const id = String(row.group_id || "").trim();
    if (id) ids.add(id);
    if (id.startsWith("name:")) names.add(id.slice(5).trim());
    const gn = normalizeGroupName(row.group_name);
    if (gn) names.add(gn);
  }
  const id = String(gid || "");
  if (id && ids.has(id)) return true;
  const norm = normalizeGroupName(gname);
  if (norm && (names.has(norm) || ids.has(`name:${norm}`))) return true;
  return false;
}

function joinsHangtagState(gid, gname, session) {
  if (groupIsBlocked(gid, gname, session?.blocks)) return "blocked";
  if (!session?.active?.capture_id) return null;
  return groupPostedStateOnJoins(gid, gname, session.marks);
}

function injectAddGroupsModalHangtags(dialog, session) {
  if (!dialog?.querySelector || !session?.active?.capture_id) return;

  const { postedIds, postedNames } = buildPostedSetsFromMarks(session.marks);

  for (const cb of findGroupPickerCheckboxes(dialog)) {
    const gid = extractGroupIdNear(cb);
    const gname = normalizeGroupName(extractGroupNameNear(cb));
    if (!gid && !gname) continue;

    const blocked = groupIsBlocked(gid, gname, session.blocks);
    const posted = !blocked && groupIsPostedInModal(gid, gname, postedIds, postedNames);
    const state = blocked ? "blocked" : posted ? "done" : "pending";
    const key = gid || `name:${gname}`;

    let badge = dialog.querySelector(`[data-scanpostfb-addgroups-key="${key}"]`);
    if (!badge) {
      badge = statusHangtag(state, session.active.capture_id);
      badge.setAttribute("data-scanpostfb-addgroups-key", key);
      badge.classList.add("scanpostfb-hangtag--modal");
      badge.dataset.captureId = String(session.active.capture_id);
      const anchor = findHangtagAnchorNearCheckbox(cb);
      if (anchor?.parentElement) {
        anchor.insertAdjacentElement("afterend", badge);
      }
    } else {
      updateHangtag(badge, state, session.active.capture_id);
    }
  }
}

async function refreshAddGroupsHangtags() {
  const dialog = findAddGroupsDialog();
  if (!dialog) return;
  indexAddGroupsDialog(dialog);
  const session = await requestBg("GET_POSTING_SESSION");
  if (!session.ok || !session.active?.capture_id) return;
  warnMissingFbUser(session);
  applySessionFbUser(session);
  injectAddGroupsModalHangtags(dialog, session);
}

async function autoSelectUnpostedInModal(manual = false) {
  if (autoSelectBusy) return;
  const dialog = findAddGroupsDialog();
  if (!dialog) return;

  if (manual) {
    autoSelectTryCount.set(dialog, 0);
    autoSelectDoneNick.delete(dialog);
  }

  const tries = autoSelectTryCount.get(dialog) || 0;
  const nickKey = lastSeenFbUserId || "";
  if (!manual && nickKey && autoSelectDoneNick.get(dialog) === nickKey) return;
  if (!manual && tries >= MAX_AUTO_SELECT_TRIES) return;

  let checkboxes = findGroupPickerCheckboxes(dialog);
  if (!checkboxes.length) return;

  autoSelectBusy = true;
  try {
    indexAddGroupsDialog(dialog);
    mountAddGroupsAssist(dialog, (isManual) => autoSelectUnpostedInModal(isManual));

    const session = await requestBg("GET_POSTING_SESSION");
    if (!session.ok) {
      warnContextInvalidated(session);
      if (!session.contextInvalid) {
        showToast(`ScanPostFB: ${session.error || "Không đọc được phiên đăng"}`, "err");
      }
      if (session.contextInvalid) autoSelectDoneNick.set(dialog, nickKey);
      return;
    }
    if (!session.active?.capture_id) {
      showToast("ScanPostFB: Chưa chọn bài đăng nhóm (Hỗ trợ đăng bài)", "err");
      return;
    }

    warnMissingFbUser(session);
    applySessionFbUser(session);
    const { postedIds, postedNames } = buildPostedSetsFromMarks(session.marks);

    injectAddGroupsModalHangtags(dialog, session);

    let selected = 0;
    let skippedPosted = 0;
    let skippedUnknown = 0;
    let uncheckedPosted = 0;

    const resolveCbGroup = (cb) => {
      let gid = extractGroupIdNear(cb);
      const rawName = extractGroupNameNear(cb);
      const gname = normalizeGroupName(rawName);
      if (!gid && gname) {
        gid =
          addGroupsModalNameToId.get(gname) ||
          resolveNumericGroupId(rawName) ||
          null;
      }
      return { gid, gname, rawName };
    };

    checkboxes = findGroupPickerCheckboxes(dialog);
    for (const cb of checkboxes) {
      if (!isCheckboxChecked(cb)) continue;
      const { gid, gname } = resolveCbGroup(cb);
      if (!gid && !gname) continue;
      if (
        !groupIsBlocked(gid, gname, session.blocks) &&
        !groupIsPostedInModal(gid, gname, postedIds, postedNames)
      ) {
        continue;
      }
      if (deactivateCheckbox(cb)) uncheckedPosted += 1;
      await sleep(70);
    }

    const needMore = () => countCheckedInAddGroupsDialog(dialog) < MAX_CROSSPOST_GROUPS;

    checkboxes = findGroupPickerCheckboxes(dialog);
    for (const cb of checkboxes) {
      if (!needMore()) break;
      if (isCheckboxChecked(cb)) continue;

      const { gid, gname } = resolveCbGroup(cb);

      if (!gid && !gname) {
        skippedUnknown += 1;
        continue;
      }

      if (
        groupIsBlocked(gid, gname, session.blocks) ||
        groupIsPostedInModal(gid, gname, postedIds, postedNames)
      ) {
        skippedPosted += 1;
        continue;
      }

      const ok = activateCheckbox(cb);
      if (ok) selected += 1;
      await sleep(90);
    }

    refreshAddGroupsLiveCache(dialog);

  const nextTry = tries + 1;
  autoSelectTryCount.set(dialog, nextTry);

  const totalChecked = countCheckedInAddGroupsDialog(dialog);
  const scroll = scrollAddGroupsList(dialog);
  const atTarget = totalChecked >= MAX_CROSSPOST_GROUPS;
  const exhausted =
    nextTry >= MAX_AUTO_SELECT_TRIES ||
    (scroll.atEnd && selected === 0 && uncheckedPosted === 0 && !scroll.moved);

  if (atTarget || exhausted) {
    autoSelectDoneNick.set(dialog, lastSeenFbUserId || nickKey || "anon");
    if (totalChecked > 0) {
      showToast(
        `ScanPostFB: Đã chọn ${totalChecked}/${MAX_CROSSPOST_GROUPS} nhóm chưa đăng`,
        atTarget ? "ok" : "warn"
      );
    } else if (skippedPosted > 0) {
      showToast("ScanPostFB: Nhóm đang hiện đều đã đăng — scroll rồi bấm nút cam", "warn");
    } else if (skippedUnknown > 0 && nextTry >= 2) {
      showToast(
        `ScanPostFB: Không đọc được id nhóm (${skippedUnknown} dòng) — F5 hoặc bấm nút cam`,
        "warn"
      );
    } else if (manual || nextTry >= 2) {
      showToast("ScanPostFB: Chưa tick được — scroll danh sách rồi bấm nút cam", "warn");
    }
  } else if (!atTarget && (selected > 0 || scroll.moved || uncheckedPosted > 0)) {
    await sleep(420);
  }

    if (manual && !atTarget && !exhausted) {
      await sleep(380);
      autoSelectBusy = false;
      return autoSelectUnpostedInModal(false);
    }
  } finally {
    autoSelectBusy = false;
  }
}

function rememberGroups(list) {
  for (const g of list || []) {
    const { groupId: id, groupName: name } = enrichGroupRecord(g);
    if (!id) continue;
    addGroupsLiveCache.set(id, name || addGroupsLiveCache.get(id) || null);
  }
  addGroupsSelectionSnapshot = [...addGroupsLiveCache.entries()].map(([groupId, groupName]) => ({
    groupId,
    groupName,
  }));
}

function collectGroupLinksWithRemove(container) {
  const out = new Map();
  if (!container) return [];

  for (const a of container.querySelectorAll('a[href*="/groups/"]')) {
    const gid = parseGroupId(a.href);
    if (!gid) continue;
    let el = a;
    let hasRemove = false;
    for (let i = 0; i < 10 && el && el !== container; i++) {
      const label = (el.getAttribute?.("aria-label") || "").toLowerCase();
      if (el.querySelector?.('[aria-label*="Xóa"], [aria-label*="Remove"], [aria-label*="Gỡ"], [aria-label*="Bỏ"]')) {
        hasRemove = true;
        break;
      }
      if (/^(xóa|remove|gỡ|bỏ)/i.test(label)) {
        hasRemove = true;
        break;
      }
      el = el.parentElement;
    }
    if (hasRemove) out.set(gid, linkDisplayName(a) || null);
  }
  return [...out.entries()].map(([groupId, groupName]) => ({ groupId, groupName }));
}

function findComposePostDialog() {
  for (const dialog of document.querySelectorAll('[role="dialog"], [aria-modal="true"]')) {
    const text = (dialog.innerText || "").slice(0, 600);
    if (!/tạo bài|create a public post/i.test(text)) continue;
    if (!dialog.querySelector('[contenteditable="true"]')) continue;
    return dialog;
  }
  return null;
}

function collectGroupsFromComposerDialog() {
  const dialog = findComposePostDialog();
  if (!dialog) return [];

  const chipLinks = collectGroupLinksWithRemove(dialog);
  if (chipLinks.length) return chipLinks;

  const out = new Map();
  const text = dialog.innerText || "";
  const multi = /(\+\s*9|9\s*nhóm|đã chọn\s*9)/i.test(text);
  for (const a of dialog.querySelectorAll('a[href*="/groups/"]')) {
    const gid = parseGroupId(a.href);
    if (!gid) continue;
    out.set(gid, linkDisplayName(a) || null);
    if (!multi && out.size >= MAX_CROSSPOST_GROUPS) break;
  }
  return [...out.entries()].map(([groupId, groupName]) => ({ groupId, groupName }));
}

function refreshAddGroupsLiveCache(dialog) {
  if (!dialog) return;
  const fromChecks = [];
  for (const cb of findGroupPickerCheckboxes(dialog)) {
    if (!isCheckboxChecked(cb)) continue;
    let gid = extractGroupIdNear(cb);
    const name = extractGroupNameNear(cb);
    if (!gid && name) {
      const needle = normalizeGroupName(name);
      for (const a of dialog.querySelectorAll('a[href*="/groups/"]')) {
        const t = normalizeGroupName(a.innerText || a.getAttribute("aria-label") || "");
        if (!t) continue;
        if (t === needle) {
          gid = parseGroupId(a.href);
          break;
        }
      }
    }
    const rec = enrichGroupRecord({ groupId: gid, groupName: name });
    if (rec.groupId) fromChecks.push(rec);
  }
  rememberGroups(fromChecks);
  rememberGroups(collectGroupLinksWithRemove(dialog));
}

function collectSelectedGroupsFromDialog(dialog) {
  const out = new Map();
  const merge = (list) => {
    for (const g of list) {
      const { groupId: id, groupName: name } = enrichGroupRecord(g);
      if (!id) continue;
      out.set(id, name || out.get(id) || null);
    }
  };

  merge(collectGroupLinksWithRemove(dialog));

  for (const cb of findGroupPickerCheckboxes(dialog)) {
    if (!isCheckboxChecked(cb)) continue;
    let gid = extractGroupIdNear(cb);
    const name = extractGroupNameNear(cb);
    if (!gid && name) {
      const needle = normalizeGroupName(name);
      for (const a of dialog.querySelectorAll('a[href*="/groups/"]')) {
        const t = normalizeGroupName(a.innerText || a.getAttribute("aria-label") || "");
        if (!t) continue;
        if (t === needle) {
          gid = parseGroupId(a.href);
          break;
        }
      }
    }
    const rec = enrichGroupRecord({ groupId: gid, groupName: name });
    if (rec.groupId) out.set(rec.groupId, rec.groupName || out.get(rec.groupId) || null);
  }

  const list = [...out.entries()].map(([groupId, groupName]) => enrichGroupRecord({ groupId, groupName }));
  if (list.length) rememberGroups(list);
  return list;
}

function resolveSelectedGroupsForMarking({ dialog = null } = {}) {
  if (isJoinsUrl()) indexJoinsPageGroups();
  const out = new Map();
  const merge = (list) => {
    for (const g of list || []) {
      const { groupId: id, groupName: name } = enrichGroupRecord(g);
      if (!id) continue;
      out.set(id, name || out.get(id) || null);
    }
  };

  if (dialog) {
    refreshAddGroupsLiveCache(dialog);
    merge(collectSelectedGroupsFromDialog(dialog));
    merge(collectGroupLinksWithRemove(dialog));
  }
  merge(collectGroupsFromComposerDialog());
  merge(addGroupsSelectionSnapshot);
  merge([...addGroupsLiveCache.entries()].map(([groupId, groupName]) => ({ groupId, groupName })));
  const host = hostGroupFromUrl();
  if (host) merge([host]);

  return [...out.entries()].map(([groupId, groupName]) =>
    enrichGroupRecord({ groupId, groupName })
  );
}

function snapshotAddGroupsSelection(dialog) {
  const all = resolveSelectedGroupsForMarking({ dialog });
  if (all.length) return all;
  return addGroupsSelectionSnapshot;
}

async function markGroupsPostedList(groups, { silent = false } = {}) {
  if (!groups?.length) {
    if (!silent) showToast("ScanPostFB: 0 nhóm để ghi — mở lại Thêm nhóm", "warn");
    return false;
  }

  const session = await requestBg("GET_POSTING_SESSION");
  const captureId = session.active?.capture_id;
  if (!session.ok || !captureId) {
    if (!silent) showToast("ScanPostFB: Chưa chọn bài đăng nhóm", "err");
    return false;
  }

  const payload = groups.map((g) => enrichGroupRecord(g)).filter((g) => g.groupId);
  const res = await requestBg("MARK_GROUPS_POSTED", {
    groups: payload,
    capture_id: captureId,
    posted_date: todayLocal(),
  });
  if (res.ok) {
    if (!silent) {
      showToast(
        `ScanPostFB: Đã ghi ${res.count || groups.length}/${groups.length} nhóm (bài #${captureId})`,
        "ok"
      );
    }
    notifyMarksUpdated();
    return true;
  }
  warnContextInvalidated(res);
  if (!res.contextInvalid) {
    showToast(res.error || "Chưa ghi được nhóm đã chọn", "warn");
  }
  return false;
}

async function markDoneSelectedGroups(dialog) {
  const groups = snapshotAddGroupsSelection(dialog);
  const ok = await markGroupsPostedList(groups);
  if (ok) {
    autoSelectDoneNick.delete(dialog);
    autoSelectTryCount.delete(dialog);
  }
}

function watchAddGroupsModal() {
  let debounce;
  const schedule = () => {
    clearTimeout(debounce);
    debounce = setTimeout(() => {
      if (!findAddGroupsDialog()) unmountAddGroupsAssist();
      void refreshAddGroupsHangtags();
      void autoSelectUnpostedInModal(false);
    }, 700);
  };
  schedule();
  setInterval(() => {
    const dialog = findAddGroupsDialog();
    if (dialog) {
      void refreshAddGroupsHangtags();
      void autoSelectUnpostedInModal(false);
      refreshAddGroupsLiveCache(dialog);
    } else {
      unmountAddGroupsAssist();
    }
    const composer = collectGroupsFromComposerDialog();
    if (composer.length) rememberGroups(composer);
  }, 2200);
  document.addEventListener("scanpostfb-marks-updated", () => {
    void refreshAddGroupsHangtags();
  });
  new MutationObserver(schedule).observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
}

function isAddGroupsConfirmButton(el) {
  if (!el) return false;
  const label = (el.textContent || el.getAttribute("aria-label") || "").trim();
  return /^(xong|done|ok|đóng|hoàn tất|confirm)$/i.test(label);
}

function isComposePostButton(el) {
  if (!el) return false;
  const label = (el.textContent || el.getAttribute("aria-label") || "").trim();
  return /^(đăng|post)$/i.test(label);
}

function watchAddGroupsDone() {
  let markPending = false;
  const onAddGroupsConfirm = (dialog) => {
    if (markPending) return;
    markPending = true;
    refreshAddGroupsLiveCache(dialog);
    const groups = resolveSelectedGroupsForMarking({ dialog });
    if (groups.length) rememberGroups(groups);
    void markGroupsPostedList(groups).finally(() => {
      markPending = false;
    });
    window.setTimeout(() => {
      const later = resolveSelectedGroupsForMarking({ dialog: findAddGroupsDialog() });
      if (later.length > groups.length) void markGroupsPostedList(later);
    }, 400);
  };

  document.addEventListener(
    "mousedown",
    (e) => {
      const el = e.target.closest('[role="button"], button, a[role="button"]');
      if (!el || !isAddGroupsConfirmButton(el)) return;
      const dialog = findAddGroupsDialog();
      if (!dialog?.contains(el)) return;
      onAddGroupsConfirm(dialog);
    },
    true
  );

  document.addEventListener(
    "click",
    (e) => {
      const el = e.target.closest('[role="button"], button, a[role="button"]');
      if (!el) return;

      if (isAddGroupsConfirmButton(el)) {
        const dialog = findAddGroupsDialog();
        if (dialog?.contains(el)) {
          onAddGroupsConfirm(dialog);
        }
        return;
      }

      if (isComposePostButton(el)) {
        const dialog = el.closest('[role="dialog"], [aria-modal="true"]');
        if (!dialog?.querySelector?.('[contenteditable="true"]')) return;
        const groups = resolveSelectedGroupsForMarking({});
        if (groups.length) void markGroupsPostedList(groups);
      }
    },
    true
  );
}

let composeBusy = false;
let composeAutoGen = 0;

const COMPOSE_LABEL_RE =
  /tạo bài viết công khai|create a public post|viết gì đó|write something|bạn đang nghĩ|what'?s on your mind|tạo bài viết/i;

function parseImageUrls(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.filter(Boolean);
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function isVisible(el) {
  if (!el?.getBoundingClientRect) return false;
  const r = el.getBoundingClientRect();
  return r.width > 8 && r.height > 8;
}

function isAddGroupsDialog(node) {
  const text = node?.innerText || "";
  return (
    /Thêm nhóm|Add groups/i.test(text) &&
    /Chọn nhóm|Select groups|Tìm kiếm nhóm/i.test(text)
  );
}

function findComposeEditorGlobal() {
  const all = [
    ...document.querySelectorAll('[contenteditable="true"][role="textbox"]'),
    ...document.querySelectorAll('[data-lexical-editor="true"]'),
    ...document.querySelectorAll('div[contenteditable="true"]'),
  ];

  for (const el of all) {
    if (!isVisible(el)) continue;
    const label = el.getAttribute("aria-label") || "";
    if (COMPOSE_LABEL_RE.test(label)) return pickLexicalTarget(el);
  }

  for (const el of all) {
    if (!isVisible(el)) continue;
    const label = (el.getAttribute("aria-label") || "").toLowerCase();
    if (/bình luận|comment|write a comment/i.test(label)) continue;
    const root = el.closest('[role="dialog"], [aria-modal="true"]');
    if (!root || !isVisible(root)) continue;
    if (isAddGroupsDialog(root)) continue;
    const rootText = root.innerText || "";
    if (/Tạo bài viết|Create post|Thêm vào bài viết|Add to your post/i.test(rootText)) {
      return pickLexicalTarget(el);
    }
  }
  return null;
}

function pickLexicalTarget(el) {
  const inner = el.querySelector?.('[data-lexical-editor="true"]');
  return inner || el;
}

function findComposeRoot(editor) {
  if (!editor) return null;
  return (
    editor.closest('[role="dialog"]') ||
    editor.closest('[aria-modal="true"]') ||
    editor.closest('form') ||
    editor.parentElement
  );
}

function findComposeEditor(dialog) {
  if (!dialog) return findComposeEditorGlobal();
  const scoped = dialog.querySelectorAll(
    '[contenteditable="true"][role="textbox"], [data-lexical-editor="true"], div[contenteditable="true"]'
  );
  for (const el of scoped) {
    const label = el.getAttribute("aria-label") || "";
    if (COMPOSE_LABEL_RE.test(label)) return pickLexicalTarget(el);
  }
  for (const el of scoped) {
    const label = (el.getAttribute("aria-label") || "").toLowerCase();
    if (/bình luận|comment/i.test(label)) continue;
    return pickLexicalTarget(el);
  }
  return null;
}

function editorLooksEmpty(editor) {
  const t = (editor.innerText || editor.textContent || "").trim();
  if (!t) return true;
  return /^(tạo bài viết|create a public post|what'?s on your mind)/i.test(t);
}

function editorTextLen(editor) {
  const root = editor.closest?.('[contenteditable="true"]') || editor;
  return (root.innerText || root.textContent || "").replace(/\s+/g, " ").trim().length;
}

function normalizedEditorText(editor) {
  return (editor.innerText || editor.textContent || "").replace(/\s+/g, " ").trim();
}

function editorHasOurText(editor, text) {
  const snippet = text.slice(0, 48).replace(/\s+/g, " ").trim();
  if (snippet.length < 12) return false;
  const cur = normalizedEditorText(editor);
  return cur.includes(snippet.slice(0, Math.min(32, snippet.length)));
}

/** Facebook đôi khi giữ 2 lần paste — phát hiện trước khi ghi nhận đã điền xong */
function editorHasDuplicateBody(editor, text) {
  const cur = normalizedEditorText(editor);
  const want = (text || "").replace(/\s+/g, " ").trim();
  if (want.length < 80) return false;
  const probe = want.slice(0, Math.min(48, want.length));
  const first = cur.indexOf(probe);
  if (first < 0) return false;
  const second = cur.indexOf(probe, first + probe.length + 8);
  return second > 0;
}

async function clearComposeEditor(target) {
  target.focus();
  target.click();
  await sleep(80);
  try {
    document.execCommand("selectAll");
    document.execCommand("delete");
    await sleep(60);
  } catch {
    /* ignore */
  }
}

async function fillComposeEditor(editor, text, { replace = false } = {}) {
  const target = pickLexicalTarget(editor);
  const wantLen = text.replace(/\s+/g, " ").trim().length;

  if (editorHasOurText(editor, text) && !editorHasDuplicateBody(editor, text)) {
    return true;
  }

  if (replace || !editorLooksEmpty(editor) || editorHasDuplicateBody(editor, text)) {
    await clearComposeEditor(target);
  }

  target.focus();
  await sleep(80);

  const filledEnough = () =>
    editorHasOurText(editor, text) &&
    !editorHasDuplicateBody(editor, text) &&
    editorTextLen(target) >= Math.max(40, wantLen * 0.4);

  try {
    const dt = new DataTransfer();
    dt.setData("text/plain", text);
    target.dispatchEvent(
      new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt })
    );
    await sleep(220);
  } catch {
    /* ignore */
  }

  if (!filledEnough()) {
    await clearComposeEditor(target);
    target.focus();
    try {
      document.execCommand("insertText", false, text);
      await sleep(180);
    } catch {
      /* ignore */
    }
  }

  if (!filledEnough() && editorTextLen(target) < Math.max(40, wantLen * 0.35)) {
    await clearComposeEditor(target);
    const p = target.querySelector("p") || target;
    p.textContent = text;
    target.dispatchEvent(
      new InputEvent("input", { bubbles: true, inputType: "insertText", data: text })
    );
    await sleep(80);
  }

  if (editorHasDuplicateBody(editor, text)) {
    await clearComposeEditor(target);
    target.focus();
    try {
      document.execCommand("insertText", false, text);
      await sleep(150);
    } catch {
      /* ignore */
    }
  }

  target.dispatchEvent(new Event("input", { bubbles: true }));
  target.dispatchEvent(new Event("change", { bubbles: true }));
  return filledEnough();
}

async function fetchImageBlob(url) {
  try {
    const res = await fetch(url, { credentials: "include" });
    if (res.ok) return await res.blob();
  } catch {
    /* fallback background */
  }
  const viaBg = await requestBg("FETCH_IMAGE_DATAURL", { url });
  if (!viaBg.ok || !viaBg.dataUrl) {
    throw new Error(viaBg.error || "Không tải ảnh");
  }
  const r = await fetch(viaBg.dataUrl);
  return r.blob();
}

function isImageFileInput(el) {
  if (!el || el.type !== "file") return false;
  const accept = (el.getAttribute("accept") || "").toLowerCase();
  return !accept || accept.includes("image") || accept.includes("video");
}

function findFileInputNearPhoto(scope) {
  const root = scope || document;
  const buttons = root.querySelectorAll(
    '[aria-label*="Ảnh"], [aria-label*="Photo"], [aria-label*="video"], [aria-label*="Video"]'
  );
  for (const btn of buttons) {
    const label = btn.closest("label");
    const fromLabel = label?.querySelector('input[type="file"]');
    if (fromLabel && isImageFileInput(fromLabel)) return fromLabel;
    let el = btn;
    for (let i = 0; i < 6 && el; i++) {
      const input = el.querySelector?.('input[type="file"]');
      if (input && isImageFileInput(input)) return input;
      el = el.parentElement;
    }
  }
  return null;
}

function findComposerFileInputIn(scope) {
  const root = scope || document;
  const near = findFileInputNearPhoto(root);
  if (near) return near;

  const inputs = [...root.querySelectorAll('input[type="file"]')].filter(isImageFileInput);
  if (!inputs.length) return null;
  const inModal = inputs.filter((el) => el.closest('[role="dialog"], [aria-modal="true"]'));
  return (inModal.length ? inModal : inputs)[0];
}

async function findComposerFileInput(root) {
  const scopes = [
    root,
    ...document.querySelectorAll('[role="dialog"], [aria-modal="true"]'),
  ].filter(Boolean);

  for (let attempt = 0; attempt < 12; attempt++) {
    for (const scope of scopes) {
      const input = findComposerFileInputIn(scope);
      if (input) return input;
    }
    const global = findComposerFileInputIn(document);
    if (global) return global;
    await sleep(220);
  }
  return null;
}

async function dropImagesOnComposer(root, files) {
  if (!files.length) return false;
  const targets = [
    root,
    root.querySelector('[data-lexical-editor="true"]'),
    ...root.querySelectorAll('[contenteditable="true"]'),
  ].filter(Boolean);

  const dt = new DataTransfer();
  for (const f of files) dt.items.add(f);

  for (const target of targets) {
    try {
      const ev = new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt });
      if (target.dispatchEvent(ev)) return true;
    } catch {
      /* DragEvent constructor may fail in some builds */
    }
  }
  return false;
}

async function attachImagesToComposer(root, imageUrls) {
  const urls = imageUrls.slice(0, 10);
  if (!urls.length) return 0;

  // Không bấm nút Ảnh/video — tránh hộp thoại Open của Windows.
  const files = [];
  for (let i = 0; i < urls.length; i++) {
    try {
      const blob = await fetchImageBlob(urls[i]);
      const type = blob.type && blob.type.startsWith("image/") ? blob.type : "image/jpeg";
      const ext = type.includes("png") ? "png" : type.includes("webp") ? "webp" : "jpg";
      files.push(new File([blob], `scanpostfb-${i + 1}.${ext}`, { type }));
    } catch (e) {
      console.warn("ScanPostFB image", urls[i], e);
    }
  }

  if (!files.length) {
    showToast("Không tải được ảnh (token CDN hết hạn?) — lưu lại bài bằng nút cam", "err");
    return 0;
  }

  const input = await findComposerFileInput(root);

  if (input) {
    const dt = new DataTransfer();
    for (const f of files) dt.items.add(f);
    input.files = dt.files;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return files.length;
  }

  const dropped = await dropImagesOnComposer(root, files);
  if (dropped) return files.length;

  showToast("Chưa gắn được ảnh — bấm lại nút cam (không bấm Ảnh/video trên FB)", "warn");
  return 0;
}

async function applyComposeFillAndImages(editor, session, root, auto = true) {
  const text = (session.active?.post_text || "").trim();
  const imageUrls = parseImageUrls(session.active?.image_urls);

  if (!text && !imageUrls.length) {
    showToast("Bài đã chọn không có nội dung/ảnh trong DB", "warn");
    return false;
  }

  if (auto && editor.dataset.scanpostfbApplied === "1") return true;

  let textOk = false;
  const snippet = text.slice(0, 48).replace(/\s+/g, " ").trim();
  const already =
    text && editorHasOurText(editor, text) && !editorHasDuplicateBody(editor, text);

  if (text && !already) {
    const replace = !editorLooksEmpty(editor);
    await fillComposeEditor(editor, text, { replace });
    textOk = editorHasOurText(editor, text) || editorTextLen(editor) > 10;
    if (!textOk) {
      try {
        await navigator.clipboard.writeText(text);
        showToast("Chữ: tự điền thất bại — đã copy, Ctrl+V vào ô", "warn");
      } catch {
        /* ignore */
      }
    }
  } else if (text) {
    textOk = editorTextLen(editor) > 10;
  }

  let attached = 0;
  if (imageUrls.length) {
    attached = await attachImagesToComposer(root, imageUrls);
  }

  if (auto && (textOk || attached > 0)) editor.dataset.scanpostfbApplied = "1";

  const parts = [];
  if (textOk) parts.push("đã điền chữ");
  if (attached) parts.push(`đã gắn ${attached} ảnh`);
  else if (imageUrls.length) parts.push(`${imageUrls.length} ảnh (chưa gắn — thử nút cam)`);
  if (parts.length) showToast(`ScanPostFB: ${parts.join(" • ")}`, attached || textOk ? "ok" : "warn");

  if (auto && (textOk || attached > 0)) {
    hideComposeFloat(1800);
  }

  return textOk || attached > 0;
}

function hideComposeFloat(delayMs = 0) {
  const run = () => document.getElementById("scanpostfb-compose-float")?.remove();
  if (delayMs > 0) setTimeout(run, delayMs);
  else run();
}

function mountComposeFloat(session, editor, root) {
  document.getElementById("scanpostfb-compose-float")?.remove();

  const imageUrls = parseImageUrls(session.active?.image_urls);
  const captureId = session.active?.capture_id;

  const wrap = document.createElement("div");
  wrap.id = "scanpostfb-compose-float";
  wrap.className = "scanpostfb-compose-float";
  wrap.dataset.captureId = String(captureId || "");
  wrap.dataset.composeGen = String(++composeAutoGen);

  const bar = document.createElement("div");
  bar.className = "scanpostfb-compose-bar";

  const row = document.createElement("div");
  row.className = "scanpostfb-compose-row";

  const label = document.createElement("span");
  label.className = "scanpostfb-compose-label";
  label.textContent = `ScanPostFB · bài #${captureId}${imageUrls.length ? ` · ${imageUrls.length} ảnh` : ""}`;

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "scanpostfb-compose-close";
  closeBtn.setAttribute("aria-label", "Đóng");
  closeBtn.textContent = "×";
  closeBtn.addEventListener("click", () => wrap.remove());

  row.appendChild(label);
  row.appendChild(closeBtn);
  bar.appendChild(row);

  const fillBtn = document.createElement("button");
  fillBtn.type = "button";
  fillBtn.className = "scanpostfb-compose-fill";
  fillBtn.textContent = "Điền lại bài đã chọn";

  fillBtn.addEventListener("click", async () => {
    fillBtn.disabled = true;
    const liveEditor = findComposeEditorGlobal() || editor;
    liveEditor.dataset.scanpostfbApplied = "";
    await applyComposeFillAndImages(
      liveEditor,
      session,
      findComposeRoot(liveEditor) || root,
      false
    );
    fillBtn.disabled = false;
    hideComposeFloat(1200);
  });

  bar.appendChild(fillBtn);
  wrap.appendChild(bar);
  document.body.appendChild(wrap);
}

function composeDialogSignature(root) {
  if (!root) return "";
  const id = root.getAttribute("aria-labelledby") || "";
  const head = (root.querySelector("h2,h3,[role=heading]")?.textContent || "").slice(0, 40);
  return `${id}|${head}`;
}

function findComposeEditorForAssist() {
  const editor = findComposeEditorGlobal();
  if (!editor) return null;
  if (/^\/groups\//.test(location.pathname)) return editor;
  const dialog = editor.closest('[role="dialog"], [aria-modal="true"]');
  if (!dialog) return null;
  const text = dialog.innerText || "";
  if (/Tạo bài viết|Create post|Thêm vào bài viết|Add to your post/i.test(text)) return editor;
  return null;
}

async function fillComposeFromActive() {
  if (composeBusy) return;

  const editor = findComposeEditorForAssist();
  if (!editor) {
    document.getElementById("scanpostfb-compose-float")?.remove();
    return;
  }

  const root = findComposeRoot(editor);
  if (!root || isAddGroupsDialog(root)) return;

  const sig = composeDialogSignature(root);
  if (editor.dataset.scanpostfbDialogSig !== sig) {
    editor.dataset.scanpostfbDialogSig = sig;
    delete editor.dataset.scanpostfbApplied;
  }

  composeBusy = true;
  try {
    const session = await requestBg("GET_POSTING_SESSION");
    if (!session.ok) {
      warnContextInvalidated(session);
      if (!session.contextInvalid) {
        showToast(`ScanPostFB: ${session.error || "Không đọc được API"}`, "err");
      }
      return;
    }
    if (!session.active?.capture_id) {
      showToast("ScanPostFB: Chọn Hỗ trợ đăng bài (popup/web) trước", "err");
      return;
    }

    rememberHostGroupIfAny();

    const float = document.getElementById("scanpostfb-compose-float");
    const needFloat =
      !float ||
      float.dataset.captureId !== String(session.active.capture_id) ||
      !document.body.contains(float);
    if (needFloat) mountComposeFloat(session, editor, root);

    if (editor.dataset.scanpostfbApplied !== "1") {
      await applyComposeFillAndImages(editor, session, root, true);
    }
  } finally {
    composeBusy = false;
  }
}

function watchComposeDialog() {
  let debounce;
  const schedule = () => {
    clearTimeout(debounce);
    debounce = setTimeout(() => fillComposeFromActive(), 350);
  };
  schedule();
  setInterval(() => fillComposeFromActive(), 2000);
  new MutationObserver(schedule).observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
}

function hangtagCopy(state) {
  if (state === "done") {
    return { text: "Đã đăng bài", title: "Đã ghi đăng nhóm với bài đang chọn" };
  }
  if (state === "blocked") {
    return {
      text: "Không đăng được",
      title: "Nick này bị Facebook chặn mua hoặc bán ở nhóm này",
    };
  }
  return { text: "Chưa đăng bài", title: "Chưa ghi đăng nhóm với bài đang chọn" };
}

function hangtagStateClass(state) {
  if (state === "done" || state === "blocked") return state;
  return "pending";
}

function statusHangtag(state, captureId) {
  const cap = captureId ? `Bài #${captureId} · ` : "";
  const st = hangtagStateClass(state);
  const copy = hangtagCopy(st);
  const wrap = document.createElement("span");
  wrap.className = `scanpostfb-hangtag is-${st}`;
  wrap.title = `${cap}${copy.title}`;
  wrap.setAttribute("aria-label", copy.text);

  const label = document.createElement("span");
  label.className = "scanpostfb-hangtag-text";
  label.textContent = copy.text;

  wrap.appendChild(label);
  return wrap;
}

function elementLabel(el) {
  if (!el) return "";
  return linkDisplayName(el);
}

function isViewGroupControl(el) {
  if (!el) return false;
  const text = (el.innerText || "").replace(/\s+/g, " ").trim();
  const aria = (el.getAttribute?.("aria-label") || "").replace(/\s+/g, " ").trim();
  return isViewGroupLabel(text) || isViewGroupLabel(aria);
}

function countViewControls(node) {
  if (!node?.querySelectorAll) return 0;
  let n = 0;
  for (const el of node.querySelectorAll('a, [role="button"], [role="link"]')) {
    if (!isViewGroupControl(el)) continue;
    n += 1;
    if (n > 1) return n;
  }
  return n;
}

/** Thẻ nhóm nhỏ nhất chứa đúng một nút Xem nhóm — không lấy cả cột danh sách. */
function findSingleGroupCard(start) {
  let node = start?.parentElement || start;
  let single = null;
  for (let i = 0; i < 16 && node && node !== document.body && node !== document.documentElement; i++) {
    if (node.getAttribute?.("role") === "dialog" || node.getAttribute?.("aria-modal") === "true") {
      return null;
    }
    const views = countViewControls(node);
    if (views === 1) single = node;
    else if (views > 1) return single;
    node = node.parentElement;
  }
  return single;
}

function findGroupCard(anchor) {
  return findSingleGroupCard(anchor) || anchor?.parentElement || anchor;
}

function joinsGroupCards(root) {
  const cards = [];
  const seen = new Set();
  const scope = root || document.body;
  for (const el of scope.querySelectorAll('a, [role="button"], [role="link"]')) {
    if (!isViewGroupControl(el)) continue;
    if (isInJoinsSidebar(el)) continue;
    if (el.closest('[role="dialog"], [aria-modal="true"]')) continue;
    const card = findSingleGroupCard(el);
    if (!card || seen.has(card)) continue;
    seen.add(card);
    cards.push(card);
  }
  return cards;
}

function cardGroupRef(card) {
  let id = null;
  let slug = null;
  for (const el of card.querySelectorAll('a[href], [data-hovercard], [ajaxify]')) {
    if (isInJoinsSidebar(el)) continue;
    const raw = el.getAttribute?.("data-hovercard") || el.getAttribute?.("ajaxify") || el.href || "";
    if (/\/groups\/joins|\/members\/|\/member-requests|\/media\/|\/buy_sell|\/chats\//i.test(raw)) {
      continue;
    }
    const hover = String(raw).match(/[?&](?:id|group_id)=(\d{5,})/i);
    if (hover) id = hover[1];
    const ref = parseGroupRef(el.href || raw);
    if (ref?.id) id = ref.id;
    else if (ref?.slug && !slug) slug = ref.slug;
  }
  if (id) return { key: id, id, slug };
  if (slug) return { key: `slug:${slug}`, id: null, slug };
  return null;
}

function cardTitleElement(card) {
  const anchors = [...card.querySelectorAll('a[href*="/groups/"]')];
  const named = anchors.find((a) => {
    const name = elementLabel(a);
    return name.length >= 2 && name.length <= 120 && !isViewGroupLabel(name);
  });
  if (named) return named;
  for (const el of card.querySelectorAll('span[dir="auto"], h2, h3, h4, strong')) {
    const name = (el.innerText || "").replace(/\s+/g, " ").trim();
    if (name.length >= 2 && name.length <= 120 && !isViewGroupLabel(name)) return el;
  }
  return null;
}

function gidSelector(key) {
  const safe = window.CSS?.escape ? CSS.escape(String(key)) : String(key).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  return `[data-scanpostfb-gid="${safe}"]`;
}

function isInJoinsSidebar(anchor) {
  return !!anchor.closest(
    '[role="navigation"], [data-pagelet*="LeftRail"], [data-pagelet*="Sidebar"], [aria-label*="Lối tắt"], [aria-label*="Shortcuts"], [aria-label*="Short"]'
  );
}

function joinsGridRoot() {
  return (
    document.querySelector('[role="main"]') ||
    document.querySelector('[data-pagelet*="Main"]') ||
    document.querySelector('[data-pagelet*="Page"]') ||
    document.body
  );
}

function cardHasViewButton(card) {
  return [...(card?.querySelectorAll('[role="button"], a[role="link"]') || [])].some((b) =>
    /Xem nhóm|View group|Truy cập|Visit/i.test((b.textContent || "").trim())
  );
}

function isJoinsGridTitleLink(anchor) {
  if (!isJoinsUrl()) return false;
  if (isInJoinsSidebar(anchor)) return false;

  const href = anchor.href || "";
  if (/\/groups\/joins|\/members\/|\/member-requests|\/media\/|\/buy_sell|\/chats\//i.test(href)) {
    return false;
  }
  if (!parseGroupRef(href)) return false;

  const name = linkDisplayName(anchor);
  if (isViewGroupLabel(name) || /^\.\.\.$/.test(name)) return false;
  if (name.length > 120) return false;
  if (name.length < 2 && !(anchor.getAttribute("aria-label") || "").trim()) return false;
  return true;
}

function shouldAttachJoinsHangtag(anchor) {
  return isJoinsGridTitleLink(anchor);
}

function notifyMarksUpdated() {
  try {
    document.dispatchEvent(new CustomEvent("scanpostfb-marks-updated"));
  } catch {
    /* ignore */
  }
}

function updateHangtag(el, state, captureId) {
  if (!el) return;
  const cap = captureId ? `Bài #${captureId} · ` : "";
  const st = hangtagStateClass(state);
  const copy = hangtagCopy(st);
  el.className = `scanpostfb-hangtag is-${st}`;
  el.title = `${cap}${copy.title}`;
  const label = el.querySelector(".scanpostfb-hangtag-text");
  if (label) label.textContent = copy.text;
  if (captureId) el.dataset.captureId = String(captureId);
}

async function injectJoinsPage() {
  removeJoinsPageBanners();

  const session = await requestBg("GET_POSTING_SESSION");
  if (session.contextInvalid) {
    warnContextInvalidated(session);
    toastJoinsOnce("ctx-inval", "ScanPostFB: Vừa reload extension — F5 trang joins", "warn");
    return;
  }
  const hasBlocks = Array.isArray(session.blocks) && session.blocks.length > 0;
  if (!session.ok || (!session.active?.capture_id && !hasBlocks)) {
    document.querySelectorAll("[data-scanpostfb-gid]").forEach((el) => el.remove());
    toastJoinsOnce(
      !session.ok ? `err|${session.error || "api"}` : "no-active",
      !session.ok
        ? `ScanPostFB: ${session.error || "Lỗi API"} — backend + token Options, rồi F5`
        : "ScanPostFB: Chưa chọn bài — popup/web → Hỗ trợ đăng bài",
      "warn"
    );
    return;
  }

  const captureId = session.active?.capture_id || "";
  warnMissingFbUser(session);
  applySessionFbUser(session);

  if (captureId) {
    purgeHangtagsForOtherCaptures(captureId);
    toastJoinsActiveSession(captureId, session);

    const sessionDay = sessionDateYmd(session.active.session_date);
    if (sessionDay !== todayLocal()) {
      toastJoinsOnce(
        `day|${captureId}|${sessionDay}`,
        `ScanPostFB: Bài #${captureId} (phiên ${sessionDay}) — mark theo hôm nay ${todayLocal()}. Nên chọn lại Hỗ trợ đăng bài nếu đổi ngày.`,
        "warn"
      );
    }
  }

  indexJoinsPageGroups();
  const root = joinsGridRoot();
  const seen = new Set();

  for (const card of joinsGroupCards(root)) {
    const ref = cardGroupRef(card);
    if (!ref || seen.has(ref.key)) continue;
    const title = cardTitleElement(card);
    if (!title) continue;
    const gname = elementLabel(title);
    const state = joinsHangtagState(ref.id, gname, session);
    if (!state) continue;
    seen.add(ref.key);

    const existing = card.querySelector(gidSelector(ref.key)) || document.querySelector(gidSelector(ref.key));
    if (existing) {
      updateHangtag(existing, state, captureId);
      if (title.nextElementSibling !== existing) title.insertAdjacentElement("afterend", existing);
      continue;
    }

    const badge = statusHangtag(state, captureId);
    badge.setAttribute("data-scanpostfb-gid", ref.key);
    badge.dataset.captureId = String(captureId);
    const titleRow = title.parentElement || title;
    titleRow.style.display = "inline-flex";
    titleRow.style.alignItems = "center";
    titleRow.style.flexWrap = "wrap";
    titleRow.style.gap = "8px";
    titleRow.style.maxWidth = "100%";
    title.insertAdjacentElement("afterend", badge);
  }

  for (const badge of root.querySelectorAll("[data-scanpostfb-gid]")) {
    const gid = badge.getAttribute("data-scanpostfb-gid");
    if (!gid || !seen.has(gid)) badge.remove();
  }

  const tagged = root.querySelectorAll("[data-scanpostfb-gid]").length;
  if (!tagged) {
    toastJoinsOnce(
      `hint|${captureId}`,
      `ScanPostFB: Chưa gắn tag — cuộn danh sách hoặc F5 (bài #${captureId})`,
      "warn"
    );
  }
}

function watchJoinsHangtags() {
  let debounce;
  let busy = false;
  let lastPath = location.pathname;

  const schedule = () => {
    clearTimeout(debounce);
    debounce = setTimeout(async () => {
      if (!isJoinsUrl()) return;
      if (busy) return;
      busy = true;
      try {
        await injectJoinsPage();
      } finally {
        busy = false;
      }
    }, 400);
  };

  const onRoute = () => {
    if (location.pathname !== lastPath) {
      lastPath = location.pathname;
    }
    schedule();
    void checkSellBlock();
  };

  const wrapHistory = (fn) =>
    function (...args) {
      const ret = fn.apply(history, args);
      onRoute();
      return ret;
    };

  schedule();
  setInterval(onRoute, 2000);
  window.addEventListener("popstate", onRoute);
  window.addEventListener("focus", onRoute);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) onRoute();
  });
  document.addEventListener("scanpostfb-marks-updated", onRoute);
  if (!history.__scanpostfbPatched) {
    history.pushState = wrapHistory(history.pushState);
    history.replaceState = wrapHistory(history.replaceState);
    history.__scanpostfbPatched = true;
  }

  new MutationObserver(schedule).observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
}

function injectMarkPostedButton() {
  const m = location.pathname.match(GROUP_PATH);
  if (!m || JOIN_PATH.test(location.pathname)) return;

  const groupId = m[1];
  if (document.getElementById("scanpostfb-mark-group")) return;

  const btn = document.createElement("button");
  btn.id = "scanpostfb-mark-group";
  btn.type = "button";
  btn.className = "scanpostfb-mark-group";
  btn.textContent = "Đã đăng bài vào nhóm này";

  btn.addEventListener("click", async () => {
    btn.disabled = true;
    const groupName =
      document.querySelector("h1")?.innerText?.trim() ||
      document.title.replace(/\s*\|\s*Facebook.*$/i, "").trim();
    const res = await requestBg("MARK_GROUP_POSTED", { groupId, groupName });
    btn.disabled = false;
    if (res.ok) {
      btn.textContent = "✓ Đã ghi nhận";
      btn.classList.add("is-done");
      showToast("Đã đánh dấu đăng — quay lại trang nhóm để xem ✓", "ok");
      notifyMarksUpdated();
    } else {
      warnContextInvalidated(res);
      if (!res.contextInvalid) {
        showToast(res.error || "Lỗi — chọn bài đăng nhóm trước", "err");
      }
    }
  });

  document.body.appendChild(btn);
}

const SELL_BLOCK_RE = /không thể mua hoặc bán|can(?:not|'t) buy or sell/i;
const GROUP_PAGE_SKIP = /^(joins|discover|feed|create|search)$/i;
let sellBlockSavedKey = "";

function groupIdentityFromPage() {
  if (isJoinsPage()) return null;
  const token = location.pathname.match(/^\/groups\/([^/]+)/)?.[1] || "";
  if (!token || GROUP_PAGE_SKIP.test(token)) return null;

  let numeric = /^\d{5,}$/.test(token) ? token : null;
  if (!numeric) {
    const og = document.querySelector('meta[property="og:url"]')?.content || "";
    const canon = document.querySelector('link[rel="canonical"]')?.href || "";
    const found = `${og} ${canon}`.match(/\/groups\/(\d{5,})/);
    if (found) numeric = found[1];
  }

  const name =
    document.querySelector("h1")?.innerText?.trim() ||
    document.title.replace(/\s*\|\s*Facebook.*$/i, "").trim() ||
    "";
  if (!name || /^facebook$/i.test(name)) return null;
  const norm = normalizeGroupName(name);
  if (!norm) return null;

  return {
    groupId: numeric || `name:${norm}`,
    groupIds: numeric ? [`name:${norm}`] : [],
    groupName: name,
  };
}

function pageLooksSellBlocked() {
  const text = (document.body?.innerText || "").slice(0, 24000);
  return SELL_BLOCK_RE.test(text);
}

async function checkSellBlock() {
  if (isJoinsPage()) return;
  if (!/^\/groups\/[^/]+/.test(location.pathname)) return;
  if (!pageLooksSellBlocked()) return;
  const ident = groupIdentityFromPage();
  if (!ident) return;
  const key = ident.groupId;
  if (sellBlockSavedKey === key) return;
  const res = await requestBg("MARK_GROUP_BLOCKED", {
    groupId: ident.groupId,
    groupIds: ident.groupIds,
    groupName: ident.groupName,
  });
  if (!res.ok) return;
  sellBlockSavedKey = key;
  showToast("Đã lưu: nhóm này nick hiện tại không đăng được", "warn");
}

function watchSellBlock() {
  let timer;
  const run = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void checkSellBlock(), 900);
  };
  run();
  const obs = new MutationObserver(() => {
    if (isJoinsPage() || !/^\/groups\/[^/]+/.test(location.pathname)) return;
    run();
  });
  obs.observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener("popstate", run);
}

function boot() {
  watchAddGroupsModal();
  watchAddGroupsDone();
  watchComposeDialog();
  watchJoinsHangtags();
  watchSellBlock();
  watchFacebookAccountSwitch();
  rememberHostGroupIfAny();

  if (GROUP_PATH.test(location.pathname) && !JOIN_PATH.test(location.pathname)) {
    injectMarkPostedButton();
    const obs = new MutationObserver(() => injectMarkPostedButton());
    obs.observe(document.documentElement, { childList: true, subtree: true });
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot);
} else {
  boot();
}