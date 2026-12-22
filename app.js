const cfg = window.DASHBOARD_CONFIG || {};

const ASSETS_BIN_ID = cfg.assetsBinId || "";
const USERS_BIN_ID = cfg.usersBinId || "";
const FIXED_ADMIN_USERNAME = String(cfg.fixedAdminUsername || "admin").trim().toLowerCase();
const ENCRYPTED_MASTER_KEY = cfg.encryptedMasterKey || {};
const TTL_MS = Number(cfg.ttlMs) || 5 * 60 * 1000;

const ASSETS_CACHE_KEY = `jsonbin_assets_${ASSETS_BIN_ID}`;
const USERS_CACHE_KEY = `jsonbin_users_${USERS_BIN_ID}`;
const THEME_KEY = "dashboard_theme";
const SESSION_KEY = `dashboard_session_${ASSETS_BIN_ID}`;

const VIEW_PORTFOLIO = "__portfolio__";
const VIEW_ADMIN_ASSETS = "__admin_assets__";
const VIEW_ADMIN_TRANSACTIONS = "__admin_transactions__";
const VIEW_ADMIN_USERS = "__admin_users__";

const loginView = document.getElementById("loginView");
const dashboardView = document.getElementById("dashboardView");
const loginForm = document.getElementById("loginForm");
const usernameInput = document.getElementById("usernameInput");
const passcodeField = document.getElementById("passcodeField");
const passcodeInput = document.getElementById("passcodeInput");
const loginError = document.getElementById("loginError");
const loginThemeBtn = document.getElementById("loginThemeBtn");

const userBadge = document.getElementById("userBadge");
const portfolioSummary = document.getElementById("portfolioSummary");
const logoutBtn = document.getElementById("logoutBtn");
const tabsEl = document.getElementById("tabs");
const titleEl = document.getElementById("panelTitle");
const bodyEl = document.getElementById("panelBody");
const holdingInfoEl = document.getElementById("holdingInfo");
const chartWrap = document.getElementById("chartWrap");
const chartCanvas = document.getElementById("chartCanvas");
const statusEl = document.getElementById("status");
const panelEl = document.getElementById("panel");
const refreshBtn = document.getElementById("refreshBtn");
const themeBtn = document.getElementById("themeBtn");

const adminSection = document.getElementById("adminSection");
const keyStateStatus = document.getElementById("keyStateStatus");
const clearKeyBtn = document.getElementById("clearKeyBtn");

const adminAssetsBlock = document.getElementById("adminAssetsBlock");
const adminTransactionsBlock = document.getElementById("adminTransactionsBlock");
const adminUsersBlock = document.getElementById("adminUsersBlock");

const assetsEditorList = document.getElementById("assetsEditorList");
const addAssetBtn = document.getElementById("addAssetBtn");
const saveAssetsBtn = document.getElementById("saveAssetsBtn");
const repriceAllBtn = document.getElementById("repriceAllBtn");
const assetsAdminStatus = document.getElementById("assetsAdminStatus");

const newUsernameInput = document.getElementById("newUsernameInput");
const addUserBtn = document.getElementById("addUserBtn");
const usersListEl = document.getElementById("usersList");
const saveUsersBtn = document.getElementById("saveUsersBtn");
const usersAdminStatus = document.getElementById("usersAdminStatus");

const tradeUserSelect = document.getElementById("tradeUserSelect");
const tradeUserOverview = document.getElementById("tradeUserOverview");
const tradeAssetSelect = document.getElementById("tradeAssetSelect");
const tradeAssetField = document.getElementById("tradeAssetField");
const tradeSideSelect = document.getElementById("tradeSideSelect");
const tradeQtyInput = document.getElementById("tradeQtyInput");
const tradeQtyLabel = document.getElementById("tradeQtyLabel");
const tradePreview = document.getElementById("tradePreview");
const executeTradeBtn = document.getElementById("executeTradeBtn");
const tradeAdminStatus = document.getElementById("tradeAdminStatus");

/** @type {{ id: string, label: string, data: number[] }[]} */
let assets = [];
/** @type {{ id: string, label: string, dataText: string }[]} */
let draftAssets = [];
/** @type {{ username: string, active: boolean, balances: Record<string, number> }[]} */
let users = [];
/** activeIndex: number for data assets, or VIEW_* constants */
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

function isChristmasSeason() {
  return new Date().getMonth() === 11;
}

