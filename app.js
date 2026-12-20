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

let items = [];
let draftTabs = [];
let users = [];
let activeIndex = 0;
let currentSession = null;
let memoryWriteKey = "";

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

function normalizeItem(item, index) {
  if (typeof item === "string") return { title: item, description: "" };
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
    bodyEl.textContent = "Voeg waarden toe aan de array in je JSONBin.";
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

function renderTabsEditor() {
  tabsEditorList.innerHTML = "";
  draftTabs.forEach((title, idx) => {
    const row = document.createElement("div");
    row.className = "admin-row";

    const input = document.createElement("input");
    input.type = "text";
    input.value = title;
    input.placeholder = `Tabblad ${idx + 1}`;
    input.addEventListener("input", () => {
      draftTabs[idx] = input.value;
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

    row.append(input, upBtn, downBtn, delBtn);
    tabsEditorList.appendChild(row);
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

    items = extractArray(tabsRes.payload);
    draftTabs = items.map((item, i) => normalizeItem(item, i).title);
    users = extractUsers(usersRes.payload);

    activeIndex = 0;
    renderTabs();
    renderPanel();

    if (currentSession?.role === "admin") {
      renderTabsEditor();
      renderUsersList();
    }

    statusEl.textContent = tabsRes.fromCache
      ? "Uit cache (5 min)"
      : `Bijgewerkt: ${new Date().toLocaleTimeString("nl-NL")}`;
  } catch (err) {
    const cachedRaw = sessionStorage.getItem(TABS_CACHE_KEY);
    if (cachedRaw) {
      const cached = JSON.parse(cachedRaw);
      items = extractArray(cached.payload);
      renderTabs();
      showError(`Kon niet verversen (${err.message}). Laatst bekende data wordt getoond.`);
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
  adminSection.hidden = !isAdmin;
  if (!isAdmin) {
    memoryWriteKey = "";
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
  showLogin();
});

clearKeyBtn.addEventListener("click", () => {
  memoryWriteKey = "";
  syncKeyStatus();
  tabsAdminStatus.textContent = "Write-key uit geheugen verwijderd.";
});

addTabBtn.addEventListener("click", () => {
  draftTabs.push("");
  renderTabsEditor();
});

saveTabsBtn.addEventListener("click", async () => {
  const cleaned = draftTabs.map((t) => t.trim()).filter(Boolean);
  if (!cleaned.length) {
    tabsAdminStatus.textContent = "Minimaal 1 tabblad is vereist.";
    return;
  }

  saveTabsBtn.disabled = true;
  tabsAdminStatus.textContent = "Tabbladen opslaan...";
  try {
    const payload = await putBin(TABS_BIN_ID, TABS_CACHE_KEY, cleaned);
    items = extractArray(payload);
    draftTabs = items.map((item, i) => normalizeItem(item, i).title);
    activeIndex = 0;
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