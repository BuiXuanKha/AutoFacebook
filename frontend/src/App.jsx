import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getActivePostingCapture,
  createCapture,
  createLandOwner,
  deleteCapture,
  deleteLandOwner,
  getLandOwner,
  listAllCaptures,
  listLandOwners,
  refineCapture,
  setActivePostingCapture,
  updateCapture,
  updateLandOwner,
} from "./api.js";

const STATUS_LABEL = {
  new: "Mới",
  contacted: "Đã liên hệ",
  ignore: "Bỏ qua",
};

export default function App() {
  const [posts, setPosts] = useState([]);
  const [owners, setOwners] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [contactModal, setContactModal] = useState(null);

  const loadAll = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) setLoading(true);
    setError("");
    try {
      const [postData, ownerData] = await Promise.all([
        listAllCaptures(),
        listLandOwners({ limit: 200 }),
      ]);
      setPosts(postData.items || []);
      setOwners(ownerData.items || []);
    } catch (e) {
      setError(e.message);
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function openOwnerEditor(contactId) {
    try {
      const data = await getLandOwner(contactId);
      setContactModal({ mode: "edit", row: data.contact });
    } catch (e) {
      setError(e.message);
    }
  }

  async function onContactModalSaved() {
    setContactModal(null);
    await loadAll({ quiet: true });
  }

  async function onContactModalDeleted() {
    setContactModal(null);
    await loadAll({ quiet: true });
  }

  return (
    <div className="layout">
      <header className="page-header">
        <div className="page-header-text">
          <h1>Chủ lô đất (Facebook)</h1>
          <p className="muted">Dữ liệu từ extension · PostgreSQL</p>
        </div>
        <div className="page-header-actions">
          {!loading && <span className="page-stat">{posts.length} bài</span>}
          <button type="button" className="btn-secondary" onClick={() => loadAll()}>
            Tải lại
          </button>
        </div>
      </header>

      {error && <div className="banner error">{error}</div>}

      <section className="panel panel-posts">
        <div className="panel-posts-head">
          <h2>Danh sách bài đăng</h2>
          {!loading && (
            <span className="badge-count">
              {posts.length} bài đã lưu
            </span>
          )}
        </div>
        {loading ? (
          <p className="muted empty-hint">Đang tải…</p>
        ) : (
          <Detail
            posts={posts}
            owners={owners}
            onReload={() => loadAll({ quiet: true })}
            onEditOwner={openOwnerEditor}
            onCaptureRefined={(id, refined) => {
              setPosts((list) =>
                list.map((c) => (c.id === id ? { ...c, post_text_refined: refined } : c))
              );
            }}
          />
        )}
      </section>

      {contactModal && (
        <ContactModal
          mode={contactModal.mode}
          row={contactModal.row}
          statusLabel={STATUS_LABEL}
          onClose={() => setContactModal(null)}
          onSaved={onContactModalSaved}
          onDeleted={onContactModalDeleted}
        />
      )}
    </div>
  );
}

