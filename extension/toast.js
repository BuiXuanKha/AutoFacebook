const TOAST_TTL_MS = 5500;
const MAX_VISIBLE = 7;

function getToastHost() {
  const root = document.documentElement || document.body;
  let host = document.getElementById("autofb-toast-stack");
  if (!host) {
    host = document.createElement("div");
    host.id = "autofb-toast-stack";
    host.setAttribute("aria-live", "polite");
    root.appendChild(host);
  } else if (host.parentElement !== root) {
    root.appendChild(host);
  }
  return host;
}

function showToast(msg, kind = "ok") {
  const host = getToastHost();
  const item = document.createElement("div");
  item.className = `autofb-toast autofb-toast-${kind}`;
  item.textContent = msg;
  host.appendChild(item);

  while (host.children.length > MAX_VISIBLE) {
    host.firstChild.remove();
  }

  window.setTimeout(() => {
    item.remove();
    if (!host.children.length) host.remove();
  }, TOAST_TTL_MS);
}

globalThis.__scanpostfbShowToast = showToast;