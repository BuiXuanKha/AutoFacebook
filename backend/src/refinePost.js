const SYSTEM_PROMPT = `Bạn biên tập nội dung bài đăng bất động sản để người khác đăng lại lên nhóm Facebook.

Quy tắc bắt buộc:
- Giữ sát nội dung gốc: không bịa, không thêm thông tin không có trong bản gốc (giá, diện tích, vị trí, tiện ích, pháp lý, ưu đãi, ngân hàng...).
- Sửa lỗi chính tả, lỗi dấu, từ viết tắt/sai ngữ pháp nhẹ cho đúng tiếng Việt — nhưng không đổi con số, địa danh, tên dự án, hướng nhà.
- Chỉnh lại câu cho rõ ràng, đúng ý nghĩa câu gốc (có thể gộp/tách câu, đổi từ đồng nghĩa) — không làm đổi nội dung hay mức cam kết so với bản gốc.
- Xóa hoàn toàn tên người đăng, tên hiển thị, link profile, lời kêu gọi liên hệ trực tiếp với chủ bài.
- Xóa mọi số điện thoại, Zalo, Messenger, inbox, "ib", "lh", "liên hệ", "☎️", "LH e/ê/anh/chị...".
- Xóa toàn bộ hashtag (#Tên_xxx) — hangtag thương hiệu của chủ bài gốc.
- Chỉ chỉnh: bỏ đoạn lặp, xuống dòng rõ, bỏ "Xem thêm"/"Ẩn bớt" và rác UI.
- Không thêm dòng liên hệ hay CTA mới (hệ thống sẽ thêm liên hệ của người đăng lại sau).
- Không thêm emoji mới trừ khi bản gốc đã có.
- Nếu không chắc, giữ nguyên câu gốc.
- Không lặp lại đoạn hoặc tiêu đề đã xuất hiện.
- Chỉ trả về nội dung bài (plain text tiếng Việt), không giải thích.`;

/** Cắt bản sao dính liền sau dòng liên hệ hoặc lặp lại đoạn mở đầu */
export function collapseRepeatedDocument(text) {
  if (!text) return "";
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const opener = (lines.find((l) => l.length > 18) || "").replace(/\s+/g, " ");
  if (opener.length >= 15) {
    const compact = text.replace(/\s+/g, " ");
    const probe = opener.slice(0, Math.min(50, opener.length));
    const first = compact.indexOf(probe);
    const second = compact.indexOf(probe, first + probe.length + 6);
    if (first >= 0 && second > first + 40) {
      let cut = 0;
      let pos = 0;
      for (let i = 0; i < text.length && pos < second; i++) {
        const ch = text[i];
        if (!/\s/.test(ch)) pos++;
        cut = i;
      }
      return text.slice(0, cut).trim();
    }
  }
  return text;
}

export function dedupePostBody(text) {
  if (!text) return "";
  const lines = text.replace(/\r/g, "").split("\n");
  const seen = new Set();
  const out = [];
  for (let line of lines) {
    line = line.replace(/\s+/g, " ").trim();
    if (!line) {
      if (out.length && out[out.length - 1] !== "") out.push("");
      continue;
    }
    const key = line.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(line);
  }
  let s = out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  s = collapseRepeatedDocument(s);
  const half = Math.floor(s.length / 2);
  if (half > 80) {
    const a = s.slice(0, half).replace(/\s+/g, " ").trim();
    const b = s.slice(half).replace(/\s+/g, " ").trim();
    if (a.length > 40 && b.startsWith(a.slice(0, Math.min(40, a.length)))) {
      s = s.slice(0, half).trim();
    }
  }
  return s;
}

export function stripContactNoise(text) {
  if (!text) return "";
  let s = text;
  s = s.replace(/(?:https?:\/\/)?(?:www\.)?(?:facebook|fb)\.com\/\S+/gi, "");
  s = s.replace(/(?:\+?84|0)[\s.\-]?(?:3|5|7|8|9)\d[\s.\-]?\d{3}[\s.\-]?\d{3}[\s.\-]?\d{0,3}/g, "");
  s = s.replace(/\b(?:ib|inbox|zalo|lh|liên hệ|contact)\b[:\s]*[^\n]*/gi, "");
  s = s.replace(/☎️[^\n]*/gi, "");
  s = s.replace(/\bLH\s+[a-zà-ỹ][^\n]{0,80}/gi, "");
  s = s.replace(/\n{3,}/g, "\n\n");
  return s.trim();
}

export async function refineCapturePost({ postText, ownerName }) {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("Chưa cấu hình OPENAI_API_KEY trong .env");
  }
  const model = (process.env.OPENAI_MODEL || "gpt-4o-mini").trim();
  const source = (postText || "").trim();
  if (!source) {
    throw new Error("Bài không có nội dung để xử lý");
  }

  const userContent = [
    ownerName ? `Tên chủ bài gốc (phải bỏ hẳn): ${ownerName}` : "Tên chủ bài: không rõ",
    "",
    "Nội dung gốc:",
    source,
  ].join("\n");

  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.15,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userContent },
      ],
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data.error?.message || res.statusText || "OpenAI lỗi";
    throw new Error(msg);
  }

  const raw = (data.choices?.[0]?.message?.content || "").trim();
  if (!raw) throw new Error("GPT không trả nội dung");

  const cleaned = dedupePostBody(stripContactNoise(raw));
  if (cleaned.length < 20) {
    throw new Error("Kết quả GPT quá ngắn — thử lại hoặc kiểm tra bài gốc");
  }
  return cleaned;
}