function applySeasonalTheme() {
  if (isChristmasSeason()) {
    document.documentElement.dataset.season = "christmas";
  } else {
    delete document.documentElement.dataset.season;
  }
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
  if (priceChart && typeof activeIndex === "number") {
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
  if (Array.isArray(record?.assets)) return record.assets;
  return [];
}

function extractUsers(payload) {
  const record = payload?.record ?? payload;
  const list = Array.isArray(record) ? record : Array.isArray(record?.users) ? record.users : [];
  return list
    .filter((u) => u && typeof u.username === "string")
    .map((u) => {
      const balances = {};
      if (u.balances && typeof u.balances === "object") {
        for (const [k, v] of Object.entries(u.balances)) {
          const n = Math.round(Number(v));
          if (Number.isFinite(n)) balances[k] = n;
        }
      }
      if (balances.EUR === undefined) balances.EUR = 0;
      return {
        username: u.username.trim().toLowerCase(),
        active: u.active !== false,
        balances
      };
    });
}

function normalizeAsset(item, index) {
  if (!item || typeof item !== "object") {
    return { id: `asset-${index + 1}`, label: `Asset ${index + 1}`, data: [] };
  }

  const label = String(item.label ?? `Asset ${index + 1}`).trim() || `Asset ${index + 1}`;
  let id = String(item.id ?? "").trim();
  if (!id) id = slugify(label) || `asset-${index + 1}`;

  let data = [];
  if (Array.isArray(item.data)) {
    data = item.data
      .map((v) => Math.round(Number(v)))
      .filter((n) => Number.isFinite(n));
  }

  return { id, label, data };
}

function slugify(text) {
  return String(text || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

function parseDataText(text) {
  if (!text || typeof text !== "string") return [];
  return text
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => Math.round(Number(s.replace(",", "."))))
    .filter((n) => Number.isFinite(n));
}

function dataToText(arr) {
  return Array.isArray(arr) ? arr.join(", ") : "";
}

function getLastPrice(asset) {
  if (!asset || !Array.isArray(asset.data) || !asset.data.length) return null;
  return Math.round(asset.data[asset.data.length - 1]);
}

/**
 * Trend-aware next price.
 * - Looks at the streak of consecutive up/down moves at the end of the series.
 * - Biases the new delta in the current trend direction.
 * - The longer the streak, the higher the chance the trend reverses.
 * - Delta still roughly in [-20, +20], result never below 0.
 */
function computeNextPrice(data) {
  const series = Array.isArray(data) ? data : [];
  const last = series.length ? Math.round(series[series.length - 1]) : 100;

  // Pure random when we have no history to read a trend from
  if (series.length < 2) {
    let next = Math.round(last + (Math.random() * 40 - 20));
    return next < 0 ? 0 : next;
  }

  // Streak of same-direction moves ending at the latest point
  let trendDir = 0; // +1 up, -1 down
  let streak = 0;
  for (let i = series.length - 1; i >= 1; i--) {
    const d = series[i] - series[i - 1];
    const s = Math.sign(d);
    if (s === 0) break;
    if (trendDir === 0) trendDir = s;
    if (s === trendDir) streak += 1;
    else break;
  }

  // Soft momentum from last few deltas (helps when streak is short)
  const lookback = Math.min(5, series.length - 1);
  let momentum = 0;
  for (let i = series.length - lookback; i < series.length; i++) {
    momentum += series[i] - series[i - 1];
  }
  if (trendDir === 0 && momentum !== 0) {
    trendDir = Math.sign(momentum);
    streak = 1;
  }

  // P(reverse) grows with streak: ~20% at 1, ~32% at 2, … capped ~70%
  const pReverse = Math.min(0.18 + streak * 0.12, 0.7);
  const reverse = trendDir !== 0 && Math.random() < pReverse;
  const preferDir = reverse ? -trendDir : trendDir;

  let delta;
  if (preferDir === 0) {
    delta = Math.random() * 40 - 20;
  } else if (Math.random() < 0.72) {
    // Preferred half of the range
    delta = preferDir > 0 ? Math.random() * 20 : -Math.random() * 20;
  } else {
    // Occasional counter-move even when continuing
    delta = preferDir > 0 ? -Math.random() * 20 : Math.random() * 20;
  }

  // Mild size boost when continuing a young streak (momentum feel)
  if (!reverse && streak >= 2 && streak <= 4 && preferDir !== 0) {
    delta *= 1.15;
  }

  let next = Math.round(last + delta);
  if (next < 0) next = 0;
  return next;
}

function getCurrentUserRecord() {
  if (!currentSession) return null;
  return users.find((u) => u.username === currentSession.username) || null;
}

function getHolding(user, assetId) {
  if (!user?.balances) return 0;
  const v = Number(user.balances[assetId]);
  return Number.isFinite(v) ? Math.round(v) : 0;
}

function calcPortfolioValue(user) {
  if (!user) return { eur: 0, holdingsValue: 0, total: 0 };
  const eur = getHolding(user, "EUR");
  let holdingsValue = 0;
  for (const asset of assets) {
    const qty = getHolding(user, asset.id);
    const price = getLastPrice(asset);
    if (qty > 0 && price != null) {
      holdingsValue += qty * price;
    }
  }
  return {
    eur,
    holdingsValue: Math.round(holdingsValue),
    total: Math.round(eur + holdingsValue)
  };
}

function formatNumber(n) {
  if (!Number.isFinite(n)) return "—";
  return Math.round(n).toLocaleString("nl-NL");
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
  const isXmas = document.documentElement.dataset.season === "christmas";

  if (isXmas) {
    return {
      line: isDark ? "#f87171" : "#b91c1c",
      fill: isDark ? "rgba(248, 113, 113, 0.18)" : "rgba(185, 28, 28, 0.12)",
      grid: isDark ? "rgba(154, 164, 184, 0.2)" : "rgba(92, 98, 112, 0.15)",
      text: isDark ? "#9aa4b8" : "#5c6270"
    };
  }

  return {
    line: isDark ? "#60a5fa" : "#1d4ed8",
    fill: isDark ? "rgba(96, 165, 250, 0.18)" : "rgba(29, 78, 216, 0.12)",
    grid: isDark ? "rgba(154, 164, 184, 0.2)" : "rgba(92, 98, 112, 0.15)",
    text: isDark ? "#9aa4b8" : "#5c6270"
  };
}

function renderChart(asset) {
  destroyChart();

  if (!window.Chart || !chartCanvas) {
    chartWrap.hidden = true;
    bodyEl.textContent = "Chart.js kon niet geladen worden.";
    return;
  }

  const data = asset.data || [];
  if (!data.length) {
    chartWrap.hidden = true;
    bodyEl.textContent = "Geen prijsdata voor dit asset.";
    return;
  }

  const last = data[data.length - 1];
  bodyEl.textContent = `${data.length} datapunt${data.length === 1 ? "" : "en"} · Laatste prijs: ${formatNumber(last)} EUR`;
  chartWrap.hidden = false;

  const labels = data.map((_, i) => String(i + 1));
  const colors = getChartColors();

  priceChart = new Chart(chartCanvas, {
    type: "line",
    data: {
      labels,
      datasets: [
        {
          label: asset.label,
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
              return Number.isFinite(v) ? ` ${formatNumber(v)} EUR` : "";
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
          title: { display: true, text: "Prijs (EUR)", color: colors.text },
          ticks: {
            color: colors.text,
            callback(value) {
              return Math.round(value).toLocaleString("nl-NL");
            }
          },
          grid: { color: colors.grid },
          beginAtZero: false
        }
      }
    }
  });
}

function updatePortfolioSummary() {
  if (!portfolioSummary) return;
  if (currentSession?.role === "admin") {
    portfolioSummary.textContent = "";
    portfolioSummary.hidden = true;
    return;
  }
  portfolioSummary.hidden = false;
  const user = getCurrentUserRecord();
  if (!user) {
    portfolioSummary.textContent = "";
    return;
  }
  const { eur, holdingsValue, total } = calcPortfolioValue(user);
  portfolioSummary.innerHTML = `
    <span class="ps-eur">EUR ${formatNumber(eur)}</span>
    <span class="ps-sep">·</span>
    <span class="ps-hold">Belegd ${formatNumber(holdingsValue)}</span>
    <span class="ps-sep">·</span>
    <span class="ps-total">Totaal ${formatNumber(total)}</span>
  `;
}

function isAdminView(idx) {
  return (
    idx === VIEW_ADMIN_ASSETS ||
    idx === VIEW_ADMIN_TRANSACTIONS ||
    idx === VIEW_ADMIN_USERS
  );
}

function showAdminView() {
  destroyChart();
  panelEl.hidden = true;
  adminSection.hidden = false;

  adminAssetsBlock.hidden = activeIndex !== VIEW_ADMIN_ASSETS;
  adminTransactionsBlock.hidden = activeIndex !== VIEW_ADMIN_TRANSACTIONS;
  adminUsersBlock.hidden = activeIndex !== VIEW_ADMIN_USERS;

  if (activeIndex === VIEW_ADMIN_ASSETS) {
    renderAssetsEditor();
  } else if (activeIndex === VIEW_ADMIN_TRANSACTIONS) {
    populateTradeSelects();
    updateTradePreview();
  } else if (activeIndex === VIEW_ADMIN_USERS) {
    renderUsersList();
  }
  syncKeyStatus();
}

function showDataView() {
  adminSection.hidden = true;
  panelEl.hidden = false;
}

function renderPanel() {
  const oldError = panelEl.querySelector(".error");
  if (oldError) oldError.remove();

  if (isAdminView(activeIndex)) {
    showAdminView();
    return;
  }

  showDataView();
  updatePortfolioSummary();

  if (activeIndex === VIEW_PORTFOLIO) {
    renderPortfolioPanel();
    return;
  }

  if (!assets.length) {
    titleEl.textContent = "Geen assets gevonden";
    bodyEl.textContent = "Voeg assets toe via het admin-paneel.";
    holdingInfoEl.hidden = true;
    chartWrap.hidden = true;
    destroyChart();
    return;
  }

  const idx = typeof activeIndex === "number" ? activeIndex : 0;
  const current = assets[idx] ?? assets[0];
  titleEl.textContent = current.label;

  const user = getCurrentUserRecord();
  if (currentSession?.role === "admin" || !user) {
    holdingInfoEl.hidden = true;
  } else {
    const qty = getHolding(user, current.id);
    const price = getLastPrice(current);
    const value = price != null ? qty * price : null;

    holdingInfoEl.hidden = false;
    holdingInfoEl.innerHTML = `
      <div class="holding-row">
        <span>Je bezit: <strong>${qty}</strong></span>
        <span>Huidige prijs: <strong>${price != null ? formatNumber(price) : "—"} EUR</strong></span>
        <span>Waarde: <strong>${value != null ? formatNumber(value) : "—"} EUR</strong></span>
      </div>
    `;
  }

  renderChart(current);
}

function renderPortfolioPanel() {
  destroyChart();
  chartWrap.hidden = true;
  holdingInfoEl.hidden = true;

  const user = getCurrentUserRecord();
  if (!user) {
    titleEl.textContent = "Portefeuille";
    bodyEl.textContent = "Geen gebruikersgegevens gevonden.";
    return;
  }

  titleEl.textContent = "Portefeuille";
  const { eur, total } = calcPortfolioValue(user);

  let rows = `
    <div class="portfolio-table">
      <div class="pt-row pt-head">
        <span>Asset</span>
        <span>Aantal</span>
        <span>Prijs</span>
        <span>Waarde</span>
      </div>
      <div class="pt-row">
        <span>EUR (cash)</span>
        <span>${formatNumber(eur)}</span>
        <span>1</span>
        <span>${formatNumber(eur)}</span>
      </div>
  `;

  for (const asset of assets) {
    const qty = getHolding(user, asset.id);
    if (qty === 0) continue;
    const price = getLastPrice(asset);
    const value = price != null ? qty * price : null;
    rows += `
      <div class="pt-row">
        <span>${escapeHtml(asset.label)}</span>
        <span>${qty}</span>
        <span>${price != null ? formatNumber(price) : "—"}</span>
        <span>${value != null ? formatNumber(value) : "—"}</span>
      </div>
    `;
  }

  rows += `
      <div class="pt-row pt-total">
        <span>Totaal</span>
        <span></span>
        <span></span>
        <span>${formatNumber(total)}</span>
      </div>
    </div>
  `;

  bodyEl.innerHTML = rows;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderTabs() {
  tabsEl.innerHTML = "";
  const isAdmin = currentSession?.role === "admin";

  assets.forEach((asset, index) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tab";
    btn.role = "tab";
    btn.textContent = asset.label;
    btn.setAttribute("aria-selected", String(activeIndex === index));
    btn.addEventListener("click", () => {
      activeIndex = index;
      renderTabs();
      renderPanel();
    });
    tabsEl.appendChild(btn);
  });

  if (isAdmin) {
    const sep = document.createElement("div");
    sep.className = "nav-separator";
    tabsEl.appendChild(sep);

    const sectionLabel = document.createElement("div");
    sectionLabel.className = "nav-section-label";
    sectionLabel.textContent = "Admin";
    tabsEl.appendChild(sectionLabel);

    const adminItems = [
      { id: VIEW_ADMIN_ASSETS, label: "Assets" },
      { id: VIEW_ADMIN_TRANSACTIONS, label: "Transacties" },
      { id: VIEW_ADMIN_USERS, label: "Gebruikers" }
    ];

    adminItems.forEach((item) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tab admin-tab";
      btn.role = "tab";
      btn.textContent = item.label;
      btn.setAttribute("aria-selected", String(activeIndex === item.id));
      btn.addEventListener("click", () => {
        activeIndex = item.id;
        renderTabs();
        renderPanel();
      });
      tabsEl.appendChild(btn);
    });
  } else {
    const sep = document.createElement("div");
    sep.className = "nav-separator";
    tabsEl.appendChild(sep);

    const portBtn = document.createElement("button");
    portBtn.type = "button";
    portBtn.className = "tab";
    portBtn.role = "tab";
    portBtn.textContent = "Portefeuille";
    portBtn.setAttribute("aria-selected", String(activeIndex === VIEW_PORTFOLIO));
    portBtn.addEventListener("click", () => {
      activeIndex = VIEW_PORTFOLIO;
      renderTabs();
      renderPanel();
    });
    tabsEl.appendChild(portBtn);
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

function renderAssetsEditor() {
  assetsEditorList.innerHTML = "";
  draftAssets.forEach((row, idx) => {
    const el = document.createElement("div");
    el.className = "admin-row asset-row";

    const idInput = document.createElement("input");
    idInput.type = "text";
    idInput.value = row.id;
    idInput.placeholder = "id (sleutel)";
    idInput.title = "Stabiele identifier (gebruikt in balances)";
    idInput.addEventListener("input", () => {
      draftAssets[idx].id = idInput.value;
    });

    const labelInput = document.createElement("input");
    labelInput.type = "text";
    labelInput.value = row.label;
    labelInput.placeholder = `Label asset ${idx + 1}`;
    labelInput.addEventListener("input", () => {
      draftAssets[idx].label = labelInput.value;
    });

    const dataInput = document.createElement("input");
    dataInput.type = "text";
    dataInput.className = "data-input";
    dataInput.value = row.dataText;
    dataInput.placeholder = "100, 200, 300";
    dataInput.addEventListener("input", () => {
      draftAssets[idx].dataText = dataInput.value;
    });

    const upBtn = document.createElement("button");
    upBtn.type = "button";
    upBtn.className = "theme-btn";
    upBtn.textContent = "↑";
    upBtn.disabled = idx === 0;
    upBtn.addEventListener("click", () => {
      [draftAssets[idx - 1], draftAssets[idx]] = [draftAssets[idx], draftAssets[idx - 1]];
      renderAssetsEditor();
    });

    const downBtn = document.createElement("button");
    downBtn.type = "button";
    downBtn.className = "theme-btn";
    downBtn.textContent = "↓";
    downBtn.disabled = idx === draftAssets.length - 1;
    downBtn.addEventListener("click", () => {
      [draftAssets[idx + 1], draftAssets[idx]] = [draftAssets[idx], draftAssets[idx + 1]];
      renderAssetsEditor();
    });

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "theme-btn";
    delBtn.textContent = "Verwijder";
    delBtn.addEventListener("click", () => {
      draftAssets.splice(idx, 1);
      renderAssetsEditor();
    });

    el.append(idInput, labelInput, dataInput, upBtn, downBtn, delBtn);
    assetsEditorList.appendChild(el);
  });
}

function renderUsersList() {
  usersListEl.innerHTML = "";
  if (!users.length) {
    const empty = document.createElement("div");
    empty.className = "status";
    empty.textContent = "Geen gebruikers.";
    usersListEl.appendChild(empty);
    return;
  }

  users.forEach((user, idx) => {
    const row = document.createElement("div");
    row.className = "user-row";

    const nameEl = document.createElement("span");
    const eur = getHolding(user, "EUR");
    nameEl.innerHTML = `${escapeHtml(user.username)}${user.active ? "" : " (inactief)"} <span class="muted">· EUR ${formatNumber(eur)}</span>`;

    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "theme-btn";
    toggleBtn.textContent = user.active ? "Deactiveer" : "Activeer";
    toggleBtn.addEventListener("click", () => {
      users[idx].active = !users[idx].active;
      renderUsersList();
      populateTradeSelects();
    });

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "theme-btn";
    delBtn.textContent = "Verwijder";
    delBtn.addEventListener("click", () => {
      users.splice(idx, 1);
      renderUsersList();
      populateTradeSelects();
    });

    row.append(nameEl, toggleBtn, delBtn);
    usersListEl.appendChild(row);
  });
}

function populateTradeSelects() {
  if (!tradeUserSelect || !tradeAssetSelect) return;

  const prevUser = tradeUserSelect.value;
  const prevAsset = tradeAssetSelect.value;

  tradeUserSelect.innerHTML = "";
  users
    .filter((u) => u.active)
    .forEach((u) => {
      const opt = document.createElement("option");
      opt.value = u.username;
      opt.textContent = u.username;
      tradeUserSelect.appendChild(opt);
    });
  if (prevUser && [...tradeUserSelect.options].some((o) => o.value === prevUser)) {
    tradeUserSelect.value = prevUser;
  }

  tradeAssetSelect.innerHTML = "";
  assets.forEach((a) => {
    const opt = document.createElement("option");
    opt.value = a.id;
    opt.textContent = a.label;
    tradeAssetSelect.appendChild(opt);
  });
  if (prevAsset && [...tradeAssetSelect.options].some((o) => o.value === prevAsset)) {
    tradeAssetSelect.value = prevAsset;
  }

  renderTradeUserOverview();
}

function renderTradeUserOverview() {
  if (!tradeUserOverview) return;
  const username = tradeUserSelect?.value;
  if (!username) {
    tradeUserOverview.textContent = "Selecteer een gebruiker om het saldo te zien.";
    return;
  }
  const user = users.find((u) => u.username === username);
  if (!user) {
    tradeUserOverview.textContent = "Gebruiker niet gevonden.";
    return;
  }

  const eur = getHolding(user, "EUR");
  const { holdingsValue, total } = calcPortfolioValue(user);

  let lines = `<div class="tuo-head"><strong>${escapeHtml(user.username)}</strong> · EUR ${formatNumber(eur)} · Belegd ${formatNumber(holdingsValue)} · Totaal ${formatNumber(total)}</div>`;
  lines += `<div class="tuo-holdings">`;

  let any = false;
  for (const asset of assets) {
    const qty = getHolding(user, asset.id);
    if (qty === 0) continue;
    any = true;
    const price = getLastPrice(asset);
    const value = price != null ? qty * price : null;
    lines += `<span class="tuo-item">${escapeHtml(asset.label)}: <strong>${qty}</strong> @ ${price != null ? formatNumber(price) : "—"} = ${value != null ? formatNumber(value) : "—"} EUR</span>`;
  }
  if (!any) {
    lines += `<span class="tuo-item muted">Geen asset-posities</span>`;
  }
  lines += `</div>`;
  tradeUserOverview.innerHTML = lines;
}

function isCashSide(side) {
  return side === "deposit" || side === "withdraw";
}

function updateTradeFormVisibility() {
  const side = tradeSideSelect?.value || "buy";
  const cash = isCashSide(side);
  if (tradeAssetField) tradeAssetField.hidden = cash;
  if (tradeQtyLabel) {
    tradeQtyLabel.textContent = cash ? "Bedrag (EUR)" : "Aantal (geheel)";
  }
}

function updateTradePreview() {
  if (!tradePreview) return;
  const username = tradeUserSelect?.value;
  const side = tradeSideSelect?.value || "buy";
  const qty = Math.round(Number(tradeQtyInput?.value) || 0);

  updateTradeFormVisibility();
  renderTradeUserOverview();

  if (!username) {
    tradePreview.textContent = "Kies eerst een gebruiker.";
    return;
  }

  if (qty <= 0) {
    tradePreview.textContent = "Vul een positief geheel getal in.";
    return;
  }

  const user = users.find((u) => u.username === username);
  if (!user) {
    tradePreview.textContent = "Gebruiker niet gevonden.";
    return;
  }

  const eur = getHolding(user, "EUR");

  if (side === "deposit") {
    tradePreview.innerHTML = `
      Storten <strong>${formatNumber(qty)}</strong> EUR.
      Cash: ${formatNumber(eur)} → ${formatNumber(eur + qty)}.
    `;
    return;
  }

  if (side === "withdraw") {
    const ok = eur >= qty;
    tradePreview.innerHTML = `
      Opnemen <strong>${formatNumber(qty)}</strong> EUR.
      Cash: ${formatNumber(eur)} → ${formatNumber(eur - qty)}.
      ${ok ? "" : '<span class="error-inline"> Onvoldoende EUR.</span>'}
    `;
    return;
  }

  const assetId = tradeAssetSelect?.value;
  const asset = assets.find((a) => a.id === assetId);
  if (!asset) {
    tradePreview.textContent = "Kies een asset.";
    return;
  }

  const price = getLastPrice(asset);
  if (price == null) {
    tradePreview.textContent = "Dit asset heeft nog geen prijsdata.";
    return;
  }

  const cost = qty * price;
  const held = getHolding(user, assetId);

  if (side === "buy") {
    const ok = eur >= cost;
    tradePreview.innerHTML = `
      Koop <strong>${qty}</strong> × ${escapeHtml(asset.label)} @ ${formatNumber(price)} EUR
      = <strong>${formatNumber(cost)}</strong> EUR.
      Cash: ${formatNumber(eur)} → ${formatNumber(eur - cost)}.
      ${ok ? "" : '<span class="error-inline"> Onvoldoende EUR.</span>'}
    `;
  } else {
    const ok = held >= qty;
    tradePreview.innerHTML = `
      Verkoop <strong>${qty}</strong> × ${escapeHtml(asset.label)} @ ${formatNumber(price)} EUR
      = <strong>${formatNumber(cost)}</strong> EUR.
      Bezit: ${held} → ${held - qty}.
      ${ok ? "" : '<span class="error-inline"> Onvoldoende bezit.</span>'}
    `;
  }
}

async function loadAllData(forceRefresh = false) {
  statusEl.textContent = "Ophalen...";
  try {
    const [assetsRes, usersRes] = await Promise.all([
      fetchBin(ASSETS_BIN_ID, ASSETS_CACHE_KEY, forceRefresh),
      fetchBin(USERS_BIN_ID, USERS_CACHE_KEY, forceRefresh)
    ]);

    const raw = extractArray(assetsRes.payload);
    assets = raw.map((item, i) => normalizeAsset(item, i));
    draftAssets = assets.map((a) => ({
      id: a.id,
      label: a.label,
      dataText: dataToText(a.data)
    }));
    users = extractUsers(usersRes.payload);

    if (!isAdminView(activeIndex) && activeIndex !== VIEW_PORTFOLIO) {
      activeIndex = assets.length ? 0 : (currentSession?.role === "admin" ? VIEW_ADMIN_ASSETS : VIEW_PORTFOLIO);
    }
    if (isAdminView(activeIndex) && currentSession?.role !== "admin") {
      activeIndex = VIEW_PORTFOLIO;
    }
    if (activeIndex === VIEW_PORTFOLIO && currentSession?.role === "admin") {
      activeIndex = assets.length ? 0 : VIEW_ADMIN_ASSETS;
    }

    renderTabs();
    renderPanel();
    updatePortfolioSummary();

    statusEl.textContent = assetsRes.fromCache
      ? "Uit cache (5 min)"
      : `Bijgewerkt: ${new Date().toLocaleTimeString("nl-NL")}`;
  } catch (err) {
    const cachedRaw = sessionStorage.getItem(ASSETS_CACHE_KEY);
    if (cachedRaw) {
      try {
        const cached = JSON.parse(cachedRaw);
        assets = extractArray(cached.payload).map((item, i) => normalizeAsset(item, i));
        draftAssets = assets.map((a) => ({
          id: a.id,
          label: a.label,
          dataText: dataToText(a.data)
        }));
        renderTabs();
        showError(`Kon niet verversen (${err.message}). Laatst bekende data wordt getoond.`);
      } catch (_) {
        assets = [];
        renderTabs();
        showError(`Laden mislukt (${err.message}). Controleer config.js en public-status.`);
      }
    } else {
      assets = [];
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
    if (isAdminView(activeIndex)) activeIndex = VIEW_PORTFOLIO;
  } else {
    if (activeIndex === VIEW_PORTFOLIO) activeIndex = VIEW_ADMIN_ASSETS;
  }
  syncKeyStatus();
  applySeasonalTheme();

  loadAllData(false);
}

// ── Event listeners ──────────────────────────────────────────────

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
  assetsAdminStatus.textContent = "Write-key uit geheugen verwijderd.";
});

addAssetBtn.addEventListener("click", () => {
  draftAssets.push({ id: "", label: "", dataText: "" });
  renderAssetsEditor();
});

saveAssetsBtn.addEventListener("click", async () => {
  const cleaned = draftAssets
    .map((row) => {
      const label = String(row.label || "").trim();
      let id = String(row.id || "").trim();
      if (!id && label) id = slugify(label);
      return {
        id,
        label,
        data: parseDataText(row.dataText)
      };
    })
    .filter((row) => row.id && row.label);

  const seen = new Set();
  for (const row of cleaned) {
    if (seen.has(row.id)) {
      assetsAdminStatus.textContent = `Dubbele id: "${row.id}". Elke asset heeft een unieke id nodig.`;
      return;
    }
    seen.add(row.id);
  }

  if (!cleaned.length) {
    assetsAdminStatus.textContent = "Minimaal 1 asset met id en label is vereist.";
    return;
  }

  saveAssetsBtn.disabled = true;
  assetsAdminStatus.textContent = "Assets opslaan...";
  try {
    const payload = await putBin(ASSETS_BIN_ID, ASSETS_CACHE_KEY, cleaned);
    const raw = extractArray(payload);
    assets = raw.map((item, i) => normalizeAsset(item, i));
    draftAssets = assets.map((a) => ({
      id: a.id,
      label: a.label,
      dataText: dataToText(a.data)
    }));
    if (typeof activeIndex === "number") {
      activeIndex = assets.length ? Math.min(activeIndex, assets.length - 1) : VIEW_ADMIN_ASSETS;
    }
    renderTabs();
    renderPanel();
    renderAssetsEditor();
    populateTradeSelects();
    assetsAdminStatus.textContent = "Assets opgeslagen.";
  } catch (err) {
    assetsAdminStatus.textContent = `Opslaan mislukt (${err.message}).`;
  } finally {
    saveAssetsBtn.disabled = false;
  }
});

repriceAllBtn.addEventListener("click", async () => {
  if (!assets.length) {
    assetsAdminStatus.textContent = "Geen assets om te herprijzen.";
    return;
  }

  repriceAllBtn.disabled = true;
  assetsAdminStatus.textContent = "Herprijzen...";

  try {
    const updated = assets.map((a) => {
      const next = computeNextPrice(a.data || []);
      return {
        id: a.id,
        label: a.label,
        data: [...(a.data || []), next]
      };
    });

    const payload = await putBin(ASSETS_BIN_ID, ASSETS_CACHE_KEY, updated);
    const raw = extractArray(payload);
    assets = raw.map((item, i) => normalizeAsset(item, i));
    draftAssets = assets.map((a) => ({
      id: a.id,
      label: a.label,
      dataText: dataToText(a.data)
    }));

    renderTabs();
    renderPanel();
    renderAssetsEditor();
    populateTradeSelects();
    updateTradePreview();
    assetsAdminStatus.textContent = "Alle assets herprijsd en opgeslagen.";
  } catch (err) {
    assetsAdminStatus.textContent = `Herprijzen mislukt (${err.message}).`;
  } finally {
    repriceAllBtn.disabled = false;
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

  users.push({
    username: name,
    active: true,
    balances: { EUR: 0 }
  });
  newUsernameInput.value = "";
  renderUsersList();
  populateTradeSelects();
  usersAdminStatus.textContent = "Toegevoegd aan concept — klik op 'Gebruikers opslaan'.";
});

saveUsersBtn.addEventListener("click", async () => {
  saveUsersBtn.disabled = true;
  usersAdminStatus.textContent = "Gebruikers opslaan...";
  try {
    const body = {
      users: users.map((u) => ({
        username: u.username,
        active: u.active,
        balances: u.balances || { EUR: 0 }
      }))
    };
    const payload = await putBin(USERS_BIN_ID, USERS_CACHE_KEY, body);
    users = extractUsers(payload);
    renderUsersList();
    populateTradeSelects();
    updatePortfolioSummary();
    usersAdminStatus.textContent = "Gebruikers opgeslagen.";
  } catch (err) {
    usersAdminStatus.textContent = `Opslaan mislukt (${err.message}).`;
  } finally {
    saveUsersBtn.disabled = false;
  }
});

function onTradeInputChange() {
  updateTradePreview();
}
tradeUserSelect?.addEventListener("change", onTradeInputChange);
tradeAssetSelect?.addEventListener("change", onTradeInputChange);
tradeSideSelect?.addEventListener("change", onTradeInputChange);
tradeQtyInput?.addEventListener("input", onTradeInputChange);

executeTradeBtn?.addEventListener("click", async () => {
  const username = tradeUserSelect?.value;
  const side = tradeSideSelect?.value || "buy";
  const qty = Math.round(Number(tradeQtyInput?.value) || 0);

  if (!username || qty <= 0) {
    tradeAdminStatus.textContent = "Vul alle velden correct in (getal > 0).";
    return;
  }

  const userIdx = users.findIndex((u) => u.username === username);
  if (userIdx < 0) {
    tradeAdminStatus.textContent = "Gebruiker niet gevonden.";
    return;
  }

  const user = users[userIdx];
  const eur = getHolding(user, "EUR");

  if (side === "deposit") {
    user.balances.EUR = eur + qty;
  } else if (side === "withdraw") {
    if (eur < qty) {
      tradeAdminStatus.textContent = `Onvoldoende EUR (nodig: ${formatNumber(qty)}, beschikbaar: ${formatNumber(eur)}).`;
      return;
    }
    user.balances.EUR = eur - qty;
  } else {
    const assetId = tradeAssetSelect?.value;
    const asset = assets.find((a) => a.id === assetId);
    if (!asset) {
      tradeAdminStatus.textContent = "Asset niet gevonden.";
      return;
    }
    const price = getLastPrice(asset);
    if (price == null) {
      tradeAdminStatus.textContent = "Asset heeft geen prijs.";
      return;
    }
    const cost = qty * price;
    const held = getHolding(user, assetId);

    if (side === "buy") {
      if (eur < cost) {
        tradeAdminStatus.textContent = `Onvoldoende EUR (nodig: ${formatNumber(cost)}, beschikbaar: ${formatNumber(eur)}).`;
        return;
      }
      user.balances.EUR = eur - cost;
      user.balances[assetId] = held + qty;
    } else {
      if (held < qty) {
        tradeAdminStatus.textContent = `Onvoldoende bezit (nodig: ${qty}, beschikbaar: ${held}).`;
        return;
      }
      user.balances[assetId] = held - qty;
      user.balances.EUR = eur + cost;
    }
  }

  executeTradeBtn.disabled = true;
  tradeAdminStatus.textContent = "Transactie opslaan...";
  try {
    const body = {
      users: users.map((u) => ({
        username: u.username,
        active: u.active,
        balances: u.balances || { EUR: 0 }
      }))
    };
    const payload = await putBin(USERS_BIN_ID, USERS_CACHE_KEY, body);
    users = extractUsers(payload);

    // Clear quantity first so the preview does not immediately show
    // "onvoldoende" against the already-updated balances.
    if (tradeQtyInput) tradeQtyInput.value = "";

    renderUsersList();
    populateTradeSelects();
    updatePortfolioSummary();
    updateTradePreview();
    if (!isAdminView(activeIndex)) renderPanel();

    const messages = {
      buy: "Koop uitgevoerd.",
      sell: "Verkoop uitgevoerd.",
      deposit: `Storting van ${formatNumber(qty)} EUR uitgevoerd.`,
      withdraw: `Opname van ${formatNumber(qty)} EUR uitgevoerd.`
    };
    tradeAdminStatus.textContent = messages[side] || "Transactie uitgevoerd.";
  } catch (err) {
    tradeAdminStatus.textContent = `Opslaan mislukt (${err.message}).`;
  } finally {
    executeTradeBtn.disabled = false;
  }
});

themeBtn.addEventListener("click", toggleTheme);
loginThemeBtn.addEventListener("click", toggleTheme);
refreshBtn.addEventListener("click", () => loadAllData(true));

// ── Boot ─────────────────────────────────────────────────────────

applySeasonalTheme();
syncThemeButtons();
syncPasscodeField();

const existingSession = getSession();
if (existingSession) {
  showDashboard(existingSession);
} else {
  showLogin();
}
