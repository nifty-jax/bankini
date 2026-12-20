const cfg = window.DASHBOARD_CONFIG || {};

const TABS_BIN_ID = cfg.tabsBinId || "";
const USERS_BIN_ID = cfg.usersBinId || "";
const FIXED_ADMIN_USERNAME = String(cfg.fixedAdminUsername || "admin").trim().toLowerCase();
const ENCRYPTED_MASTER_KEY = cfg.encryptedMasterKey || {};
const TTL_MS = Number(cfg.ttlMs) || 5 * 60 * 1000;

const TABS_CACHE_KEY = `jsonbin_tabs_${TABS_BIN_ID}`;
const USERS_CACHE_KEY = `jsonbin_users_${USERS_BIN_ID}`;
const THEME_KEY = "dashboard_theme";
const SESSION_KEY = `dashboard_session_${TABS_BIN_ID}`;

const ADMIN_TAB_ID = "__admin__";

const loginView = document.getElementById("loginView");
const dashboardView = document.getElementById("dashboardView");
const loginForm = document.getElementById("loginForm");
const usernameInput = document.getElementById("usernameInput");
const passcodeField = document.getElementById("passcodeField");
const passcodeInput = document.getElementById("passcodeInput");
const loginError = document.getElementById("loginError");
const loginThemeBtn = document.getElementById("loginThemeBtn");

const userBadge = document.getElementById("userBadge");
const logoutBtn = document.getElementById("logoutBtn");
const tabsEl = document.getElementById("tabs");
const titleEl = document.getElementById("panelTitle");
const bodyEl = document.getElementById("panelBody");
const chartWrap = document.getElementById("chartWrap");
const chartCanvas = document.getElementById("chartCanvas");
const statusEl = document.getElementById("status");
const panelEl = document.getElementById("panel");
const refreshBtn = document.getElementById("refreshBtn");
const themeBtn = document.getElementById("themeBtn");

const adminSection = document.getElementById("adminSection");
const keyStateStatus = document.getElementById("keyStateStatus");
const clearKeyBtn = document.getElementById("clearKeyBtn");
const tabsEditorList = document.getElementById("tabsEditorList");
const addTabBtn = document.getElementById("addTabBtn");
const saveTabsBtn = document.getElementById("saveTabsBtn");
const tabsAdminStatus = document.getElementById("tabsAdminStatus");

const newUsernameInput = document.getElementById("newUsernameInput");
const addUserBtn = document.getElementById("addUserBtn");
const usersListEl = document.getElementById("usersList");
const saveUsersBtn = document.getElementById("saveUsersBtn");
const usersAdminStatus = document.getElementById("usersAdminStatus");

/** @type {{ name: string, data: number[] }[]} */
let items = [];
/** @type {{ name: string, dataText: string }[]} */
let draftTabs = [];
let users = [];
/** activeIndex: number for data tabs, or ADMIN_TAB_ID for admin */
let activeIndex = 0;
let currentSession = null;
let memoryWriteKey = "";
/** @type {Chart | null} */
let priceChart = null;

function fromBase64(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function decryptMasterKey(password, payload) {
  if (!payload?.salt || !payload?.iv || !payload?.ciphertext) {
    throw new Error("encryptedMasterKey is nog niet ingevuld in config.js.");
  }
  if (!window.crypto?.subtle) {
    throw new Error("Web Crypto niet beschikbaar in deze context.");
  }

  const salt = fromBase64(payload.salt);
  const iv = fromBase64(payload.iv);
  const ciphertext = fromBase64(payload.ciphertext);
  const iterations = Number(payload.iterations) || 250000;

  const baseKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"]
  );

  const aesKey = await crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt,
      iterations,
      hash: "SHA-256"
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"]
  );

  const plainBuffer = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv },
    aesKey,
    ciphertext
  );

  return new TextDecoder().decode(plainBuffer).trim();
}

function syncPasscodeField() {
  const isAdminName = usernameInput.value.trim().toLowerCase() === FIXED_ADMIN_USERNAME;
  passcodeField.hidden = !isAdminName;
  passcodeInput.required = isAdminName;
  if (!isAdminName) passcodeInput.value = "";
}

function syncKeyStatus() {
  if (currentSession?.role !== "admin") return;
  keyStateStatus.textContent = memoryWriteKey
    ? "Write-key ontgrendeld in het geheugen van dit tabblad."
    : "Write-key niet in geheugen. Log opnieuw in met admin-wachtwoord om op te slaan.";
}

