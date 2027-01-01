/**
 * @typedef {Object} LanguageBrief
 * @property {string} headline
 * @property {string[]} bullets
 */

/**
 * @typedef {Object} AiBrief
 * @property {string} [category]
 * @property {LanguageBrief} [en]
 * @property {LanguageBrief} [sw]
 * @property {LanguageBrief} [sheng]
 */

/**
 * @typedef {Object} NewsArticle
 * @property {string} id
 * @property {string} source
 * @property {string} title
 * @property {string} snippet
 * @property {string} link
 * @property {number} publishedAtMs
 * @property {string} image
 * @property {string} [clusterId]
 * @property {AiBrief} [briefs]
 */

// 1. Paste your Firebase Web Config here (Safe to be public when Firestore rules lock writes)
const FIREBASE_CONFIG = {
  apiKey: "AIzaSyDKbOJbG2GQFyxOKXVzKbd-21ajkY7qut4",
  authDomain: "habarihub-46ca9.firebaseapp.com",
  databaseURL: "https://habarihub-46ca9-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "habarihub-46ca9",
  storageBucket: "habarihub-46ca9.firebasestorage.app",
  messagingSenderId: "1048005304347",
  appId: "1:1048005304347:web:71f39f5a1499b44f9998be",
  measurementId: "G-V2HD2YZN90"
};

firebase.initializeApp(FIREBASE_CONFIG);
const db = firebase.firestore();

const CACHE_KEY = "habarihub_cache_v2";
const SAVED_KEY = "habarihub_saved_v2";
const THEME_KEY = "habarihub_theme_v1";
const BACKGROUND_REFRESH_MS = 15 * 60 * 1000;

/** @type {NewsArticle[]} */
let allArticles = [];
/** @type {NewsArticle[]} */
let savedArticles = JSON.parse(localStorage.getItem(SAVED_KEY) || "[]");
let activeFilter = "all";
let searchQuery = "";
/** @type {NewsArticle | null} */
let activeModalArticle = null;
/** @type {"en" | "sw" | "sheng"} */
let activeLang = "en";

// DOM
const feedEl = /** @type {HTMLElement} */ (document.getElementById("news-feed"));
const metaEl = /** @type {HTMLElement} */ (document.getElementById("feed-meta"));
const dateDisplayEl = /** @type {HTMLElement} */ (document.getElementById("date-display"));
const statusBadge = /** @type {HTMLElement} */ (document.getElementById("status-badge"));
const searchInput = /** @type {HTMLInputElement} */ (document.getElementById("search-input"));
const refreshBtn = /** @type {HTMLButtonElement} */ (document.getElementById("refresh-btn"));
const themeToggle = /** @type {HTMLInputElement} */ (document.getElementById("theme-toggle"));
const filterButtons = document.querySelectorAll(".pill");

const aiModal = /** @type {HTMLElement} */ (document.getElementById("ai-modal"));
const modalSource = /** @type {HTMLElement} */ (document.getElementById("modal-source"));
const modalTitle = /** @type {HTMLElement} */ (document.getElementById("modal-title"));
const modalBody = /** @type {HTMLElement} */ (document.getElementById("modal-body"));
const modalCompare = /** @type {HTMLElement} */ (document.getElementById("modal-compare"));
const modalClose = /** @type {HTMLButtonElement} */ (document.getElementById("modal-close"));
const modalListenBtn = /** @type {HTMLButtonElement} */ (document.getElementById("modal-listen-btn"));
const modalOrigLink = /** @type {HTMLAnchorElement} */ (document.getElementById("modal-orig-link"));

function initTheme() {
  const savedTheme = localStorage.getItem(THEME_KEY) || "light";
  document.documentElement.setAttribute("data-theme", savedTheme);
  themeToggle.checked = savedTheme === "dark";
}

themeToggle.addEventListener("change", () => {
  const next = themeToggle.checked ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", next);
  localStorage.setItem(THEME_KEY, next);
});

function setTodayDate() {
  dateDisplayEl.textContent = new Date().toLocaleDateString("en-KE", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  });
}

