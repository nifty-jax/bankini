const BIN_ID = "6b27f3081b791d55a100e334";
const CACHE_KEY = `jsonbin_tabs_${BIN_ID}`;
const THEME_KEY = "dashboard_theme";
const TTL_MS = 5 * 60 * 1000;

const tabsEl = document.getElementById("tabs");
const titleEl = document.getElementById("panelTitle");
const bodyEl = document.getElementById("panelBody");
const statusEl = document.getElementById("status");
const panelEl = document.getElementById("panel");
const refreshBtn = document.getElementById("refreshBtn");
const themeBtn = document.getElementById("themeBtn");

let items = [];
let activeIndex = 0;

function syncThemeButton() {
  const isDark = document.documentElement.dataset.theme === "dark";
  themeBtn.textContent = isDark ? "Licht" : "Donker";
  themeBtn.setAttribute("aria-pressed", String(isDark));
}

function toggleTheme() {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  localStorage.setItem(THEME_KEY, next);
  syncThemeButton();
}

function extractArray(payload) {
  const record = payload?.record ?? payload;
  if (Array.isArray(record)) return record;
  if (Array.isArray(record?.tabs)) return record.tabs;
  if (Array.isArray(record?.widgets)) return record.widgets;
  return [];
}

function normalizeItem(item, index) {
  if (typeof item === "string") {
    return { title: item, description: "" };
  }
  if (item && typeof item === "object") {
    return {
      title: String(item.title ?? item.name ?? item.label ?? `Tab ${index + 1}`),
      description: String(item.description ?? item.body ?? "")
    };
  }
  return { title: `Tab ${index + 1}`, description: "" };
}

function renderPanel() {
  const oldError = panelEl.querySelector(".error");
  if (oldError) oldError.remove();

  if (!items.length) {
    titleEl.textContent = "Geen tabbladen gevonden";
    bodyEl.textContent = "Voeg waarden toe aan de array in je JSONBin en klik op Ververs data.";
    return;
  }

  const current = normalizeItem(items[activeIndex] ?? items[0], activeIndex);
  titleEl.textContent = current.title;
  bodyEl.textContent = current.description || `Actief tabblad: ${current.title}`;
}

function renderTabs() {
  tabsEl.innerHTML = "";
  items.forEach((rawItem, index) => {
    const item = normalizeItem(rawItem, index);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tab";
    btn.role = "tab";
    btn.textContent = item.title;
    btn.setAttribute("aria-selected", String(index === activeIndex));
    btn.addEventListener("click", () => {
      activeIndex = index;
      renderTabs();
      renderPanel();
    });
    tabsEl.appendChild(btn);
  });
}

function showError(message) {
  renderPanel();
  const div = document.createElement("div");
  div.className = "error";
  div.textContent = message;
  panelEl.prepend(div);
}

async function loadBin(forceRefresh = false) {
  if (!forceRefresh) {
    const cachedRaw = sessionStorage.getItem(CACHE_KEY);
    if (cachedRaw) {
      try {
        const cached = JSON.parse(cachedRaw);
        if (Date.now() - cached.savedAt < TTL_MS) {
          items = extractArray(cached.payload);
          activeIndex = 0;
          renderTabs();
          renderPanel();
          statusEl.textContent = "Uit cache (5 min)";
          return;
        }
      } catch (_) {}
    }
  }

  statusEl.textContent = "Ophalen...";
  try {
    const res = await fetch(`https://api.jsonbin.io/v3/b/${BIN_ID}/latest`, {
      headers: { "X-Bin-Meta": "false" }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const payload = await res.json();
    sessionStorage.setItem(CACHE_KEY, JSON.stringify({ savedAt: Date.now(), payload }));
    items = extractArray(payload);
    activeIndex = 0;
    renderTabs();
    renderPanel();
    statusEl.textContent = `Bijgewerkt: ${new Date().toLocaleTimeString("nl-NL")}`;
  } catch (err) {
    const cachedRaw = sessionStorage.getItem(CACHE_KEY);
    if (cachedRaw) {
      const cached = JSON.parse(cachedRaw);
      items = extractArray(cached.payload);
      renderTabs();
      showError(`Kon niet verversen (${err.message}). Laatst bekende data wordt getoond.`);
    } else {
      items = [];
      renderTabs();
      showError(`Laden mislukt (${err.message}). Controleer je BIN_ID en public-status.`);
    }
    statusEl.textContent = "Fout bij laden";
  }
}

themeBtn.addEventListener("click", toggleTheme);
refreshBtn.addEventListener("click", () => loadBin(true));

syncThemeButton();
loadBin(false);

