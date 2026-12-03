import {
  collapseRepeatedDocument,
  dedupePostBody,
  refineCapturePost,
  stripContactNoise,
} from "./refinePost.js";

export function stripHashtags(text) {
  if (!text) return "";
  return text
    .replace(/#[\w\u00C0-\u1EF9][\w\u00C0-\u1EF9_\d]*/gi, "")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function appendContactLine(text) {
  const line = (process.env.POSTING_CONTACT_LINE || "").trim();
  const base = (text || "").trim();
  if (!line) return base;
  if (!base) return line;
  const probe = line.slice(0, Math.min(24, line.length)).toLowerCase();
  if (probe && base.toLowerCase().includes(probe)) return base;
  return `${base}\n\n${line}`;
}

export function bodyForPosting({ post_text_refined, post_text }) {
  const refined = (post_text_refined || "").trim();
  if (refined) return refined;
  const core = stripHashtags(stripContactNoise((post_text || "").trim()));
  return appendContactLine(core);
}

/** GPT làm sạch ngay khi lưu bài — bỏ liên hệ/hashtag chủ gốc, thêm liên hệ POSTING_CONTACT_LINE */
export async function refineForSave({ postText, ownerName }) {
  let body = await refineCapturePost({ postText, ownerName });
  body = stripHashtags(stripContactNoise(body));
  body = dedupePostBody(body);
  body = appendContactLine(body);
  body = collapseRepeatedDocument(body);
  return body;
}