const API_URL = import.meta.env.VITE_API_URL || "http://localhost:3847";
const API_TOKEN = import.meta.env.VITE_API_TOKEN || "";

async function request(path, options = {}) {
  const headers = {
    "Content-Type": "application/json",
    ...(API_TOKEN ? { Authorization: `Bearer ${API_TOKEN}` } : {}),
    ...options.headers,
  };
  const res = await fetch(`${API_URL}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

export function listLandOwners({ q = "", limit = 50, offset = 0 } = {}) {
  const params = new URLSearchParams({ limit, offset });
  if (q) params.set("q", q);
  return request(`/api/land-owners?${params}`);
}

export function getLandOwner(id) {
  return request(`/api/land-owners/${id}`);
}

export function listAllCaptures() {
  return request("/api/land-owners/all-captures");
}

export function updateLandOwner(id, body) {
  return request(`/api/land-owners/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function createLandOwner(body) {
  return request("/api/land-owners", {
    method: "POST",
    body: JSON.stringify({ source: "web_manual", ...body }),
  });
}

export function deleteLandOwner(id) {
  return request(`/api/land-owners/${id}`, { method: "DELETE" });
}

export function setActivePostingCapture(captureId) {
  return request("/api/posting/active", {
    method: "PUT",
    body: JSON.stringify({ capture_id: captureId }),
  });
}

export function getActivePostingCapture() {
  return request("/api/posting/active");
}

export function refineCapture(captureId, { force = false } = {}) {
  return request(`/api/captures/${captureId}/refine`, {
    method: "POST",
    body: JSON.stringify({ force }),
  });
}

export function createCapture(body) {
  return request("/api/captures", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function updateCapture(id, body) {
  return request(`/api/captures/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function deleteCapture(id) {
  return request(`/api/captures/${id}`, { method: "DELETE" });
}