function syncThemeButtons() {
  const isDark = document.documentElement.dataset.theme === "dark";
  const label = isDark ? "Licht" : "Donker";
  themeBtn.textContent = label;
  loginThemeBtn.textContent = label;
  themeBtn.setAttribute("aria-pressed", String(isDark));
  loginThemeBtn.setAttribute("aria-pressed", String(isDark));
}

function toggleTheme() {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  localStorage.setItem(THEME_KEY, next);
  syncThemeButtons();
  if (priceChart && activeIndex !== ADMIN_TAB_ID) {
    renderPanel();
  }
}

function getSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.authenticated && typeof parsed.username === "string") {
      return parsed;
    }
  } catch (_) {}
  return null;
}

function showLogin(message = "") {
  dashboardView.hidden = true;
  loginView.hidden = false;
  destroyChart();
  syncPasscodeField();
  if (message) {
    loginError.textContent = message;
    loginError.hidden = false;
  } else {
    loginError.hidden = true;
    loginError.textContent = "";
  }
}

function extractArray(payload) {
  const record = payload?.record ?? payload;
  if (Array.isArray(record)) return record;
  if (Array.isArray(record?.tabs)) return record.tabs;
  if (Array.isArray(record?.widgets)) return record.widgets;
  return [];
}

function extractUsers(payload) {
  const record = payload?.record ?? payload;
  const list = Array.isArray(record) ? record : Array.isArray(record?.users) ? record.users : [];
  return list
    .filter((u) => u && typeof u.username === "string")
    .map((u) => ({
      username: u.username.trim().toLowerCase(),
      active: u.active !== false
    }));
}

/**
 * Normalize any stored tab shape to { name, data: number[] }.
 * Supports legacy string / {title,description} and new {name,data}.
 */
function normalizeItem(item, index) {
  if (typeof item === "string") {
    return { name: item, data: [] };
  }
  if (item && typeof item === "object") {
    const name = String(
      item.name ?? item.title ?? item.label ?? `Tab ${index + 1}`
    ).trim() || `Tab ${index + 1}`;

    let data = [];
    if (Array.isArray(item.data)) {
      data = item.data
        .map((v) => Number(v))
        .filter((n) => Number.isFinite(n));
    }

    return { name, data };
  }
  return { name: `Tab ${index + 1}`, data: [] };
}

function parseDataText(text) {
  if (!text || typeof text !== "string") return [];
  return text
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => Number(s.replace(",", ".")))
    .filter((n) => Number.isFinite(n));
}

function dataToText(arr) {
  return Array.isArray(arr) ? arr.join(", ") : "";
}

