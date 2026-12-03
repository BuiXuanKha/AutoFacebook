const DEFAULT_API_URL = "http://localhost:3847";
const DEFAULT_API_TOKEN = "autofb-dev-token-change-in-production";

const apiUrl = document.getElementById("apiUrl");
const apiToken = document.getElementById("apiToken");
const saveBtn = document.getElementById("save");
const testBtn = document.getElementById("test");
const status = document.getElementById("status");

chrome.storage.sync.get(
  { apiUrl: DEFAULT_API_URL, apiToken: DEFAULT_API_TOKEN },
  (data) => {
    apiUrl.value = data.apiUrl || DEFAULT_API_URL;
    apiToken.value = data.apiToken || DEFAULT_API_TOKEN;
  }
);

saveBtn.addEventListener("click", () => {
  chrome.storage.sync.set(
    {
      apiUrl: apiUrl.value.trim() || DEFAULT_API_URL,
      apiToken: apiToken.value.trim() || DEFAULT_API_TOKEN,
    },
    () => {
      status.className = "ok";
      status.textContent = "Đã lưu — có thể bấm nút cam trên Facebook.";
    }
  );
});

testBtn.addEventListener("click", () => {
  status.className = "";
  status.textContent = "Đang kiểm tra…";
  chrome.storage.sync.set(
    {
      apiUrl: apiUrl.value.trim() || DEFAULT_API_URL,
      apiToken: apiToken.value.trim() || DEFAULT_API_TOKEN,
    },
    () => {
      chrome.runtime.sendMessage({ type: "TEST_API" }, (res) => {
        status.className = res?.ok ? "ok" : "err";
        status.textContent = res?.message || "Lỗi";
      });
    }
  );
});