/** @param {number} ms */
function formatTimeAgo(ms) {
  const mins = Math.floor((Date.now() - (ms || 0)) / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return new Date(ms).toLocaleDateString("en-KE", { day: "numeric", month: "short" });
}

function updateOnlineStatus() {
  const online = navigator.onLine;
  statusBadge.textContent = online ? "Live" : "Offline";
  statusBadge.className = `status-badge ${online ? "online" : "offline"}`;
}

/** @param {string} [html=""] */
function escapeHtml(html = "") {
  const div = document.createElement("div");
  div.textContent = html;
  return div.innerHTML;
}

/** @param {boolean} [silent=false] */
async function loadArticles(silent = false) {
  updateOnlineStatus();
  if (!silent) metaEl.textContent = "Loading latest stories...";

  try {
    const snap = await db
      .collection("articles")
      .orderBy("publishedAtMs", "desc")
      .limit(50)
      .get();

    /** @type {NewsArticle[]} */
    const incoming = snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
    if (incoming.length === 0) {
      if (!silent) metaEl.textContent = "No stories yet. Run the GitHub Action once.";
      return;
    }
    
    function syncAdSlotVisibility() {
  const adSlot = document.getElementById("ad-banner-slot");
  if (!adSlot) return;
  const shouldShow = navigator.onLine;
  adSlot.style.display = shouldShow ? "flex" : "none";
  document.body.style.paddingBottom = shouldShow ? "84px" : "0px";
}

window.addEventListener("online", syncAdSlotVisibility);
window.addEventListener("offline", syncAdSlotVisibility);
syncAdSlotVisibility();

    const prevTopId = allArticles[0]?.id;
    allArticles = incoming;
    localStorage.setItem(CACHE_KEY, JSON.stringify(allArticles));

    if (!silent) {
      metaEl.textContent = `Showing ${allArticles.length} stories · Synced`;
      renderFeed();
    } else if (incoming[0]?.id !== prevTopId) {
      renderFeed();
    }
  } catch (err) {
    console.warn("Firestore read failed, using cache:", err);
    if (!silent) loadFromCache();
  }
}

function loadFromCache() {
  /** @type {NewsArticle[]} */
  const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || "[]");
  if (cached.length > 0) {
    allArticles = cached.sort((a, b) => (b.publishedAtMs || 0) - (a.publishedAtMs || 0));
    metaEl.textContent = `Cached Edition · ${allArticles.length} stories`;
  } else {
    metaEl.textContent = "Offline and no cached stories yet.";
  }
}

/** @param {string} articleId */
function toggleSave(articleId) {
  if (savedArticles.some((a) => a.id === articleId)) {
    savedArticles = savedArticles.filter((a) => a.id !== articleId);
  } else {
    const target = allArticles.find((a) => a.id === articleId);
    if (target) savedArticles.unshift(target);
  }
  savedArticles.sort((a, b) => (b.publishedAtMs || 0) - (a.publishedAtMs || 0));
  localStorage.setItem(SAVED_KEY, JSON.stringify(savedArticles));
  renderFeed();
}

function renderFeed() {
  let list = [...(activeFilter === "saved" ? savedArticles : allArticles)].sort(
    (a, b) => (b.publishedAtMs || 0) - (a.publishedAtMs || 0)
  );

  if (activeFilter !== "all" && activeFilter !== "saved") {
    list = list.filter((a) => a.source === activeFilter);
  }
  if (searchQuery.trim()) {
    const q = searchQuery.toLowerCase();
    list = list.filter(
      (a) =>
        (a.title || "").toLowerCase().includes(q) ||
        (a.snippet || "").toLowerCase().includes(q) ||
        (a.source || "").toLowerCase().includes(q)
    );
  }

  if (list.length === 0) {
    feedEl.innerHTML = `<div class="empty-state"><p>No stories match this view.</p></div>`;
    return;
  }

  feedEl.innerHTML = list
    .map((article) => {
      const isSaved = savedArticles.some((a) => a.id === article.id);
      const safeImg = article.image
        ? `<img src="${escapeHtml(article.image)}" class="card-img" alt="" loading="lazy" onerror="this.style.display='none'" />`
        : "";
      const relatedCount = article.clusterId
        ? allArticles.filter((x) => x.clusterId === article.clusterId && x.id !== article.id).length
        : 0;

      return `
        <article class="card">
          ${safeImg}
          <div class="card-body">
            <div class="card-top">
              <span class="source-tag">${escapeHtml(article.source)}</span>
              <span class="time-tag">${formatTimeAgo(article.publishedAtMs)}</span>
            </div>
            <h2 class="card-title">${escapeHtml(article.title)}</h2>
            <p class="card-snippet">${escapeHtml(article.snippet)}</p>
            <div class="card-actions">
              <a href="${escapeHtml(article.link)}" target="_blank" rel="noopener noreferrer" class="read-btn">
                Read on ${escapeHtml(article.source)} →
              </a>
              <div class="action-group">
                <button class="ai-btn" data-id="${escapeHtml(article.id)}">
                  ✨ ChuPaS AI${relatedCount > 0 ? ` (+${relatedCount})` : ""}
                </button>
                <button class="save-btn ${isSaved ? "saved" : ""}" data-id="${escapeHtml(article.id)}">
                  ${isSaved ? "★ Saved" : "☆ Save"}
                </button>
              </div>
            </div>
          </div>
        </article>
      `;
    })
    .join("");

  document.querySelectorAll(".save-btn").forEach((btn) =>
    btn.addEventListener("click", () => toggleSave(/** @type {HTMLElement} */ (btn).dataset.id || ""))
  );
  document.querySelectorAll(".ai-btn").forEach((btn) =>
    btn.addEventListener("click", () => openAiModal(/** @type {HTMLElement} */ (btn).dataset.id || ""))
  );
}

