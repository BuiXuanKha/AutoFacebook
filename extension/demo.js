const PHONE_REGEX =
  /(?:\+?84|0)(?:[\s.\-_]*\d){8,12}|(?:\+84|0)\d{9,10}/g;

function extractPhones(text) {
  const raw = text.match(PHONE_REGEX) || [];
  const set = new Set();
  for (const r of raw) {
    let d = r.replace(/\D/g, "");
    if (d.startsWith("84")) d = `0${d.slice(2)}`;
    if (d.startsWith("0") && d.length >= 10 && d.length <= 11) set.add(d);
  }
  return [...set];
}

function showToast(message, kind) {
  let el = document.getElementById("autofb-toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "autofb-toast";
    document.body.appendChild(el);
  }
  el.className = `autofb-toast autofb-toast-${kind}`;
  el.textContent = message;
  el.style.opacity = "1";
}

document.getElementById("demo-btn")?.addEventListener("click", () => {
  const link = document.querySelector("[data-demo-name]");
  const text = document.getElementById("demo-text")?.innerText || "";
  const phones = extractPhones(text);
  const lines = [
    "=== Dữ liệu extension sẽ gửi ===",
    `Tên: ${link?.innerText || ""}`,
    `Profile: ${link?.href || ""}`,
    `SĐT: ${phones.join(", ") || "(không thấy)"}`,
    "---",
    text.trim().slice(0, 400),
  ];
  showToast(
    phones.length
      ? `Tìm thấy ${phones.length} SĐT — xem hộp thoại`
      : "Không thấy SĐT — vẫn lưu profile",
    phones.length ? "ok" : "warn"
  );
  alert(lines.join("\n"));
});