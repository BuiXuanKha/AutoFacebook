const INJECTED = "data-scanpostfb-injected";

const PHONE_REGEX =
  /(?:\+?84|0)(?:[\s.\-_]*\d){8,12}|(?:\+84|0)\d{9,10}/g;

const SKIP_PATH =
  /\/(posts|photo|photos|videos|reel|watch|groups|hashtag|share|stories|events|comment|comments)\//i;

const ACTION_LABELS = /^(Thích|Like|Bình luận|Comment|Chia sẻ|Share)$/i;

function extractPhones(text) {
  if (!text) return [];
  const raw = text.match(PHONE_REGEX) || [];
  const normalized = new Set();
  for (const r of raw) {
    let d = r.replace(/\D/g, "");
    if (d.startsWith("84")) d = `0${d.slice(2)}`;
    if (d.startsWith("0") && d.length >= 10 && d.length <= 11) normalized.add(d);
  }
  return [...normalized];
}

function expandSeeMore(article) {
  for (const el of article.querySelectorAll('[role="button"]')) {
    const t = (el.textContent || "").trim();
    if (t === "Xem thêm" || t === "See more" || t === "See More") {
      try {
        el.click();
      } catch {
        /* ignore */
      }
    }
  }
}

/** /groups/{nhóm}/user/{id số} là người đăng trong nhóm, không phải link nhóm. */
function groupMemberId(href) {
  try {
    const u = new URL(href, "https://www.facebook.com");
    if (!u.hostname.includes("facebook.com")) return null;
    const m = u.pathname.match(/\/groups\/[^/]+\/user\/(\d{5,})\/?$/i);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

function isProfileLink(href) {
  if (!href) return false;
  if (groupMemberId(href)) return true;
  if (SKIP_PATH.test(href)) return false;
  if (href.includes("comment_id=") || href.includes("reply_comment_id")) return false;
  try {
    const u = new URL(href, "https://www.facebook.com");
    if (!u.hostname.includes("facebook.com")) return false;
    const path = u.pathname;
    if (!path || path === "/" || path.startsWith("/share")) return false;
    if (path === "/profile.php" && u.searchParams.get("id")) return true;
    const seg = path.split("/").filter(Boolean)[0];
    if (!seg) return false;
    if (["pages", "people", "marketplace", "gaming", "help", "l", "login"].includes(seg)) {
      return false;
    }
    if (path.includes("/posts/") || path.includes("/photos/")) return false;
    return true;
  } catch {
    return false;
  }
}

function profileAnchorsIn(root) {
  return [...root.querySelectorAll('a[href]')].filter((a) => isProfileLink(a.href));
}

/** Giữ id của profile.php. Vanity URL bỏ query theo dõi (__tn__, ref, …). */
function profileUrlForSave(href) {
  try {
    const u = new URL(href, "https://www.facebook.com");
    if (!u.hostname.includes("facebook.com")) return null;
    const path = u.pathname.replace(/\/+$/, "") || "";
    const memberId = groupMemberId(href);
    if (memberId) return `https://www.facebook.com/profile.php?id=${memberId}`;
    const id = u.searchParams.get("id");
    if (path === "/profile.php" && id && /^\d{5,}$/.test(id)) {
      return `https://www.facebook.com/profile.php?id=${id}`;
    }
    if (!path || path === "/" || path === "/profile.php") return null;
    return `https://www.facebook.com${path}`;
  } catch {
    return null;
  }
}

function getAuthorInfo(article) {
  const author = findPostHeaderAuthorLink(article) || findNameAnchor(article);
  if (!author) return { profileUrl: null, displayName: null };
  const href = profileUrlForSave(author.href);
  const name = (author.innerText || author.textContent || author.getAttribute("aria-label") || "")
    .replace(/\s+/g, " ")
    .trim();
  return { profileUrl: href, displayName: name || null };
}

function getPostText(article) {
  const main = article.querySelector(
    '[data-ad-preview="message"], [data-ad-comet-preview="message"]'
  );
  if (main) {
    const t = (main.innerText || "").trim();
    if (t.length > 5) return t;
  }
  const parts = [];
  for (const el of article.querySelectorAll('div[dir="auto"]')) {
    const t = (el.innerText || "").trim();
    if (t.length < 15 || parts.includes(t)) continue;
    if (/^(thích|like|bình luận|comment|chia sẻ|share)$/i.test(t)) continue;
    parts.push(t);
    if (parts.length >= 3) break;
  }
  if (parts.length) return parts.join("\n");
  return (article.innerText || "").slice(0, 8000);
}

function isTrackingParam(key) {
  return (
    key === "comment_id" ||
    key === "reply_comment_id" ||
    key === "__tn__" ||
    key === "ref" ||
    key === "mibextid" ||
    key === "sk" ||
    key === "paipv" ||
    key === "eav" ||
    key === "_rdr" ||
    key === "hc_ref" ||
    key === "rdid" ||
    key.startsWith("__cft__") ||
    key.startsWith("__tn") ||
    key.startsWith("__xts")
  );
}

/** Cùng quy tắc với normalizePostUrl ở backend/src/normalize.js */
function postUrlForSave(href) {
  if (!href || /#scanpostfb-\d+/i.test(href)) return null;
  try {
    const u = new URL(href, "https://www.facebook.com");
    if (!u.hostname.includes("facebook.com")) return null;
    const path = u.pathname.replace(/\/+$/, "") || "";
    if (!path || path === "/") return null;

    if (path === "/permalink.php" || path === "/story.php") {
      const story = u.searchParams.get("story_fbid");
      if (!story) return null;
      const id = u.searchParams.get("id");
      const q = new URLSearchParams();
      q.set("story_fbid", story);
      if (id) q.set("id", id);
      return `https://www.facebook.com${path}?${q.toString()}`;
    }

    if (
      /\/posts\/[^/]+$/i.test(path) ||
      /\/permalink\/[^/]+$/i.test(path) ||
      /\/videos\/[^/]+$/i.test(path)
    ) {
      return `https://www.facebook.com${path}`;
    }

    const multi = u.searchParams.get("multi_permalinks");
    if (multi && /^\d+$/.test(multi)) {
      return `https://www.facebook.com${path}?multi_permalinks=${multi}`;
    }

    const looksLikePost =
      path.includes("/posts/") ||
      path.includes("/permalink/") ||
      u.searchParams.has("story_fbid");
    if (!looksLikePost) return null;

    for (const key of [...u.searchParams.keys()]) {
      if (isTrackingParam(key)) u.searchParams.delete(key);
    }
    const q = u.searchParams.toString();
    return `https://www.facebook.com${path}${q ? `?${q}` : ""}`;
  } catch {
    return null;
  }
}

function getPostUrl(article) {
  for (const a of article.querySelectorAll("a[href]")) {
    const href = a.href || "";
    if (
      href.includes("/posts/") ||
      href.includes("story_fbid") ||
      href.includes("/permalink/") ||
      href.includes("multi_permalinks")
    ) {
      const clean = postUrlForSave(href);
      if (clean) return clean;
    }
  }
  return null;
}

function showToast(message, kind = "ok") {
  if (globalThis.__scanpostfbShowToast) {
    globalThis.__scanpostfbShowToast(message, kind);
    return;
  }
  console.warn("[ScanPostFB]", message);
}

function copyButtonSvg() {
  return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <rect x="8" y="8" width="12" height="14" rx="2" stroke="currentColor" stroke-width="2"/>
    <path d="M6 6h10v12H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z" stroke="currentColor" stroke-width="2"/>
  </svg>`;
}

function largestFromSrcset(srcset) {
  if (!srcset) return null;
  let best = null;
  let bestScore = 0;
  for (const part of srcset.split(",")) {
    const bits = part.trim().split(/\s+/);
    const url = bits[0];
    if (!url) continue;
    const w = parseInt(bits[1], 10) || 0;
    const score = w || url.length;
    if (score >= bestScore) {
      bestScore = score;
      best = url;
    }
  }
  return best;
}

function normalizeImageUrl(raw) {
  if (!raw || typeof raw !== "string") return null;
  const s = raw.trim();
  if (!s.startsWith("http")) return null;
  if (/emoji|safe_image|static\.xx|sticker|rsrc\.php|\.gif\?/i.test(s)) return null;
  if (!/fbcdn|scontent|cdninstagram|facebook\.com/i.test(s)) return null;
  return s;
}

/** Chỉ lấy ảnh trong phần thân bài (trên hàng Thích/Bình luận), bỏ avatar & ảnh comment */
function getPostImageBounds(article) {
  const msg = article.querySelector(
    '[data-ad-preview="message"], [data-ad-comet-preview="message"]'
  );
  const actionRow = findActionBarRow(article);
  const aRect = article.getBoundingClientRect();
  const top = (msg ? msg.getBoundingClientRect().top : aRect.top) - 48;
  let bottom = aRect.bottom;
  if (actionRow) bottom = actionRow.getBoundingClientRect().top + 4;
  return { top, bottom, msgTop: msg ? msg.getBoundingClientRect().top : aRect.top };
}

function isPostAttachmentImage(node, bounds) {
  const r = node.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const cy = (r.top + r.bottom) / 2;
  if (cy < bounds.top || cy > bounds.bottom) return false;
  if (r.width < 72 && r.height < 72 && cy < bounds.msgTop + 8) return false;
  return true;
}

function collectImgUrl(img) {
  return (
    normalizeImageUrl(img.currentSrc) ||
    normalizeImageUrl(img.src) ||
    normalizeImageUrl(largestFromSrcset(img.getAttribute("srcset")))
  );
}

async function warmPostImages(article) {
  try {
    article.scrollIntoView({ block: "center", behavior: "auto" });
  } catch {
    /* ignore */
  }
  for (const img of article.querySelectorAll('img[loading="lazy"]')) {
    img.loading = "eager";
  }
  await new Promise((r) => setTimeout(r, 700));
}

function getPostImages(article) {
  const urls = new Set();
  const bounds = getPostImageBounds(article);

  for (const img of article.querySelectorAll("img")) {
    if (!isPostAttachmentImage(img, bounds)) continue;
    const url = collectImgUrl(img);
    if (url) urls.add(url);
  }

  for (const el of article.querySelectorAll('[role="img"]')) {
    if (!isPostAttachmentImage(el, bounds)) continue;
    const style = el.getAttribute("style") || "";
    const m = style.match(/url\(["']?([^"')]+)/i);
    const url = m ? normalizeImageUrl(m[1]) : null;
    if (url) urls.add(url);
  }

  for (const a of article.querySelectorAll('a[href*="/photo"], a[href*="/photos/"]')) {
    if (!isPostAttachmentImage(a, bounds)) continue;
    const img = a.querySelector("img");
    const url = img ? collectImgUrl(img) : null;
    if (url) urls.add(url);
  }

  for (const link of article.querySelectorAll('link[rel="preload"][as="image"][href]')) {
    const url = normalizeImageUrl(link.href);
    if (url) urls.add(url);
  }

  return [...urls].slice(0, 20);
}

function buildPayload(article) {
  const { profileUrl, displayName } = getAuthorInfo(article);
  const postText = getPostText(article);
  return {
    profile_url: profileUrl,
    display_name: displayName,
    phones: extractPhones(postText),
    post_text: postText.slice(0, 15000),
    post_url: getPostUrl(article),
    image_urls: getPostImages(article),
    source: "facebook_extension",
  };
}

let postSaveChain = Promise.resolve();
let postSaveDepth = 0;

function enqueuePostSave(task) {
  postSaveDepth += 1;
  const queued = postSaveDepth > 1;
  postSaveChain = postSaveChain.then(task, task).finally(() => {
    postSaveDepth -= 1;
  });
  return queued;
}

function saveArticle(article, btn, shiftKey) {
  showToast("GPT đang làm sạch bài — chờ vài giây…", "ok");
  const finish = () => {
    btn.disabled = false;
    btn.classList.remove("autofb-copy-btn--busy");
  };

  return (async () => {
    try {
      expandSeeMore(article);
      await warmPostImages(article);
      const payload = buildPayload(article);
      if (!payload.profile_url) {
        showToast("Không đọc được link profile — thử refresh trang", "err");
        return;
      }
      if (!chrome.runtime?.id) {
        showToast("Extension vừa reload — F5 Facebook rồi bấm lại nút cam", "warn");
        return;
      }
      await new Promise((resolve) => {
        chrome.runtime.sendMessage({ type: "SAVE_LAND_OWNER", payload }, (res) => {
          if (chrome.runtime.lastError || !res?.ok) {
            const raw = res?.error || chrome.runtime.lastError?.message || "Lỗi lưu";
            const err = /invalidated/i.test(raw)
              ? "Extension vừa reload — F5 Facebook rồi thử lại"
              : raw;
            if (shiftKey) {
              const preview = [
                payload.display_name,
                payload.profile_url,
                (payload.phones || []).join(", ") || "(không có SĐT)",
              ].join("\n");
              navigator.clipboard?.writeText(preview);
              showToast(`API lỗi — đã copy (Shift)\n${err}`, "warn");
            } else {
              showToast(`${err}. Shift+click để copy tạm`, "err");
            }
            resolve();
            return;
          }
          const st = res.data.status === "created" ? "Đã lưu DB (mới)" : "Đã lưu DB (cập nhật)";
          const captureNote =
            res.data.capture_status === "updated" ? "\nBài đã có — đã cập nhật, không tạo thêm" : "";
          const phones = (payload.phones || []).join(", ");
          const gptPart = res.data.gpt_refined ? "\nĐã lưu bản GPT vào DB" : "";
          showToast(`${st}${gptPart}${captureNote}`, res.data.phone_warning ? "warn" : "ok");
          if (payload.post_url) {
            savedPostUrls.add(payload.post_url);
            markSavedHangtag(article);
          }
          const clip = [payload.display_name, payload.profile_url, phones].filter(Boolean).join(" | ");
          navigator.clipboard?.writeText(clip).catch(() => {});
          resolve();
        });
      });
    } catch (err) {
      showToast(err?.message || "Lỗi lưu bài", "err");
    } finally {
      finish();
    }
  })();
}

function createCopyButton(article) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "autofb-copy-btn";
  btn.title = "Lưu bài viết";
  btn.setAttribute("aria-label", "Lưu bài viết");
  btn.innerHTML = copyButtonSvg();

  btn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (btn.disabled) return;
    btn.disabled = true;
    btn.classList.add("autofb-copy-btn--busy");
    const shiftKey = e.shiftKey;
    const queued = enqueuePostSave(() => saveArticle(article, btn, shiftKey));
    if (queued) showToast("Đã xếp hàng — sẽ lưu sau bài đang chạy", "ok");
  });

  return btn;
}

function findNameAnchor(article) {
  const articleTop = article.getBoundingClientRect().top;
  const anchors = profileAnchorsIn(article);
  let best = null;
  let bestDist = Infinity;
  for (const a of anchors) {
    const text = (a.innerText || a.textContent || "").replace(/\s+/g, " ").trim();
    if (!text || text.length > 120) continue;
    const dist = Math.abs(a.getBoundingClientRect().top - articleTop);
    if (dist < bestDist && dist < 160) {
      bestDist = dist;
      best = a;
    }
  }
  return best || anchors.find((a) => (a.innerText || "").trim().length) || null;
}

/** Tên người đăng nằm phía trên khối nội dung bài */
function findPostHeaderAuthorLink(article) {
  const msg = article.querySelector(
    '[data-ad-preview="message"], [data-ad-comet-preview="message"]'
  );
  const anchors = profileAnchorsIn(article);
  if (!anchors.length) return null;
  if (!msg) return findNameAnchor(article);

  const msgTop = msg.getBoundingClientRect().top;
  const headerLinks = anchors.filter((a) => {
    const r = a.getBoundingClientRect();
    if (r.height < 1) return false;
    if (r.top > msgTop + 8) return false;
    const text = (a.innerText || "").trim();
    return text && text.length <= 80;
  });
  if (!headerLinks.length) return findNameAnchor(article);
  headerLinks.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
  return headerLinks[0];
}

function hasPostActionBar(article) {
  return [...article.querySelectorAll('[role="button"]')].some((b) =>
    ACTION_LABELS.test((b.textContent || "").trim())
  );
}

/** Bỏ qua bình luận / ô nhỏ; ưu tiên bài có nội dung hoặc Thích-Bình luận-Chia sẻ */
function isMainPostUnit(article) {
  if (!(article instanceof HTMLElement)) return false;
  if (article.getBoundingClientRect().height < 72) return false;

  const outer = article.parentElement?.closest('[role="article"]');
  if (outer && outer !== article) {
    const outerMsg = outer.querySelector(
      '[data-ad-preview="message"], [data-ad-comet-preview="message"]'
    );
    if (outerMsg) return false;
  }

  const msg = article.querySelector(
    '[data-ad-preview="message"], [data-ad-comet-preview="message"]'
  );
  if (msg) return true;
  if (hasPostActionBar(article) && article.getBoundingClientRect().height >= 180) return true;
  return false;
}

function isCommentRow(article) {
  if (article.querySelector('[data-ad-preview="message"], [data-ad-comet-preview="message"]')) {
    return false;
  }
  if (hasPostActionBar(article)) return false;
  if (article.getBoundingClientRect().height < 220) return true;
  const inCommentList = article.closest('ul, [aria-label*="comment" i], [aria-label*="Bình luận" i]');
  return !!inCommentList;
}

function findActionBarRow(article) {
  const buttons = [...article.querySelectorAll('[role="button"]')];
  for (const btn of buttons) {
    if (!ACTION_LABELS.test((btn.textContent || "").trim())) continue;
    let row = btn.parentElement;
    for (let i = 0; i < 4 && row; i++) {
      const count = [...row.querySelectorAll('[role="button"]')].filter((b) =>
        ACTION_LABELS.test((b.textContent || "").trim())
      ).length;
      if (count >= 2) return row;
      row = row.parentElement;
    }
  }
  return null;
}

function injectMountPoint(article) {
  const author = findPostHeaderAuthorLink(article);
  if (author?.parentElement) {
    return { parent: author.parentElement, after: author, mode: "inline" };
  }

  const h = article.querySelector("h4 a[href], h3 a[href], span a[href]");
  if (h?.parentElement && isProfileLink(h.href)) {
    return { parent: h.parentElement, after: h, mode: "inline" };
  }

  const actionRow = findActionBarRow(article);
  if (actionRow) {
    return { parent: actionRow, after: null, mode: "action" };
  }

  const msg = article.querySelector(
    '[data-ad-preview="message"], [data-ad-comet-preview="message"]'
  );
  if (msg?.parentElement) {
    return { parent: msg.parentElement, after: null, mode: "float" };
  }

  if (profileAnchorsIn(article).length) {
    return { parent: article, after: null, mode: "float" };
  }
  return null;
}

function collectPostContainers() {
  const roots = new Set();

  document
    .querySelectorAll('[data-ad-preview="message"], [data-ad-comet-preview="message"]')
    .forEach((msg) => {
      const article = msg.closest('[role="article"]');
      if (article) roots.add(article);
      let parent = msg.parentElement;
      for (let depth = 0; depth < 28 && parent && parent !== document.body; depth++) {
        if (hasPostActionBar(parent) || parent.getAttribute("role") === "article") {
          roots.add(parent);
          break;
        }
        parent = parent.parentElement;
      }
    });

  document.querySelectorAll('[role="article"]').forEach((el) => {
    if (isMainPostUnit(el)) roots.add(el);
  });

  return [...roots].filter((el) => isMainPostUnit(el) && !isCommentRow(el));
}

function attachButton(wrap, article, mount) {
  wrap.appendChild(createCopyButton(article));
  if (mount.mode === "float") {
    article.classList.add("autofb-post-root");
    article.appendChild(wrap);
    return;
  }
  if (mount.mode === "action") {
    mount.parent.appendChild(wrap);
    return;
  }
  if (mount.after) {
    mount.after.insertAdjacentElement("afterend", wrap);
  } else {
    mount.parent.appendChild(wrap);
  }
}

function injectIntoArticle(article) {
  if (!(article instanceof HTMLElement)) return;
  if (isCommentRow(article)) return;
  if (!isMainPostUnit(article)) return;
  if (article.querySelector(".autofb-copy-btn")) return;

  // Facebook vẽ lại thân bài thì nút mất, cờ cũ vẫn còn — gỡ cờ và gắn lại.
  article.removeAttribute(INJECTED);
  article.querySelectorAll(".autofb-copy-wrap").forEach((el) => el.remove());

  const mount = injectMountPoint(article);
  if (!mount) return;

  article.setAttribute(INJECTED, "1");

  const wrap = document.createElement("span");
  let cls = "autofb-copy-wrap";
  if (mount.mode === "float") cls += " autofb-copy-wrap--float";
  if (mount.mode === "action") cls += " autofb-copy-wrap--action";
  wrap.className = cls;

  attachButton(wrap, article, mount);
}

const savedPostUrls = new Set();
const checkedPostUrls = new Set();
let lookupBusy = false;

function markSavedHangtag(article) {
  if (!(article instanceof HTMLElement)) return;
  const wrap = article.querySelector(".autofb-copy-wrap");
  if (!wrap || wrap.querySelector(".autofb-saved-tag")) return;
  const tag = document.createElement("span");
  tag.className = "autofb-saved-tag";
  tag.textContent = "Đã lưu";
  tag.title = "Bài này đã có trong danh sách";
  wrap.appendChild(tag);
}

function askExtension(type, payload = {}) {
  return new Promise((resolve) => {
    try {
      if (!chrome.runtime?.id) {
        resolve({ ok: false, error: "Extension vừa reload" });
        return;
      }
      chrome.runtime.sendMessage({ type, ...payload }, (res) => {
        const err = chrome.runtime.lastError;
        if (err) {
          resolve({ ok: false, error: err.message || String(err) });
          return;
        }
        resolve(res || { ok: false });
      });
    } catch (e) {
      resolve({ ok: false, error: e?.message || String(e) });
    }
  });
}

async function refreshSavedTags() {
  const articles = collectPostContainers();
  const pending = [];
  for (const article of articles) {
    const url = getPostUrl(article);
    if (!url) continue;
    article.dataset.scanpostfbPostUrl = url;
    if (savedPostUrls.has(url)) {
      markSavedHangtag(article);
      continue;
    }
    if (!checkedPostUrls.has(url)) pending.push(url);
  }
  if (!pending.length || lookupBusy) return;

  const unique = [...new Set(pending)].slice(0, 80);
  unique.forEach((url) => checkedPostUrls.add(url));
  lookupBusy = true;
  try {
    const res = await askExtension("LOOKUP_SAVED_POSTS", { urls: unique });
    if (!res?.ok) {
      unique.forEach((url) => checkedPostUrls.delete(url));
      return;
    }
    for (const url of res.saved || []) savedPostUrls.add(url);
    for (const article of collectPostContainers()) {
      const url = article.dataset.scanpostfbPostUrl || getPostUrl(article);
      if (url && savedPostUrls.has(url)) markSavedHangtag(article);
    }
  } finally {
    lookupBusy = false;
  }
}

let scanScheduled = false;
function scan() {
  scanScheduled = false;
  collectPostContainers().forEach(injectIntoArticle);
  void refreshSavedTags();
}

function scheduleScan() {
  if (scanScheduled) return;
  scanScheduled = true;
  requestAnimationFrame(scan);
}

function boot() {
  const observer = new MutationObserver(scheduleScan);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  scheduleScan();
  setInterval(scheduleScan, 2000);
  window.addEventListener("scroll", scheduleScan, { passive: true });
  console.info("[ScanPostFB] v1.0.53 — quét bài đăng (không gắn vào bình luận).");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot);
} else {
  boot();
}