// 5. Browser Text-to-Speech Reader
/** @param {string} text @param {"en" | "sw" | "sheng"} lang */
function speakText(text, lang) {
  if (!("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  if (modalListenBtn.dataset.speaking === "true") {
    modalListenBtn.dataset.speaking = "false";
    modalListenBtn.textContent = "🔊 Listen";
    return;
  }

  const utterance = new SpeechSynthesisUtterance(text);
  const voices = window.speechSynthesis.getVoices();
  const desired = lang === "sw" ? ["sw-KE", "sw-TZ", "sw"] : ["en-KE", "en-GB", "en-US", "en"];
  const match = voices.find((v) => desired.some((prefix) => v.lang.toLowerCase().startsWith(prefix.toLowerCase())));
  if (match) utterance.voice = match;
  utterance.lang = match?.lang || (lang === "sw" ? "sw-KE" : "en-KE");
  utterance.rate = 0.96;

  utterance.onend = utterance.onerror = () => {
    modalListenBtn.dataset.speaking = "false";
    modalListenBtn.textContent = "🔊 Listen";
  };

  modalListenBtn.dataset.speaking = "true";
  modalListenBtn.textContent = "⏹ Stop";
  window.speechSynthesis.speak(utterance);
}

function renderModalBrief() {
  if (!activeModalArticle) return;
  const pack = activeModalArticle.briefs?.[activeLang] || {
    headline: activeModalArticle.title,
    bullets: [activeModalArticle.snippet || "No summary available yet."]
  };
  modalBody.innerHTML = `
    <p class="modal-headline">${escapeHtml(pack.headline)}</p>
    <ul class="summary-list">${(pack.bullets || []).map((b) => `<li>${escapeHtml(b)}</li>`).join("")}</ul>
  `;

  const related = activeModalArticle.clusterId
    ? allArticles.filter((a) => a.clusterId === activeModalArticle.clusterId && a.id !== activeModalArticle.id)
    : [];

  if (related.length > 0) {
    modalCompare.hidden = false;
    modalCompare.innerHTML = `
      <div class="compare-title">Cross-Paper Coverage (${related.length + 1} Sources)</div>
      ${related
        .map(
          (r) => `
        <a class="compare-item" href="${escapeHtml(r.link)}" target="_blank" rel="noopener noreferrer">
          <strong>${escapeHtml(r.source)}:</strong> ${escapeHtml(r.title)}
        </a>`
        )
        .join("")}
    `;
  } else {
    modalCompare.hidden = true;
    modalCompare.innerHTML = "";
  }
}

/** @param {string} articleId */
function openAiModal(articleId) {
  const article = allArticles.find((a) => a.id === articleId) || savedArticles.find((a) => a.id === articleId);
  if (!article) return;

  activeModalArticle = article;
  activeLang = "en";
  document.querySelectorAll(".lang-btn").forEach((b) =>
    b.classList.toggle("active", /** @type {HTMLElement} */ (b).dataset.lang === "en")
  );
  modalSource.textContent = article.source;
  modalTitle.textContent = "ChuPaS AI Brief";
  modalOrigLink.href = article.link;
  renderModalBrief();
  aiModal.hidden = false;
}

// Listeners
filterButtons.forEach((btn) =>
  btn.addEventListener("click", () => {
    filterButtons.forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    activeFilter = /** @type {HTMLElement} */ (btn).dataset.source || "all";
    renderFeed();
  })
);
searchInput.addEventListener("input", (e) => {
  searchQuery = /** @type {HTMLInputElement} */ (e.target).value;
  renderFeed();
});
refreshBtn.addEventListener("click", () => loadArticles(false));
window.addEventListener("online", updateOnlineStatus);
window.addEventListener("offline", updateOnlineStatus);

modalClose.addEventListener("click", () => {
  window.speechSynthesis?.cancel();
  modalListenBtn.dataset.speaking = "false";
  modalListenBtn.textContent = "🔊 Listen";
  aiModal.hidden = true;
});

document.querySelectorAll(".lang-btn").forEach((btn) =>
  btn.addEventListener("click", () => {
    activeLang = /** @type {"en" | "sw" | "sheng"} */ (/** @type {HTMLElement} */ (btn).dataset.lang || "en");
    document.querySelectorAll(".lang-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    renderModalBrief();
  })
);

modalListenBtn.addEventListener("click", () => {
  if (!activeModalArticle) return;
  const pack = activeModalArticle.briefs?.[activeLang] || {
    headline: activeModalArticle.title,
    bullets: [activeModalArticle.snippet || ""]
  };
  speakText(`${pack.headline}. ${(pack.bullets || []).join(". ")}`, activeLang);
});

// Boot + Silent 15m Firestore refresh
initTheme();
setTodayDate();
loadFromCache();
renderFeed();
loadArticles(false);
setInterval(() => {
  if (navigator.onLine) loadArticles(true);
}, BACKGROUND_REFRESH_MS);