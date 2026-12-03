import { Router } from "express";
import { query } from "../db.js";
import { bodyForPosting } from "../postingText.js";
import { refineForSave } from "../postingText.js";

const router = Router();

function todayInDb() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });
}

function normalizeFbUserId(raw) {
  const id = String(raw || "").trim();
  if (!id) return null;
  if (!/^\d{5,20}$/.test(id)) return null;
  return id;
}

router.get("/active", async (_req, res) => {
  try {
    const row = await query(
      `SELECT s.capture_id, s.session_date, s.updated_at,
        cap.post_text, cap.post_text_refined, cap.post_text_refined_at,
        cap.post_url, cap.image_urls,
        c.display_name, c.profile_url
       FROM active_posting_session s
       LEFT JOIN captures cap ON cap.id = s.capture_id
       LEFT JOIN contacts c ON c.id = cap.contact_id
       WHERE s.id = 1`
    );
    if (!row.rows.length) {
      return res.json({ active: null });
    }
    const s = row.rows[0];
    const postOriginal = s.post_text;
    const postRefined = s.post_text_refined;
    const postCore = (postRefined || postOriginal || "").trim() || null;
    const postForPosting = postCore ? bodyForPosting(s) : null;
    res.json({
      active: s.capture_id
        ? {
            capture_id: s.capture_id,
            session_date: s.session_date,
            updated_at: s.updated_at,
            post_text: postForPosting,
            post_text_body: postCore,
            post_text_original: postOriginal,
            post_text_refined: postRefined,
            post_text_refined_at: s.post_text_refined_at,
            post_url: s.post_url,
            image_urls: s.image_urls,
            display_name: s.display_name,
            profile_url: s.profile_url,
          }
        : null,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Lỗi server" });
  }
});

router.put("/active", async (req, res) => {
  try {
    const captureId = parseInt(req.body.capture_id, 10);
    if (!captureId) {
      return res.status(400).json({ error: "capture_id không hợp lệ" });
    }
    const cap = await query(
      `SELECT cap.id, cap.post_text, cap.post_text_refined, c.display_name
       FROM captures cap
       LEFT JOIN contacts c ON c.id = cap.contact_id
       WHERE cap.id = $1`,
      [captureId]
    );
    if (cap.rows.length === 0) {
      return res.status(404).json({ error: "Không tìm thấy bài đã lưu" });
    }
    const row = cap.rows[0];
    if (!(row.post_text_refined || "").trim() && (row.post_text || "").trim()) {
      try {
        const refined = await refineForSave({
          postText: row.post_text,
          ownerName: row.display_name,
        });
        await query(
          `UPDATE captures SET post_text_refined = $2, post_text_refined_at = NOW() WHERE id = $1`,
          [captureId, refined]
        );
      } catch (e) {
        console.warn("GPT refine khi chọn active:", e.message);
      }
    }
    const today = todayInDb();
    await query(
      `INSERT INTO active_posting_session (id, capture_id, session_date, updated_at)
       VALUES (1, $1, $2, NOW())
       ON CONFLICT (id) DO UPDATE SET
         capture_id = EXCLUDED.capture_id,
         session_date = EXCLUDED.session_date,
         updated_at = NOW()`,
      [captureId, today]
    );
    const fresh = await query(
      `SELECT post_text, post_text_refined FROM captures WHERE id = $1`,
      [captureId]
    );
    const postingText = bodyForPosting(fresh.rows[0] || {});
    res.json({
      ok: true,
      capture_id: captureId,
      session_date: today,
      post_text: postingText,
      post_text_refined: fresh.rows[0]?.post_text_refined || null,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Lỗi server" });
  }
});

router.get("/group-marks", async (req, res) => {
  try {
    const captureId = parseInt(req.query.capture_id, 10);
    const date = (req.query.date || todayInDb()).slice(0, 10);
    const fbUserId = normalizeFbUserId(req.query.fb_user_id);
    if (!captureId) {
      return res.status(400).json({ error: "capture_id bắt buộc" });
    }
    if (!fbUserId) {
      return res.status(400).json({ error: "fb_user_id bắt buộc (đăng nhập Facebook)" });
    }
    const rows = await query(
      `SELECT group_id, group_name, posted_at, fb_user_id FROM group_post_marks
       WHERE capture_id = $1 AND posted_date = $2::date AND fb_user_id = $3
       ORDER BY posted_at DESC`,
      [captureId, date, fbUserId]
    );
    res.json({ items: rows.rows, fb_user_id: fbUserId });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Lỗi server" });
  }
});

router.get("/group-blocks", async (req, res) => {
  try {
    const fbUserId = normalizeFbUserId(req.query.fb_user_id);
    if (!fbUserId) {
      return res.status(400).json({ error: "fb_user_id bắt buộc (đăng nhập Facebook)" });
    }
    const rows = await query(
      `SELECT group_id, group_name, created_at
       FROM group_blocks
       WHERE fb_user_id = $1
       ORDER BY created_at DESC`,
      [fbUserId]
    );
    res.json({ items: rows.rows, fb_user_id: fbUserId });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Lỗi server" });
  }
});

router.post("/group-blocks", async (req, res) => {
  try {
    const fbUserId = normalizeFbUserId(req.body.fb_user_id);
    const groupName = (req.body.group_name || "").trim() || null;
    const ids = [];
    const primary = String(req.body.group_id || "").trim();
    if (primary) ids.push(primary);
    for (const raw of Array.isArray(req.body.group_ids) ? req.body.group_ids : []) {
      const id = String(raw || "").trim();
      if (id && !ids.includes(id)) ids.push(id);
    }
    if (!fbUserId) {
      return res.status(400).json({ error: "fb_user_id bắt buộc (đăng nhập Facebook)" });
    }
    if (!ids.length) {
      return res.status(400).json({ error: "group_id bắt buộc" });
    }
    for (const groupId of ids) {
      await query(
        `INSERT INTO group_blocks (fb_user_id, group_id, group_name)
         VALUES ($1, $2, $3)
         ON CONFLICT (fb_user_id, group_id) DO UPDATE SET
           group_name = COALESCE(EXCLUDED.group_name, group_blocks.group_name)`,
        [fbUserId, groupId, groupName]
      );
    }
    res.status(201).json({ ok: true, fb_user_id: fbUserId, group_ids: ids });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Lỗi server" });
  }
});

router.post("/group-marks", async (req, res) => {
  try {
    const captureId = parseInt(req.body.capture_id, 10);
    const groupId = String(req.body.group_id || "").trim();
    const groupName = (req.body.group_name || "").trim() || null;
    const date = (req.body.posted_date || todayInDb()).slice(0, 10);
    const fbUserId = normalizeFbUserId(req.body.fb_user_id);

    if (!captureId || !groupId) {
      return res.status(400).json({ error: "capture_id và group_id bắt buộc" });
    }
    if (!fbUserId) {
      return res.status(400).json({ error: "fb_user_id bắt buộc (đăng nhập Facebook)" });
    }

    await query(
      `INSERT INTO group_post_marks (capture_id, group_id, group_name, posted_date, fb_user_id)
       VALUES ($1, $2, $3, $4::date, $5)
       ON CONFLICT (capture_id, group_id, posted_date, fb_user_id) DO UPDATE SET
         group_name = COALESCE(EXCLUDED.group_name, group_post_marks.group_name),
         posted_at = NOW()`,
      [captureId, groupId, groupName, date, fbUserId]
    );
    res.status(201).json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Lỗi server" });
  }
});

export default router;