function parsePhonesInput(raw) {
  return raw
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function phonesToInput(phones) {
  return (phones || []).join("\n");
}

function ConfirmDialog({ title, message, confirmLabel = "Xóa", busy, onConfirm, onClose }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Escape" || busy) return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  return (
    <div
      className="modal-backdrop confirm-backdrop"
      role="presentation"
      onClick={(e) => {
        e.stopPropagation();
        if (!busy) onClose();
      }}
    >
      <div
        className="confirm-card"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-message"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="confirm-title">{title}</h3>
        <p id="confirm-message">{message}</p>
        <div className="confirm-actions">
          <button type="button" className="btn-ghost-modal" onClick={onClose} disabled={busy}>
            Hủy
          </button>
          <button type="button" className="btn-danger confirm-go" onClick={onConfirm} disabled={busy}>
            {busy ? "Đang xóa…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

function ContactModal({ mode, row, statusLabel, onClose, onSaved, onDeleted }) {
  const isEdit = mode === "edit" && row;
  const [displayName, setDisplayName] = useState(row?.display_name || "");
  const [profileUrl, setProfileUrl] = useState(row?.profile_url || "");
  const [phonesText, setPhonesText] = useState(phonesToInput(row?.phones));
  const [status, setStatus] = useState(row?.status || "new");
  const [note, setNote] = useState(row?.note || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const confirmDeleteRef = useRef(false);
  confirmDeleteRef.current = confirmDelete;

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape" && !confirmDeleteRef.current) onClose();
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  async function onSubmit(e) {
    e.preventDefault();
    setErr("");
    const profile = profileUrl.trim();
    if (!profile) {
      setErr("Link profile Facebook bắt buộc");
      return;
    }
    setBusy(true);
    try {
      const phones = parsePhonesInput(phonesText);
      const body = {
        display_name: displayName.trim() || null,
        profile_url: profile,
        phones,
        status,
        note: note.trim() || null,
      };
      let contact;
      if (isEdit) {
        const res = await updateLandOwner(row.id, body);
        contact = res.contact;
      } else {
        const res = await createLandOwner(body);
        contact = res.contact;
      }
      onSaved(contact);
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  }

  async function onDelete() {
    if (!isEdit) return;
    setBusy(true);
    setErr("");
    try {
      await deleteLandOwner(row.id);
      onDeleted(row.id);
    } catch (ex) {
      setErr(ex.message);
      setBusy(false);
      setConfirmDelete(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="contact-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="contact-modal-title">{isEdit ? "Sửa chủ lô đất" : "Thêm chủ lô đất"}</h3>
        {err && <div className="banner error modal-error">{err}</div>}
        <form className="modal-form" onSubmit={onSubmit}>
          <label className="modal-field">
            <span>Tên Facebook</span>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              autoFocus
            />
          </label>
          <label className="modal-field">
            <span>Link profile Facebook</span>
            <input
              type="url"
              value={profileUrl}
              onChange={(e) => setProfileUrl(e.target.value)}
              placeholder="https://www.facebook.com/…"
              required
            />
          </label>
          <label className="modal-field">
            <span>Số điện thoại (mỗi dòng hoặc dấu phẩy)</span>
            <textarea
              rows={3}
              value={phonesText}
              onChange={(e) => setPhonesText(e.target.value)}
              placeholder="0977…"
            />
          </label>
          <label className="modal-field">
            <span>Trạng thái</span>
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              {Object.entries(statusLabel).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="modal-field">
            <span>Ghi chú</span>
            <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <div className="modal-actions">
            {isEdit && (
              <button
                type="button"
                className="btn-danger"
                onClick={() => setConfirmDelete(true)}
                disabled={busy}
              >
                Xóa
              </button>
            )}
            <div className="modal-actions-right">
              <button type="button" className="btn-ghost-modal" onClick={onClose} disabled={busy}>
                Hủy
              </button>
              <button type="submit" className="btn-primary-modal" disabled={busy}>
                {busy ? "Đang lưu…" : "Lưu"}
              </button>
            </div>
          </div>
        </form>
      </div>
      {confirmDelete && (
        <ConfirmDialog
          title="Xóa chủ lô đất"
          message={`Xóa "${row.display_name || "chủ này"}" và toàn bộ bài đã lưu? Không hoàn tác.`}
          busy={busy}
          onConfirm={onDelete}
          onClose={() => {
            if (!busy) setConfirmDelete(false);
          }}
        />
      )}
    </div>
  );
}

function foldVi(value) {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();
}

function matchCaptureSearch(cap, query, ownerName, ownerPhones) {
  const raw = (query || "").trim();
  if (!raw) return true;
  const hay = foldVi(
    `${cap.post_text_refined || ""}\n${cap.post_text || ""}\n${ownerName || ""}`
  );
  const phonePools = [...(ownerPhones || []), ...(cap.phones_found || [])]
    .map((p) => String(p).replace(/\D/g, ""))
    .filter(Boolean);
  const textDigits = `${cap.post_text || ""} ${cap.post_text_refined || ""}`.replace(/\D/g, "");
  return raw
    .split(/\s+/)
    .filter(Boolean)
    .every((token) => {
      const digits = token.replace(/\D/g, "");
      const folded = foldVi(token);
      const digitHeavy = digits.length >= 3 && digits.length >= folded.replace(/\s/g, "").length;
      if (digitHeavy) {
        return phonePools.some((p) => p.includes(digits)) || textDigits.includes(digits);
      }
      return hay.includes(folded);
    });
}

function parseImageUrlsInput(raw) {
  return raw
    .split(/\n+/)
    .map((s) => s.trim())
    .filter((s) => s.startsWith("http"));
}

function imagesToInput(urls) {
  return (urls || []).join("\n");
}

function Detail({ posts, owners, onReload, onEditOwner, onCaptureRefined }) {
  const [activeCaptureId, setActiveCaptureId] = useState(null);
  const [postQ, setPostQ] = useState("");
  const [captureModal, setCaptureModal] = useState(null);
  const searching = postQ.trim() !== "";

  const filteredCaptures = useMemo(
    () =>
      posts.filter((cap) =>
        matchCaptureSearch(cap, postQ, cap.display_name, cap.owner_phones || [])
      ),
    [posts, postQ]
  );

  useEffect(() => {
    getActivePostingCapture()
      .then((r) => setActiveCaptureId(r.active?.capture_id ?? null))
      .catch(() => setActiveCaptureId(null));
  }, [posts.length]);

  const feed = useMemo(() => {
    const items = filteredCaptures.map((cap, i) => ({
      cap,
      index: filteredCaptures.length - i,
    }));
    if (activeCaptureId == null) return items;
    const at = items.findIndex((item) => item.cap.id === activeCaptureId);
    if (at <= 0) return items;
    const next = items.slice();
    const [first] = next.splice(at, 1);
    next.unshift(first);
    return next;
  }, [filteredCaptures, activeCaptureId]);

  return (
    <div className="detail">
      <section className="feed-toolbar" aria-label="Tìm bài đăng">
        <div className="feed-toolbar-head">
          <span className="feed-toolbar-title">Tìm bài đăng</span>
          <button
            type="button"
            className="btn-toolbar-primary"
            onClick={() => setCaptureModal({ mode: "create", cap: null })}
          >
            + Thêm bài
          </button>
        </div>
        <div className="feed-search">
          <input
            type="search"
            placeholder="Tìm tên, số điện thoại hoặc nội dung…"
            aria-label="Tìm tên, số điện thoại hoặc nội dung"
            value={postQ}
            onChange={(e) => setPostQ(e.target.value)}
          />
          {searching && (
            <button
              type="button"
              className="feed-search-clear"
              aria-label="Xóa từ khóa"
              onClick={() => setPostQ("")}
            >
              ×
            </button>
          )}
        </div>
        <p className="feed-toolbar-hint">
          {searching
            ? `${filteredCaptures.length} bài khớp · tên, số điện thoại và nội dung`
            : "Bấm tên trên thẻ để sửa chủ · double-click thẻ để sửa bài"}
        </p>
      </section>

      {posts.length === 0 ? (
        <p className="empty-hint">Chưa có bài nào — dùng ScanPostFB trên Facebook.</p>
      ) : feed.length === 0 ? (
        <p className="empty-hint muted">Không có bài khớp từ khóa.</p>
      ) : (
        <ul className="captures captures-feed">
          {feed.map(({ cap, index }) => (
            <CaptureItem
              key={cap.id}
              cap={cap}
              index={index}
              ownerName={cap.display_name}
              ownerPhones={cap.owner_phones || []}
              ownerProfile={cap.profile_url}
              isActivePosting={activeCaptureId === cap.id}
              onPostingActivated={(id) => setActiveCaptureId(id)}
              onCaptureRefined={onCaptureRefined}
              onEdit={() => setCaptureModal({ mode: "edit", cap })}
              onEditOwner={() => onEditOwner?.(cap.contact_id)}
            />
          ))}
        </ul>
      )}

      {captureModal && (
        <CaptureModal
          mode={captureModal.mode}
          cap={captureModal.cap}
          owners={owners}
          contactId={captureModal.cap?.contact_id}
          ownerName={captureModal.cap?.display_name}
          onClose={() => setCaptureModal(null)}
          onSaved={async () => {
            setCaptureModal(null);
            await onReload?.();
          }}
          onDeleted={async (id) => {
            setCaptureModal(null);
            if (activeCaptureId === id) setActiveCaptureId(null);
            await onReload?.();
          }}
        />
      )}
    </div>
  );
}

function extractHashtags(text) {
  const m = text?.match(/#[\w\u00C0-\u1EF9]+/gi) || [];
  return [...new Set(m)].slice(0, 8);
}

const FB_NOISE =
  /^(Thích|Like|Bình luận|Comment|Chia sẻ|Share|Ẩn bớt|Xem thêm|See more|Xem trên Facebook.*)$/i;

/** Gộp đoạn, bỏ trùng và rác UI Facebook */
function cleanPostText(raw) {
  if (!raw) return "";
  const blocks = raw
    .replace(/\r/g, "")
    .split(/\n+/)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => s.length > 0 && !FB_NOISE.test(s));

  const unique = [];
  const seen = new Set();
  for (const b of blocks) {
    const key = b.toLowerCase().slice(0, 160);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(b);
  }
  return unique.join("\n");
}

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function preparePostDisplay(raw, phones, tags) {
  const clean = cleanPostText(raw);
  const lines = clean.split("\n").filter(Boolean);
  const titleLine =
    lines.find((l) => l.length >= 6 && !/^#\S+(\s+#\S+)*$/.test(l)) || lines[0] || "Bài đăng";
  const title = titleLine.length > 88 ? `${titleLine.slice(0, 88)}…` : titleLine;

  let body = clean;
  if (lines.length > 1 && lines[0] === titleLine) {
    body = lines.slice(1).join("\n");
  } else if (lines.length === 1 && titleLine.length < clean.length) {
    body = clean;
  }

  for (const tag of tags) {
    body = body.replace(new RegExp(escapeRegex(tag), "gi"), "");
  }
  for (const p of phones) {
    body = body.replace(new RegExp(escapeRegex(p), "g"), "");
    const spaced = p.replace(/(\d{4})(\d{3})(\d+)/, "$1 $2 $3");
    if (spaced !== p) body = body.replace(new RegExp(escapeRegex(spaced), "g"), "");
  }

  body = body
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{2,}/g, "\n")
    .trim();

  if (!body) body = clean;

  const paragraphs = body
    .split("\n")
    .map((p) => p.trim())
    .filter((p) => p.length > 2);

  return { title, paragraphs };
}

function formatCaptureTime(iso) {
  return new Date(iso).toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function ImageLightbox({ images, startIndex = 0, onClose }) {
  const [idx, setIdx] = useState(startIndex);

  useEffect(() => {
    setIdx(startIndex);
  }, [startIndex, images]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft") setIdx((i) => Math.max(0, i - 1));
      if (e.key === "ArrowRight") setIdx((i) => Math.min(images.length - 1, i + 1));
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      if (!document.querySelector(".sheet, .modal-card")) document.body.style.overflow = "";
    };
  }, [images.length, onClose]);

  if (!images.length) return null;

  return (
    <div
      className="lightbox"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div className="lightbox-panel" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="lightbox-close" onClick={onClose} aria-label="Đóng">
          ×
        </button>
        <span className="lightbox-counter">
          {idx + 1} / {images.length}
        </span>
        <div className="lightbox-stage">
          {images.length > 1 && (
            <button
              type="button"
              className="lightbox-nav lightbox-nav-prev"
              disabled={idx === 0}
              onClick={() => setIdx((i) => i - 1)}
              aria-label="Ảnh trước"
            >
              ‹
            </button>
          )}
          <img
            className="lightbox-img"
            src={images[idx]}
            alt=""
            referrerPolicy="no-referrer"
          />
          {images.length > 1 && (
            <button
              type="button"
              className="lightbox-nav lightbox-nav-next"
              disabled={idx === images.length - 1}
              onClick={() => setIdx((i) => i + 1)}
              aria-label="Ảnh sau"
            >
              ›
            </button>
          )}
        </div>
        {images.length > 1 && (
          <div className="lightbox-thumbs">
            {images.map((src, i) => (
              <button
                key={src}
                type="button"
                className={`lightbox-thumb ${i === idx ? "is-active" : ""}`}
                onClick={() => setIdx(i)}
              >
                <img src={src} alt="" referrerPolicy="no-referrer" />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function PostAssistModal({ cap, ownerName, ownerProfile, onClose, onPostingActivated, onCaptureRefined }) {
  const [draftText, setDraftText] = useState(() => buildGroupPostDraft(cap));
  const [groupPickMsg, setGroupPickMsg] = useState("");
  const [gptBusy, setGptBusy] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);

  useEffect(() => {
    setDraftText(buildGroupPostDraft(cap));
  }, [cap.id, cap.post_text_refined]);

  const runGptClean = async (force = false) => {
    setGptBusy(true);
    setGroupPickMsg("");
    try {
      const r = await refineCapture(cap.id, { force });
      setDraftText(r.post_text_refined || "");
      onCaptureRefined?.(cap.id, r.post_text_refined);
      setGroupPickMsg(
        r.cached
          ? "Đã có bản làm sạch — thẻ bài đăng bên ngoài đã cập nhật."
          : "GPT đã làm sạch — nội dung trên thẻ bài và ô nháp đã được thay."
      );
      return r;
    } catch (e) {
      const msg = e.message || "GPT lỗi";
      const hint =
        /token|401|403/i.test(msg)
          ? `${msg} — kiểm tra VITE_API_TOKEN trong .env (thư mục gốc) rồi khởi động lại frontend.`
          : /OPENAI/i.test(msg)
            ? `${msg} — kiểm tra OPENAI_API_KEY trong .env và khởi động lại backend.`
            : msg;
      setGroupPickMsg(hint);
      return null;
    } finally {
      setGptBusy(false);
    }
  };

  const copyDraft = async () => {
    try {
      await navigator.clipboard.writeText(draftText);
      alert("Đã copy nội dung nháp — dán lên bài Facebook của bạn.");
    } catch {
      alert("Không copy được. Chọn và copy thủ công trong ô bên dưới.");
    }
  };

  const chooseForGroups = async () => {
    setSaveBusy(true);
    setGroupPickMsg("Đang lưu phiên đăng nhóm…");
    try {
      await setActivePostingCapture(cap.id);
      onPostingActivated?.(cap.id);

      const hasRefined = Boolean((cap.post_text_refined || "").trim());
      if (!hasRefined && (cap.post_text || "").trim()) {
        setGroupPickMsg(
          "Đã chọn bài — đang gọi GPT làm sạch (extension dùng bản gốc nếu GPT lỗi)…"
        );
        setGptBusy(true);
        try {
          const r = await refineCapture(cap.id);
          setDraftText(r.post_text_refined || "");
          onCaptureRefined?.(cap.id, r.post_text_refined);
          setGroupPickMsg(
            "Đã chọn và GPT làm sạch xong. Mở facebook.com/groups/joins — F5 nếu cần."
          );
        } catch (refineErr) {
          setGroupPickMsg(
            `Đã chọn bài #${cap.id} (extension dùng text gốc). GPT: ${refineErr.message || "lỗi"}`
          );
        } finally {
          setGptBusy(false);
        }
      } else {
        setGroupPickMsg(
          "Đã lưu — F5 vẫn giữ. Mở facebook.com/groups/joins xem hangtag Chưa/Đã đăng bài."
        );
      }
    } catch (e) {
      setGroupPickMsg(e.message || "Lỗi — kiểm tra backend đang chạy (port 3847)");
    } finally {
      setSaveBusy(false);
    }
  };

  return (
    <div className="assist-backdrop" role="presentation" onClick={onClose}>
      <div
        className="assist-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="assist-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="assist-head">
          <h4 id="assist-title">Hỗ trợ đăng bài</h4>
          <button type="button" className="assist-close" onClick={onClose} aria-label="Đóng">
            ×
          </button>
        </header>
        <p className="assist-note muted">
          Bản đăng = GPT làm sạch + dòng <strong>POSTING_CONTACT_LINE</strong> trong .env.{" "}
          <strong>Chọn đăng nhóm</strong> / extension dùng cùng nội dung. Bài <strong>#{cap.id}</strong>.
        </p>
        <dl className="assist-meta">
          <div>
            <dt>Nguồn</dt>
            <dd>{ownerName || "—"}</dd>
          </div>
          {ownerProfile && (
            <div>
              <dt>Profile</dt>
              <dd>
                <a href={ownerProfile} target="_blank" rel="noreferrer">
                  {ownerProfile.replace("https://www.facebook.com/", "")}
                </a>
              </dd>
            </div>
          )}
        </dl>
        <textarea
          className="assist-draft"
          readOnly
          value={gptBusy && !draftText ? "GPT đang làm sạch bài…" : draftText}
          rows={10}
        />
        <div className="assist-actions">
          <button
            type="button"
            className="btn-assist-secondary"
            onClick={() => runGptClean(Boolean(cap.post_text_refined))}
            disabled={gptBusy}
          >
            {gptBusy ? "GPT đang xử lý…" : cap.post_text_refined ? "GPT làm lại" : "GPT làm sạch"}
          </button>
          <button type="button" className="btn-assist-primary" onClick={copyDraft}>
            Copy nội dung
          </button>
          <button
            type="button"
            className="btn-assist-orange"
            onClick={chooseForGroups}
            disabled={saveBusy || gptBusy}
          >
            {saveBusy ? "Đang lưu…" : "Chọn đăng lên nhóm hôm nay"}
          </button>
          {cap.post_url && (
            <a className="btn-assist-secondary" href={cap.post_url} target="_blank" rel="noreferrer">
              Mở bài gốc
            </a>
          )}
        </div>
        {groupPickMsg && <p className="assist-feedback">{groupPickMsg}</p>}
      </div>
    </div>
  );
}

function appendMyContact(text) {
  const line = (import.meta.env.VITE_POSTING_CONTACT_LINE || "").trim();
  const base = (text || "").trim();
  if (!line) return base;
  if (!base) return line;
  const probe = line.slice(0, Math.min(24, line.length)).toLowerCase();
  if (probe && base.toLowerCase().includes(probe)) return base;
  return `${base}\n\n${line}`;
}

function buildGroupPostDraft(cap) {
  const refined = (cap.post_text_refined || "").trim();
  if (refined) return refined;
  return appendMyContact((cap.post_text || "").trim());
}

function CaptureModal({
  mode,
  cap,
  contactId,
  ownerName,
  owners = [],
  onClose,
  onSaved,
  onDeleted,
}) {
  const isEdit = mode === "edit" && cap;
  const [ownerId, setOwnerId] = useState(contactId ? String(contactId) : "");
  const [postUrl, setPostUrl] = useState(cap?.post_url || "");
  const [postText, setPostText] = useState(cap?.post_text || "");
  const [postRefined, setPostRefined] = useState(cap?.post_text_refined || "");
  const [imagesText, setImagesText] = useState(imagesToInput(cap?.image_urls));
  const [runRefine, setRunRefine] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const confirmDeleteRef = useRef(false);
  confirmDeleteRef.current = confirmDelete;

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape" && !confirmDeleteRef.current) onClose();
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  async function onSubmit(e) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      const image_urls = parseImageUrlsInput(imagesText);
      const body = {
        post_url: postUrl.trim() || null,
        post_text: postText.trim() || null,
        post_text_refined: postRefined.trim() || null,
        image_urls,
        run_refine: runRefine,
      };
      let capture;
      if (isEdit) {
        const res = await updateCapture(cap.id, body);
        capture = res.capture;
      } else {
        const chosenId = parseInt(ownerId, 10);
        if (!chosenId) {
          setErr("Chọn chủ của bài");
          setBusy(false);
          return;
        }
        const res = await createCapture({ contact_id: chosenId, ...body });
        capture = res.capture;
      }
      onSaved(capture);
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  }

  async function onDelete() {
    if (!isEdit) return;
    setBusy(true);
    setErr("");
    try {
      await deleteCapture(cap.id);
      onDeleted(cap.id);
    } catch (ex) {
      setErr(ex.message);
      setBusy(false);
      setConfirmDelete(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="sheet sheet-editor"
        role="dialog"
        aria-modal="true"
        aria-labelledby="capture-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="sheet-head">
          <div>
            <p className="sheet-kicker">{isEdit ? `Bài #${cap.id}` : "Bài mới"}</p>
            <h3 id="capture-modal-title">{isEdit ? "Sửa bài đăng" : "Thêm bài đăng"}</h3>
            {ownerName ? <p className="sheet-sub">{ownerName}</p> : null}
          </div>
          <button type="button" className="sheet-close" onClick={onClose} aria-label="Đóng">
            ×
          </button>
        </header>
        {err && <div className="banner error modal-error sheet-error">{err}</div>}
        <form className="sheet-form" onSubmit={onSubmit}>
          <div className="sheet-scroll">
            {!isEdit && (
              <label className="sheet-field">
                <span>Chủ bài</span>
                <select value={ownerId} onChange={(e) => setOwnerId(e.target.value)} required>
                  <option value="">Chọn chủ…</option>
                  {owners.map((owner) => (
                    <option key={owner.id} value={owner.id}>
                      {owner.display_name || "—"}
                      {(owner.phones || []).length ? ` · ${owner.phones.join(", ")}` : ""}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="sheet-grid">
              <label className="sheet-field">
                <span>Nội dung gốc</span>
                <small>Chữ quét từ Facebook</small>
                <textarea
                  rows={14}
                  value={postText}
                  onChange={(e) => setPostText(e.target.value)}
                  placeholder="Nội dung thô…"
                />
              </label>
              <label className="sheet-field">
                <span>Bản GPT</span>
                <small>Nội dung dùng khi đăng nhóm</small>
                <textarea
                  rows={14}
                  value={postRefined}
                  onChange={(e) => setPostRefined(e.target.value)}
                  placeholder="Bản đã làm sạch…"
                />
              </label>
            </div>
            <div className="sheet-grid sheet-grid--meta">
              <label className="sheet-field">
                <span>Link bài Facebook</span>
                <input
                  type="url"
                  value={postUrl}
                  onChange={(e) => setPostUrl(e.target.value)}
                  placeholder="https://www.facebook.com/…"
                />
              </label>
              <label className="sheet-field">
                <span>Ảnh</span>
                <small>Mỗi dòng một đường dẫn</small>
                <textarea
                  rows={3}
                  value={imagesText}
                  onChange={(e) => setImagesText(e.target.value)}
                  placeholder="https://…"
                />
              </label>
            </div>
            <label className="sheet-check">
              <input
                type="checkbox"
                checked={runRefine}
                onChange={(e) => setRunRefine(e.target.checked)}
              />
              <span>
                <strong>Chạy GPT khi lưu</strong>
                <small>Làm sạch lại từ nội dung gốc</small>
              </span>
            </label>
          </div>
          <div className="sheet-foot">
            {isEdit ? (
              <button
                type="button"
                className="btn-danger"
                onClick={() => setConfirmDelete(true)}
                disabled={busy}
              >
                Xóa bài
              </button>
            ) : (
              <span />
            )}
            <div className="modal-actions-right">
              <button type="button" className="btn-ghost-modal" onClick={onClose} disabled={busy}>
                Hủy
              </button>
              <button type="submit" className="btn-primary-modal" disabled={busy}>
                {busy ? "Đang lưu…" : "Lưu"}
              </button>
            </div>
          </div>
        </form>
      </div>
      {confirmDelete && (
        <ConfirmDialog
          title="Xóa bài đăng"
          message={`Xóa bài #${cap.id}? Không hoàn tác.`}
          busy={busy}
          onConfirm={onDelete}
          onClose={() => {
            if (!busy) setConfirmDelete(false);
          }}
        />
      )}
    </div>
  );
}

function PostDetailModal({ cap, title, paragraphs, images, ownerName, ownerPhones, onClose }) {
  const [lightbox, setLightbox] = useState(null);
  const lightboxOpen = useRef(false);
  lightboxOpen.current = lightbox != null;
  const phones = (ownerPhones || []).filter(Boolean).join(" · ");
  const initials = (ownerName || "?")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape" && !lightboxOpen.current) onClose();
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [onClose]);

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="sheet sheet-detail"
        role="dialog"
        aria-modal="true"
        aria-labelledby="post-detail-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="sheet-head">
          <div>
            <p className="sheet-kicker">
              Bài #{cap.id}
              {cap.captured_at ? ` · ${formatCaptureTime(cap.captured_at)}` : ""}
              {cap.post_text_refined ? " · GPT" : ""}
            </p>
            <h3 id="post-detail-title">{title || "Bài đăng"}</h3>
          </div>
          <button type="button" className="sheet-close" onClick={onClose} aria-label="Đóng">
            ×
          </button>
        </header>
        <div className="sheet-scroll sheet-detail-body">
          {images.length > 0 && (
            <div className="sheet-photos">
              {images.map((src, i) => (
                <button
                  key={`${src}-${i}`}
                  type="button"
                  className="sheet-photo"
                  onClick={() => setLightbox(i)}
                  aria-label={`Xem ảnh ${i + 1}`}
                >
                  <img src={src} alt="" referrerPolicy="no-referrer" />
                </button>
              ))}
            </div>
          )}
          <div className="sheet-copy">
            {paragraphs.length ? (
              paragraphs.map((para, i) => <p key={i}>{para}</p>)
            ) : (
              <p className="muted">Chưa có bản GPT. Quét lại bằng extension.</p>
            )}
          </div>
        </div>
        <footer className="sheet-foot">
          <div className="sheet-owner">
            <span className="post-card-avatar" aria-hidden="true">
              {initials || "?"}
            </span>
            <span>
              <strong>{ownerName || "—"}</strong>
              <small>{phones || "Chưa có SĐT"}</small>
            </span>
          </div>
          <div className="modal-actions-right">
            {cap.post_url ? (
              <a className="btn-ghost-modal" href={cap.post_url} target="_blank" rel="noreferrer">
                Facebook
              </a>
            ) : null}
            <button type="button" className="btn-primary-modal" onClick={onClose}>
              Đóng
            </button>
          </div>
        </footer>
      </div>
      {lightbox != null && (
        <ImageLightbox images={images} startIndex={lightbox} onClose={() => setLightbox(null)} />
      )}
    </div>
  );
}

function CaptureItem({
  cap,
  index,
  ownerName,
  ownerPhones,
  ownerProfile,
  isActivePosting,
  onPostingActivated,
  onCaptureRefined,
  onEdit,
  onEditOwner,
}) {
  const [capRow, setCapRow] = useState(cap);
  const [detailOpen, setDetailOpen] = useState(false);
  const [lightbox, setLightbox] = useState(false);
  const [assistOpen, setAssistOpen] = useState(false);
  const [excerptOverflows, setExcerptOverflows] = useState(false);
  const excerptRef = useRef(null);

  useEffect(() => {
    setCapRow(cap);
  }, [cap]);

  const hasRefined = Boolean((capRow.post_text_refined || "").trim());

  const images = capRow.image_urls || [];
  const rawText = hasRefined ? capRow.post_text_refined.trim() : "";
  const tags = hasRefined ? extractHashtags(rawText) : [];
  const { title, paragraphs } = preparePostDisplay(rawText, [], tags);
  const excerpt = paragraphs.join("\n");

  useEffect(() => {
    const el = excerptRef.current;
    if (!el) {
      setExcerptOverflows(false);
      return;
    }
    setExcerptOverflows(el.scrollHeight > el.clientHeight + 1);
  }, [excerpt, hasRefined]);
  const ownerPhoneLine = (ownerPhones || []).filter(Boolean).join(" · ");
  const ownerInitials = (ownerName || "?")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

  return (
    <li
      className={`post-card${isActivePosting ? " is-posting" : ""}`}
      onDoubleClick={(e) => {
        if (e.target.closest("a, button, input, textarea, select, label")) return;
        e.preventDefault();
        onEdit?.();
      }}
      title="Double-click để sửa/xóa"
    >
      <div className="post-card-layout">
        <div className="post-media">
          {images.length > 0 ? (
            <button
              type="button"
              className="post-preview"
              onClick={() => setLightbox(true)}
              aria-label={`Xem ${images.length} ảnh`}
            >
              <img
                src={images[0]}
                alt=""
                loading="lazy"
                referrerPolicy="no-referrer"
              />
              <span className="post-preview-badge">{images.length}</span>
            </button>
          ) : (
            <div className="post-media-empty">Không có ảnh</div>
          )}
          {lightbox && images.length > 0 && (
            <ImageLightbox images={images} onClose={() => setLightbox(false)} />
          )}
        </div>

        <div className="post-main">
          <div className="post-top-meta">
            <span className="post-num">
              Bài {index} · #{capRow.id}
            </span>
            <time>{formatCaptureTime(cap.captured_at)}</time>
            {capRow.post_text_refined && (
              <span className="chip chip--refined" title="Đã có bản GPT làm sạch">
                GPT
              </span>
            )}
          </div>

          <h3 className="post-title">{hasRefined ? title : "Bài đăng"}</h3>

          <div className="post-body">
            {!hasRefined ? (
              <p className="post-excerpt post-excerpt--clamp muted">
                Chưa có bản GPT. Quét lại bằng extension.
              </p>
            ) : (
              <p
                ref={excerptRef}
                className={`post-excerpt post-excerpt--clamp${excerpt ? "" : " muted"}`}
              >
                {excerpt || "Không có nội dung chữ."}
              </p>
            )}
          </div>
          <div className="post-card-links">
            {excerptOverflows ? (
              <button type="button" className="btn-text" onClick={() => setDetailOpen(true)}>
                Xem thêm
              </button>
            ) : (
              <span className="post-card-links-slot" aria-hidden="true" />
            )}
          </div>

          <div className="post-card-actions">
            <button
              type="button"
              className={`btn-post-assist ${isActivePosting ? "is-active" : ""}`}
              onClick={() => setAssistOpen(true)}
            >
              {isActivePosting ? "Đang đăng" : "Đăng nhóm"}
            </button>
            {cap.post_url ? (
              <a className="btn-card-ghost" href={cap.post_url} target="_blank" rel="noreferrer">
                Facebook
              </a>
            ) : (
              <span className="btn-card-ghost is-disabled" aria-hidden="true">
                Facebook
              </span>
            )}
          </div>

          <div className="post-card-foot">
            <span className="post-card-avatar" aria-hidden="true">
              {ownerInitials || "?"}
            </span>
            <div className="post-card-owner">
              <button
                type="button"
                className="post-card-owner-name"
                title="Sửa chủ"
                onClick={() => onEditOwner?.()}
              >
                {ownerName || "—"}
              </button>
              <span className="post-card-owner-phone">{ownerPhoneLine || "Chưa có SĐT"}</span>
            </div>
          </div>

        </div>
      </div>

      {detailOpen && (
        <PostDetailModal
          cap={capRow}
          title={hasRefined ? title : "Bài đăng"}
          paragraphs={paragraphs}
          images={images}
          ownerName={ownerName}
          ownerPhones={ownerPhones}
          onClose={() => setDetailOpen(false)}
        />
      )}

      {assistOpen && (
        <PostAssistModal
          cap={capRow}
          ownerName={ownerName}
          ownerProfile={ownerProfile}
          onClose={() => setAssistOpen(false)}
          onPostingActivated={onPostingActivated}
          onCaptureRefined={(id, refined) => {
            setCapRow((row) => ({ ...row, post_text_refined: refined }));
            onCaptureRefined?.(id, refined);
          }}
        />
      )}
    </li>
  );
}