async function fetchBin(binId, cacheKey, forceRefresh = false) {
  if (!binId) throw new Error("Bin ID ontbreekt in config.js.");

  if (!forceRefresh) {
    const cachedRaw = sessionStorage.getItem(cacheKey);
    if (cachedRaw) {
      try {
        const cached = JSON.parse(cachedRaw);
        if (Date.now() - cached.savedAt < TTL_MS) {
          return { payload: cached.payload, fromCache: true };
        }
      } catch (_) {}
    }
  }

  const res = await fetch(`https://api.jsonbin.io/v3/b/${binId}/latest`, {
    headers: { "X-Bin-Meta": "false" }
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);

  const payload = await res.json();
  sessionStorage.setItem(cacheKey, JSON.stringify({ savedAt: Date.now(), payload }));
  return { payload, fromCache: false };
}

async function putBin(binId, cacheKey, bodyData) {
  if (!binId) throw new Error("Bin ID ontbreekt in config.js.");
  if (currentSession?.role !== "admin") {
    throw new Error("Alleen de admin mag wijzigen.");
  }
  if (!memoryWriteKey) {
    throw new Error("Write-key is niet ontgrendeld. Log opnieuw in met je admin-wachtwoord.");
  }

  const res = await fetch(`https://api.jsonbin.io/v3/b/${binId}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      "X-Master-Key": memoryWriteKey
    },
    body: JSON.stringify(bodyData)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);

  const result = await res.json();
  const payload = { record: result?.record ?? bodyData };
  sessionStorage.setItem(cacheKey, JSON.stringify({ savedAt: Date.now(), payload }));
  return payload;
}

function destroyChart() {
  if (priceChart) {
    priceChart.destroy();
    priceChart = null;
  }
}

function getChartColors() {
  const isDark = document.documentElement.dataset.theme === "dark";
  return {
    line: isDark ? "#60a5fa" : "#1d4ed8",
    fill: isDark ? "rgba(96, 165, 250, 0.18)" : "rgba(29, 78, 216, 0.12)",
    grid: isDark ? "rgba(154, 164, 184, 0.2)" : "rgba(92, 98, 112, 0.15)",
    text: isDark ? "#9aa4b8" : "#5c6270"
  };
}

function renderChart(item) {
  destroyChart();

  if (!window.Chart || !chartCanvas) {
    chartWrap.hidden = true;
    bodyEl.textContent = "Chart.js kon niet geladen worden.";
    return;
  }

  const data = item.data || [];
  if (!data.length) {
    chartWrap.hidden = true;
    bodyEl.textContent = "Geen prijsdata voor dit tabblad.";
    return;
  }

  bodyEl.textContent = `${data.length} datapunt${data.length === 1 ? "" : "en"}`;
  chartWrap.hidden = false;

  const labels = data.map((_, i) => String(i + 1));
  const colors = getChartColors();

  priceChart = new Chart(chartCanvas, {
    type: "line",
    data: {
      labels,
      datasets: [
        {
          label: item.name,
          data,
          borderColor: colors.line,
          backgroundColor: colors.fill,
          fill: true,
          tension: 0.25,
          pointRadius: 3,
          pointHoverRadius: 5,
          borderWidth: 2
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label(ctx) {
              const v = ctx.parsed.y;
              return Number.isFinite(v) ? ` ${v}` : "";
            }
          }
        }
      },
      scales: {
        x: {
          title: { display: true, text: "Volgorde", color: colors.text },
          ticks: { color: colors.text },
          grid: { color: colors.grid }
        },
        y: {
          title: { display: true, text: "Prijs", color: colors.text },
          ticks: { color: colors.text },
          grid: { color: colors.grid },
          beginAtZero: false
        }
      }
    }
  });
}

function showAdminView() {
  destroyChart();
  panelEl.hidden = true;
  adminSection.hidden = false;
  renderTabsEditor();
  renderUsersList();
  syncKeyStatus();
}

function showDataView() {
  adminSection.hidden = true;
  panelEl.hidden = false;
}

function renderPanel() {
  const oldError = panelEl.querySelector(".error");
  if (oldError) oldError.remove();

  if (activeIndex === ADMIN_TAB_ID) {
    showAdminView();
    return;
  }

  showDataView();

  if (!items.length) {
    titleEl.textContent = "Geen tabbladen gevonden";
    bodyEl.textContent = "Voeg waarden toe aan de array in je JSONBin.";
    chartWrap.hidden = true;
    destroyChart();
    return;
  }

  const idx = typeof activeIndex === "number" ? activeIndex : 0;
  const current = items[idx] ?? items[0];
  titleEl.textContent = current.name;
  renderChart(current);
}

function renderTabs() {
  tabsEl.innerHTML = "";

  items.forEach((item, index) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tab";
    btn.role = "tab";
    btn.textContent = item.name;
    btn.setAttribute("aria-selected", String(activeIndex === index));
    btn.addEventListener("click", () => {
      activeIndex = index;
      renderTabs();
      renderPanel();
    });
    tabsEl.appendChild(btn);
  });

  // Admin tab — only for admin role
  if (currentSession?.role === "admin") {
    const adminBtn = document.createElement("button");
    adminBtn.type = "button";
    adminBtn.className = "tab admin-tab";
    adminBtn.role = "tab";
    adminBtn.textContent = "Admin";
    adminBtn.setAttribute("aria-selected", String(activeIndex === ADMIN_TAB_ID));
    adminBtn.addEventListener("click", () => {
      activeIndex = ADMIN_TAB_ID;
      renderTabs();
      renderPanel();
    });
    tabsEl.appendChild(adminBtn);
  }
}

function showError(message) {
  showDataView();
  renderPanel();
  const div = document.createElement("div");
  div.className = "error";
  div.textContent = message;
  panelEl.prepend(div);
}

function renderTabsEditor() {
  tabsEditorList.innerHTML = "";
  draftTabs.forEach((row, idx) => {
    const el = document.createElement("div");
    el.className = "admin-row";

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.value = row.name;
    nameInput.placeholder = `Naam tabblad ${idx + 1}`;
    nameInput.addEventListener("input", () => {
      draftTabs[idx].name = nameInput.value;
    });

    const dataInput = document.createElement("input");
    dataInput.type = "text";
    dataInput.className = "data-input";
    dataInput.value = row.dataText;
    dataInput.placeholder = "100, 200, 300";
    dataInput.addEventListener("input", () => {
      draftTabs[idx].dataText = dataInput.value;
    });

    const upBtn = document.createElement("button");
    upBtn.type = "button";
    upBtn.className = "theme-btn";
    upBtn.textContent = "↑";
    upBtn.disabled = idx === 0;
    upBtn.addEventListener("click", () => {
      [draftTabs[idx - 1], draftTabs[idx]] = [draftTabs[idx], draftTabs[idx - 1]];
      renderTabsEditor();
    });

    const downBtn = document.createElement("button");
    downBtn.type = "button";
    downBtn.className = "theme-btn";
    downBtn.textContent = "↓";
    downBtn.disabled = idx === draftTabs.length - 1;
    downBtn.addEventListener("click", () => {
      [draftTabs[idx + 1], draftTabs[idx]] = [draftTabs[idx], draftTabs[idx + 1]];
      renderTabsEditor();
    });

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "theme-btn";
    delBtn.textContent = "Verwijder";
    delBtn.addEventListener("click", () => {
      draftTabs.splice(idx, 1);
      renderTabsEditor();
    });

    el.append(nameInput, dataInput, upBtn, downBtn, delBtn);
    tabsEditorList.appendChild(el);
  });
}

function renderUsersList() {
  usersListEl.innerHTML = "";
  if (!users.length) {
    const empty = document.createElement("div");
    empty.className = "status";
    empty.textContent = "Geen gebruikers in JSONBin.";
    usersListEl.appendChild(empty);
    return;
  }

  users.forEach((user, idx) => {
    const row = document.createElement("div");
    row.className = "user-row";

    const nameEl = document.createElement("span");
    nameEl.textContent = `${user.username}${user.active ? "" : " (inactief)"}`;

    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "theme-btn";
    toggleBtn.textContent = user.active ? "Deactiveer" : "Activeer";
    toggleBtn.addEventListener("click", () => {
      users[idx].active = !users[idx].active;
      renderUsersList();
    });

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "theme-btn";
    delBtn.textContent = "Verwijder";
    delBtn.addEventListener("click", () => {
      users.splice(idx, 1);
      renderUsersList();
    });

    row.append(nameEl, toggleBtn, delBtn);
    usersListEl.appendChild(row);
  });
}

async function loadAllData(forceRefresh = false) {
  statusEl.textContent = "Ophalen...";
  try {
    const [tabsRes, usersRes] = await Promise.all([
      fetchBin(TABS_BIN_ID, TABS_CACHE_KEY, forceRefresh),
      fetchBin(USERS_BIN_ID, USERS_CACHE_KEY, forceRefresh)
    ]);

    const raw = extractArray(tabsRes.payload);
    items = raw.map((item, i) => normalizeItem(item, i));
    draftTabs = items.map((item) => ({
      name: item.name,
      dataText: dataToText(item.data)
    }));
    users = extractUsers(usersRes.payload);

    if (activeIndex !== ADMIN_TAB_ID) {
      activeIndex = items.length ? 0 : ADMIN_TAB_ID;
    }
    if (activeIndex === ADMIN_TAB_ID && currentSession?.role !== "admin") {
      activeIndex = 0;
    }

    renderTabs();
    renderPanel();

    statusEl.textContent = tabsRes.fromCache
      ? "Uit cache (5 min)"
      : `Bijgewerkt: ${new Date().toLocaleTimeString("nl-NL")}`;
  } catch (err) {
    const cachedRaw = sessionStorage.getItem(TABS_CACHE_KEY);
    if (cachedRaw) {
      try {
        const cached = JSON.parse(cachedRaw);
        items = extractArray(cached.payload).map((item, i) => normalizeItem(item, i));
        draftTabs = items.map((item) => ({
          name: item.name,
          dataText: dataToText(item.data)
        }));
        renderTabs();
        showError(`Kon niet verversen (${err.message}). Laatst bekende data wordt getoond.`);
      } catch (_) {
        items = [];
        renderTabs();
        showError(`Laden mislukt (${err.message}). Controleer config.js en public-status.`);
      }
    } else {
      items = [];
      renderTabs();
      showError(`Laden mislukt (${err.message}). Controleer config.js en public-status.`);
    }
    statusEl.textContent = "Fout bij laden";
  }
}

function showDashboard(session) {
  currentSession = session;
  loginView.hidden = true;
  dashboardView.hidden = false;
  userBadge.textContent = `${session.username} (${session.role})`;

  const isAdmin = session.role === "admin";
  if (!isAdmin) {
    memoryWriteKey = "";
    if (activeIndex === ADMIN_TAB_ID) activeIndex = 0;
  }
  syncKeyStatus();

  loadAllData(false);
}

usernameInput.addEventListener("input", syncPasscodeField);

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const username = usernameInput.value.trim().toLowerCase();
  const passcode = passcodeInput.value;

  if (!username) {
    showLogin("Vul een gebruikersnaam in.");
    return;
  }

  if (username === FIXED_ADMIN_USERNAME) {
    if (!passcode) {
      showLogin("Vul het admin-wachtwoord in.");
      return;
    }
    try {
      memoryWriteKey = await decryptMasterKey(passcode, ENCRYPTED_MASTER_KEY);
      const session = { authenticated: true, username: FIXED_ADMIN_USERNAME, role: "admin" };
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
      passcodeInput.value = "";
      showDashboard(session);
    } catch (err) {
      memoryWriteKey = "";
      showLogin(`Ongeldig admin-wachtwoord of onjuiste configuratie (${err.message}).`);
    }
    return;
  }

  try {
    const usersRes = await fetchBin(USERS_BIN_ID, USERS_CACHE_KEY, false);
    const binUsers = extractUsers(usersRes.payload);
    const match = binUsers.find((u) => u.username === username && u.active);

    if (!match) {
      showLogin("Gebruiker niet gevonden of inactief.");
      return;
    }

    memoryWriteKey = "";
    const session = { authenticated: true, username: match.username, role: "user" };
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    passcodeInput.value = "";
    showDashboard(session);
  } catch (err) {
    showLogin(`Kon gebruikerslijst niet controleren (${err.message}).`);
  }
});

logoutBtn.addEventListener("click", () => {
  sessionStorage.removeItem(SESSION_KEY);
  memoryWriteKey = "";
  currentSession = null;
  passcodeInput.value = "";
  destroyChart();
  showLogin();
});

clearKeyBtn.addEventListener("click", () => {
  memoryWriteKey = "";
  syncKeyStatus();
  tabsAdminStatus.textContent = "Write-key uit geheugen verwijderd.";
});

addTabBtn.addEventListener("click", () => {
  draftTabs.push({ name: "", dataText: "" });
  renderTabsEditor();
});

saveTabsBtn.addEventListener("click", async () => {
  const cleaned = draftTabs
    .map((row) => ({
      name: String(row.name || "").trim(),
      data: parseDataText(row.dataText)
    }))
    .filter((row) => row.name);

  if (!cleaned.length) {
    tabsAdminStatus.textContent = "Minimaal 1 tabblad met een naam is vereist.";
    return;
  }

  saveTabsBtn.disabled = true;
  tabsAdminStatus.textContent = "Tabbladen opslaan...";
  try {
    const payload = await putBin(TABS_BIN_ID, TABS_CACHE_KEY, cleaned);
    const raw = extractArray(payload);
    items = raw.map((item, i) => normalizeItem(item, i));
    draftTabs = items.map((item) => ({
      name: item.name,
      dataText: dataToText(item.data)
    }));
    activeIndex = items.length ? 0 : ADMIN_TAB_ID;
    renderTabs();
    renderPanel();
    renderTabsEditor();
    tabsAdminStatus.textContent = "Tabbladen opgeslagen naar JSONBin.";
  } catch (err) {
    tabsAdminStatus.textContent = `Opslaan mislukt (${err.message}).`;
  } finally {
    saveTabsBtn.disabled = false;
  }
});

addUserBtn.addEventListener("click", () => {
  const name = newUsernameInput.value.trim().toLowerCase();
  if (!name) {
    usersAdminStatus.textContent = "Vul een gebruikersnaam in.";
    return;
  }
  if (name === FIXED_ADMIN_USERNAME || users.some((u) => u.username === name)) {
    usersAdminStatus.textContent = "Gebruikersnaam bestaat al.";
    return;
  }

  users.push({ username: name, active: true });
  newUsernameInput.value = "";
  renderUsersList();
  usersAdminStatus.textContent = "Toegevoegd aan concept — klik op 'Gebruikers opslaan'.";
});

saveUsersBtn.addEventListener("click", async () => {
  saveUsersBtn.disabled = true;
  usersAdminStatus.textContent = "Gebruikers opslaan...";
  try {
    const payload = await putBin(USERS_BIN_ID, USERS_CACHE_KEY, { users });
    users = extractUsers(payload);
    renderUsersList();
    usersAdminStatus.textContent = "Gebruikers opgeslagen naar JSONBin.";
  } catch (err) {
    usersAdminStatus.textContent = `Opslaan mislukt (${err.message}).`;
  } finally {
    saveUsersBtn.disabled = false;
  }
});

themeBtn.addEventListener("click", toggleTheme);
loginThemeBtn.addEventListener("click", toggleTheme);
refreshBtn.addEventListener("click", () => loadAllData(true));

syncThemeButtons();
syncPasscodeField();

const existingSession = getSession();
if (existingSession) {
  showDashboard(existingSession);
} else {
  showLogin();
}
