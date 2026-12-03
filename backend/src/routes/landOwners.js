import { Router } from "express";
import { query, withTransaction } from "../db.js";
import {
  normalizeProfileUrl,
  normalizePostUrl,
  extractAndNormalizePhones,
  mergePhoneArrays,
} from "../normalize.js";
import { refineForSave } from "../postingText.js";

const router = Router();

/**
 * Upsert contact theo profile_url + luôn thêm capture mới.
 * Body: { profile_url, display_name, phones, post_text, post_url, image_urls, source }
 */
function sanitizeImageUrls(raw) {
  if (!Array.isArray(raw)) return [];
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

router.post("/", async (req, res) => {
  try {
    const profileUrl = normalizeProfileUrl(req.body.profile_url);
    if (!profileUrl) {
      return res.status(400).json({ error: "profile_url không hợp lệ" });
    }

    const displayName = (req.body.display_name || "").trim() || null;
    const phones = extractAndNormalizePhones(req.body.phones || []);
    const postText = (req.body.post_text || "").trim() || null;
    const postUrl = normalizePostUrl(req.body.post_url);
    const imageUrls = sanitizeImageUrls(req.body.image_urls);
    const source = (req.body.source || "facebook_extension").trim();

    const existing = await query(
      "SELECT id, phones, display_name FROM contacts WHERE profile_url = $1",
      [profileUrl]
    );
    const existingRow = existing.rows[0] || null;

    let existingCapture = null;
    if (existingRow && postUrl) {
      const prev = await query(
        `SELECT id, post_url, post_text, post_text_refined, image_urls
         FROM captures
         WHERE contact_id = $1 AND post_url IS NOT NULL
         ORDER BY captured_at DESC`,
        [existingRow.id]
      );
      existingCapture =
        prev.rows.find((row) => normalizePostUrl(row.post_url) === postUrl) || null;
    }

    const sameText =
      existingCapture &&
      (existingCapture.post_text || "").trim() === (postText || "").trim();

    let postTextRefined = null;
    if (sameText && (existingCapture.post_text_refined || "").trim()) {
      postTextRefined = existingCapture.post_text_refined;
    } else if (postText) {
      if (!process.env.OPENAI_API_KEY?.trim()) {
        return res.status(503).json({
          error: "Chưa cấu hình OPENAI_API_KEY — chưa lưu chủ và bài",
        });
      }
      try {
        postTextRefined = await refineForSave({
          postText,
          ownerName: displayName,
        });
      } catch (e) {
        const msg = e.message || "GPT lỗi";
        return res.status(502).json({ error: `GPT: ${msg} — chưa lưu chủ và bài` });
      }
    }

    const saved = await withTransaction(async (tx) => {
      let contactId;
      let status;
      if (!existingRow) {
        const inserted = await tx(
          `INSERT INTO contacts (profile_url, display_name, phones, role)
           VALUES ($1, $2, $3::jsonb, 'land_owner')
           RETURNING id`,
          [profileUrl, displayName, JSON.stringify(phones)]
        );
        contactId = inserted.rows[0].id;
        status = "created";
      } else {
        contactId = existingRow.id;
        const mergedPhones = mergePhoneArrays(existingRow.phones, phones);
        const name =
          displayName && displayName.length > 0 ? displayName : existingRow.display_name;
        await tx(
          `UPDATE contacts
           SET display_name = $2, phones = $3::jsonb, last_seen_at = NOW()
           WHERE id = $1`,
          [contactId, name, JSON.stringify(mergedPhones)]
        );
        status = "updated";
      }

      const contact = await tx("SELECT * FROM contacts WHERE id = $1", [contactId]);
      if (!postText) {
        return { status, contact: contact.rows[0], capture: null, captureStatus: null };
      }

      const refinedAt = postTextRefined ? new Date() : null;
      const nextImages =
        imageUrls.length > 0
          ? imageUrls
          : Array.isArray(existingCapture?.image_urls)
            ? existingCapture.image_urls
            : [];
      const capture = existingCapture
        ? await tx(
            `UPDATE captures SET
               post_url = $2,
               post_text = $3,
               post_text_refined = $4,
               post_text_refined_at = $5,
               phones_found = $6::jsonb,
               image_urls = $7::jsonb,
               source = $8
             WHERE id = $1
             RETURNING id, captured_at, post_text_refined`,
            [
              existingCapture.id,
              postUrl,
              postText,
              postTextRefined,
              refinedAt,
              JSON.stringify(phones),
              JSON.stringify(nextImages),
              source,
            ]
          )
        : await tx(
            `INSERT INTO captures (contact_id, post_url, post_text, post_text_refined, post_text_refined_at,
               phones_found, image_urls, source)
             VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8)
             RETURNING id, captured_at, post_text_refined`,
            [
              contactId,
              postUrl,
              postText,
              postTextRefined,
              refinedAt,
              JSON.stringify(phones),
              JSON.stringify(imageUrls),
              source,
            ]
          );

      return {
        status,
        contact: contact.rows[0],
        capture: capture.rows[0],
        captureStatus: existingCapture ? "updated" : "created",
      };
    });

    if (!postText) {
      return res.status(saved.status === "created" ? 201 : 200).json({
        status: saved.status,
        phone_warning: phones.length === 0,
        gpt_refined: false,
        contact: saved.contact,
        capture: null,
      });
    }

    res.status(saved.status === "created" ? 201 : 200).json({
      status: saved.status,
      capture_status: saved.captureStatus,
      phone_warning: phones.length === 0,
      gpt_refined: Boolean(postTextRefined),
      contact: saved.contact,
      capture: saved.capture,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Lỗi server" });
  }
});

router.get("/", async (req, res) => {
  try {
    const q = (req.query.q || "").trim();
    const limit = Math.min(parseInt(req.query.limit || "50", 10), 200);
    const offset = parseInt(req.query.offset || "0", 10);

    let sql = `
      SELECT c.*,
        (SELECT COUNT(*)::int FROM captures cap WHERE cap.contact_id = c.id) AS capture_count,
        (SELECT COALESCE(NULLIF(TRIM(cap.post_text_refined), ''), cap.post_text)
         FROM captures cap WHERE cap.contact_id = c.id ORDER BY cap.captured_at DESC LIMIT 1) AS latest_post_text
      FROM contacts c
      WHERE c.role = 'land_owner'
    `;
    const params = [];

    if (q) {
      params.push(`%${q}%`);
      sql += ` AND (
        c.display_name ILIKE $${params.length}
        OR c.profile_url ILIKE $${params.length}
        OR c.phones::text ILIKE $${params.length}
      )`;
    }

    params.push(limit, offset);
    sql += ` ORDER BY c.last_seen_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`;

    const rows = await query(sql, params);
    res.json({ items: rows.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Lỗi server" });
  }
});

/** Mọi bài đã lưu, kèm tên và SĐT chủ — ô tìm trên web */
router.get("/all-captures", async (_req, res) => {
  try {
    const rows = await query(
      `SELECT
         cap.id,
         cap.contact_id,
         cap.post_url,
         cap.post_text,
         cap.post_text_refined,
         cap.post_text_refined_at,
         cap.phones_found,
         cap.image_urls,
         cap.captured_at,
         cap.source,
         c.display_name,
         c.phones AS owner_phones,
         c.profile_url
       FROM captures cap
       INNER JOIN contacts c ON c.id = cap.contact_id
       WHERE c.role = 'land_owner'
       ORDER BY cap.captured_at DESC
       LIMIT 500`
    );
    res.json({ items: rows.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Lỗi server" });
  }
});

/** Lô / bài mới nhất (mặc định 3) — dùng popup extension */
router.get("/recent-captures", async (req, res) => {
  try {
    const q = (req.query.q || "").trim();
    const limit = Math.min(parseInt(req.query.limit || "3", 10), 50);

    let sql = `
      SELECT
        cap.id,
        cap.post_text,
        cap.post_text_refined,
        cap.post_text_refined_at,
        cap.post_url,
        cap.image_urls,
        cap.captured_at,
        cap.phones_found,
        c.id AS contact_id,
        c.display_name,
        c.profile_url,
        c.phones
      FROM captures cap
      INNER JOIN contacts c ON c.id = cap.contact_id
      WHERE c.role = 'land_owner'
    `;
    const params = [];

    if (q) {
      params.push(`%${q}%`);
      sql += ` AND (
        c.display_name ILIKE $${params.length}
        OR cap.post_text ILIKE $${params.length}
        OR c.phones::text ILIKE $${params.length}
        OR c.profile_url ILIKE $${params.length}
      )`;
    }

    params.push(limit);
    sql += ` ORDER BY cap.captured_at DESC LIMIT $${params.length}`;

    const rows = await query(sql, params);
    res.json({ items: rows.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Lỗi server" });
  }
});

router.get("/:id", async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const contact = await query("SELECT * FROM contacts WHERE id = $1", [id]);
    if (contact.rows.length === 0) {
      return res.status(404).json({ error: "Không tìm thấy" });
    }
    const captures = await query(
      "SELECT * FROM captures WHERE contact_id = $1 ORDER BY captured_at DESC",
      [id]
    );
    res.json({ contact: contact.rows[0], captures: captures.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Lỗi server" });
  }
});

router.patch("/:id", async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const { status, note } = req.body;
    const allowed = ["new", "contacted", "ignore"];
    if (status && !allowed.includes(status)) {
      return res.status(400).json({ error: "status không hợp lệ" });
    }

    let profileUrl;
    if (req.body.profile_url !== undefined) {
      profileUrl = normalizeProfileUrl(req.body.profile_url);
      if (!profileUrl) {
        return res.status(400).json({ error: "profile_url không hợp lệ" });
      }
      const dup = await query(
        "SELECT id FROM contacts WHERE profile_url = $1 AND id <> $2",
        [profileUrl, id]
      );
      if (dup.rows.length > 0) {
        return res.status(409).json({ error: "Link profile đã dùng cho chủ khác" });
      }
    }

    const displayName =
      req.body.display_name !== undefined ? String(req.body.display_name || "").trim() : undefined;

    let phonesJson;
    if (req.body.phones !== undefined) {
      const phones = extractAndNormalizePhones(req.body.phones);
      phonesJson = JSON.stringify(phones);
    }

    await query(
      `UPDATE contacts SET
        status = COALESCE($2, status),
        note = COALESCE($3, note),
        display_name = COALESCE($4, display_name),
        profile_url = COALESCE($5, profile_url),
        phones = COALESCE($6::jsonb, phones),
        last_seen_at = NOW()
       WHERE id = $1`,
      [
        id,
        status ?? null,
        note !== undefined ? note : null,
        displayName ?? null,
        profileUrl ?? null,
        phonesJson ?? null,
      ]
    );
    const contact = await query("SELECT * FROM contacts WHERE id = $1", [id]);
    if (contact.rows.length === 0) {
      return res.status(404).json({ error: "Không tìm thấy" });
    }
    res.json({ contact: contact.rows[0] });
  } catch (err) {
    if (err?.code === "23505") {
      return res.status(409).json({ error: "Link profile trùng với chủ khác" });
    }
    console.error(err);
    res.status(500).json({ error: "Lỗi server" });
  }
});

router.delete("/:id", async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const r = await query("DELETE FROM contacts WHERE id = $1 RETURNING id", [id]);
    if (r.rowCount === 0) {
      return res.status(404).json({ error: "Không tìm thấy" });
    }
    res.json({ ok: true, id });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Lỗi server" });
  }
});

export default router;