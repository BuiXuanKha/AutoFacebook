/** Chuẩn hoá URL profile Facebook */
export function normalizeProfileUrl(raw) {
  if (!raw || typeof raw !== "string") return null;
  let url = raw.trim();
  if (url.startsWith("//")) url = `https:${url}`;
  if (!url.startsWith("http")) url = `https://${url}`;
  try {
    const u = new URL(url);
    if (!u.hostname.includes("facebook.com")) return null;
    u.hostname = "www.facebook.com";
    u.protocol = "https:";
    u.hash = "";
    const drop = ["__tn__", "ref", "sk", "mibextid"];
    drop.forEach((k) => u.searchParams.delete(k));
    let path = u.pathname.replace(/\/+$/, "") || "";
    if (path === "/profile.php" && u.searchParams.get("id")) {
      return `https://www.facebook.com/profile.php?id=${u.searchParams.get("id")}`;
    }
    return `https://www.facebook.com${path}`;
  } catch {
    return null;
  }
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

/**
 * Link bài Facebook về một dạng ổn định.
 * /posts/ và /permalink/ bỏ query. permalink.php chỉ giữ story_fbid và id.
 * URL bịa #scanpostfb-… không dùng làm khóa.
 */
export function normalizePostUrl(raw) {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || /#scanpostfb-\d+/i.test(trimmed)) return null;
  let url = trimmed;
  if (url.startsWith("//")) url = `https:${url}`;
  if (!url.startsWith("http")) url = `https://${url}`;
  try {
    const u = new URL(url);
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

/** Số VN → dạng 0xxxxxxxxx (10–11 số) */
export function normalizePhone(raw) {
  if (!raw) return null;
  let digits = String(raw).replace(/\D/g, "");
  if (digits.startsWith("84")) digits = `0${digits.slice(2)}`;
  if (!digits.startsWith("0")) return null;
  if (digits.length < 10 || digits.length > 11) return null;
  return digits;
}

export function extractAndNormalizePhones(list) {
  const set = new Set();
  for (const p of list || []) {
    const n = normalizePhone(p);
    if (n) set.add(n);
  }
  return [...set];
}

export function mergePhoneArrays(a, b) {
  return [...new Set([...(a || []), ...(b || [])])];
}