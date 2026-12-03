import { Router } from "express";
import { query } from "../db.js";
import { normalizePostUrl } from "../normalize.js";
import { refineForSave } from "../postingText.js";

const router = Router();

function sanitizeImageUrls(raw) {
  if (!Array.isArray(raw)) {
    if (typeof raw === "string") {
      return raw
        .split(/\n+/)
        .map((s) => s.trim())
        .filter((s) => s.startsWith("http") && s.length <= 2048)
        .slice(0, 20);
    }
    return [];
  }
  const out = [];
  for (const u of raw) {
    if (typeof u !== "string") continue;
    const s = u.trim();
    if (!s.startsWith("http")) continue;
    if (s.length > 2048) continue;
    out.push(s);
    if (out.length >= 20) break;
  }
  return out;
}

router.post("/lookup-saved", async (req, res) => {
  try {
    const rawUrls = Array.isArray(req.body?.urls) ? req.body.urls.slice(0, 80) : [];
    const wanted = new Set();
    for (const raw of rawUrls) {
      const norm = normalizePostUrl(raw);
      if (norm) wanted.add(norm);
    }
    if (!wanted.size) return res.json({ saved: [] });

    const rows = await query(
      "SELECT post_url FROM captures WHERE post_url IS NOT NULL"
    );
    const saved = new Set();
    for (const row of rows.rows) {
      const norm = normalizePostUrl(row.post_url);
      if (norm && wanted.has(norm)) saved.add(norm);
    }
    res.json({ saved: [...saved] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Lỗi server" });
  }
});

router.post("/", async (req, res) => {
  try {
    const contactId = parseInt(req.body.contact_id, 10);
    if (!contactId) {
      return res.status(400).json({ error: "contact_id bắt buộc" });
    }
    const owner = await query(
      "SELECT id, display_name FROM contacts WHERE id = $1",
      [contactId]
    );
    if (!owner.rows.length) {
      return res.status(404).json({ error: "Không tìm thấy chủ" });
    }

    const postText = (req.body.post_text || "").trim() || null;
    const postUrl = (req.body.post_url || "").trim() || null;
    const imageUrls = sanitizeImageUrls(req.body.image_urls);
    const source = (req.body.source || "web_manual").trim();
    let postTextRefined = (req.body.post_text_refined || "").trim() || null;
    const runRefine = req.body.run_refine === true;

    if (runRefine && postText) {
      if (!process.env.OPENAI_API_KEY?.trim()) {
        return res.status(503).json({ error: "Chưa cấu hình OPENAI_API_KEY" });
      }
      try {
        postTextRefined = await refineForSave({
          postText,
          ownerName: owner.rows[0].display_name,
        });
      } catch (e) {
        return res.status(502).json({ error: `GPT: ${e.message || "lỗi"}` });
      }
    }

    const refinedAt = postTextRefined ? new Date() : null;
    const inserted = await query(
      `INSERT INTO captures (contact_id, post_url, post_text, post_text_refined, post_text_refined_at,
         phones_found, image_urls, source)
       VALUES ($1, $2, $3, $4, $5, '[]'::jsonb, $6::jsonb, $7)
       RETURNING *`,
      [contactId, postUrl, postText, postTextRefined, refinedAt, JSON.stringify(imageUrls), source]
    );
    res.status(201).json({ ok: true, capture: inserted.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Lỗi server" });
  }
});

router.patch("/:id", async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!id) return res.status(400).json({ error: "id không hợp lệ" });

    const existing = await query(
      `SELECT cap.*, c.display_name
       FROM captures cap
       LEFT JOIN contacts c ON c.id = cap.contact_id
       WHERE cap.id = $1`,
      [id]
    );
    if (!existing.rows.length) {
      return res.status(404).json({ error: "Không tìm thấy bài" });
    }
    const row = existing.rows[0];

    const postText =
      req.body.post_text !== undefined ? (req.body.post_text || "").trim() || null : undefined;
    const postUrl =
      req.body.post_url !== undefined ? (req.body.post_url || "").trim() || null : undefined;
    let postTextRefined =
      req.body.post_text_refined !== undefined
        ? (req.body.post_text_refined || "").trim() || null
        : undefined;
    const imageUrls =
      req.body.image_urls !== undefined ? sanitizeImageUrls(req.body.image_urls) : undefined;
    const runRefine = req.body.run_refine === true;

    const newPostText = postText !== undefined ? postText : row.post_text;
    const newPostUrl = postUrl !== undefined ? postUrl : row.post_url;
    let newRefined =
      postTextRefined !== undefined ? postTextRefined : row.post_text_refined;
    const newImages =
      imageUrls !== undefined ? imageUrls : row.image_urls || [];

    if (runRefine && newPostText) {
      if (!process.env.OPENAI_API_KEY?.trim()) {
        return res.status(503).json({ error: "Chưa cấu hình OPENAI_API_KEY" });
      }
      try {
        newRefined = await refineForSave({
          postText: newPostText,
          ownerName: row.display_name,
        });
      } catch (e) {
        return res.status(502).json({ error: `GPT: ${e.message || "lỗi"}` });
      }
    }

    const refinedAt = newRefined ? new Date() : null;

    await query(
      `UPDATE captures SET
        post_text = $2,
        post_url = $3,
        post_text_refined = $4,
        post_text_refined_at = $5,
        image_urls = $6::jsonb
       WHERE id = $1`,
      [
        id,
        newPostText,
        newPostUrl,
        newRefined,
        refinedAt,
        JSON.stringify(Array.isArray(newImages) ? newImages : []),
      ]
    );

    const fresh = await query("SELECT * FROM captures WHERE id = $1", [id]);
    res.json({ ok: true, capture: fresh.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message || "Lỗi server" });
  }
});

router.delete("/:id", async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const r = await query("DELETE FROM captures WHERE id = $1 RETURNING id", [id]);
    if (!r.rowCount) {
      return res.status(404).json({ error: "Không tìm thấy bài" });
    }
    res.json({ ok: true, id });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Lỗi server" });
  }
});

router.post("/:id/refine", async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!id) return res.status(400).json({ error: "id không hợp lệ" });

    const cap = await query(
      `SELECT cap.id, cap.post_text, cap.post_text_refined, c.display_name
       FROM captures cap
       LEFT JOIN contacts c ON c.id = cap.contact_id
       WHERE cap.id = $1`,
      [id]
    );
    if (!cap.rows.length) {
      return res.status(404).json({ error: "Không tìm thấy bài" });
    }

    const row = cap.rows[0];
    const force = req.body?.force === true;

    if (row.post_text_refined && !force) {
      return res.json({
        ok: true,
        capture_id: id,
        post_text_refined: row.post_text_refined,
        cached: true,
      });
    }

    const refined = await refineForSave({
      postText: row.post_text,
      ownerName: row.display_name,
    });

    await query(
      `UPDATE captures SET post_text_refined = $2, post_text_refined_at = NOW() WHERE id = $1`,
      [id, refined]
    );

    res.json({
      ok: true,
      capture_id: id,
      post_text_refined: refined,
      cached: false,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message || "Lỗi refine" });
  }
});

export default router;