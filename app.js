/**
 * @typedef {Object} FeedSource
 * @property {string} name
 * @property {string} url
 */

/**
 * @typedef {Object} RssEnclosure
 * @property {string} [link]
 */

/**
 * @typedef {Object} RssItem
 * @property {string} [guid]
 * @property {string} [link]
 * @property {string} [title]
 * @property {string} [description]
 * @property {string} [content]
 * @property {string} [pubDate]
 * @property {string} [thumbnail]
 * @property {RssEnclosure} [enclosure]
 */

/**
 * @typedef {Object} Rss2JsonResponse
 * @property {string} status
 * @property {RssItem[]} [items]
 */

/**
 * @typedef {Object} NewsArticle
 * @property {string} id
 * @property {string} source
 * @property {string} title
 * @property {string} snippet
 * @property {string} link
 * @property {string} pubDate
 * @property {string} image
 */

// 1. Configure Kenyan RSS feeds
/** @type {FeedSource[]} */
const FEEDS = [
  { name: "Nation", url: "https://nation.africa/kenya/rss.xml" },
  { name: "Standard", url: "https://www.standardmedia.co.ke/rss/headlines.php" },
  { name: "Citizen", url: "https://www.citizen.digital/rss" },
  { name: "Tuko", url: "https://www.tuko.co.ke/rss/all.rss" },
  { name: "The Star", url: "https://www.the-star.co.ke/rss" }
];

const RSS_BRIDGE = "https://api.rss2json.com/v1/api.json?rss_url=";
const CACHE_KEY = "habarihub_cache_v1";
const SAVED_KEY = "habarihub_saved_v1";
const THEME_KEY = "habarihub_theme_v1";

/** @type {NewsArticle[]} */
let allArticles = [];
/** @type {NewsArticle[]} */
let savedArticles = JSON.parse(localStorage.getItem(SAVED_KEY) || "[]");
let activeFilter = "all";
let searchQuery = "";

// DOM Elements
const feedEl = /** @type {HTMLElement} */ (document.getElementById("news-feed"));
const metaEl = /** @type {HTMLElement} */ (document.getElementById("feed-meta"));
const dateDisplayEl = /** @type {HTMLElement} */ (document.getElementById("date-display"));
const statusBadge = /** @type {HTMLElement} */ (document.getElementById("status-badge"));
const searchInput = /** @type {HTMLInputElement} */ (document.getElementById("search-input"));
const refreshBtn = /** @type {HTMLButtonElement} */ (document.getElementById("refresh-btn"));
const themeToggle = /** @type {HTMLInputElement} */ (document.getElementById("theme-toggle"));
const filterButtons = document.querySelectorAll(".pill");

// Theme Setup (Bright Formal default, toggleable to Dark Cyan)
function initTheme() {
  const savedTheme = localStorage.getItem(THEME_KEY) || "light";
  document.documentElement.setAttribute("data-theme", savedTheme);
  themeToggle.checked = savedTheme === "dark";
}

themeToggle.addEventListener("change", () => {
  const nextTheme = themeToggle.checked ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", nextTheme);
  localStorage.setItem(THEME_KEY, nextTheme);
});

// Display today's formal date
function setTodayDate() {
  dateDisplayEl.textContent = new Date().toLocaleDateString("en-KE", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  });
}

// Helpers
/**
 * @param {string} [html=""]
 * @returns {string}
 */
function stripHtml(html = "") {
  const doc = new DOMParser().parseFromString(html, "text/html");
  return doc.body.textContent || "";
}

/**
 * @param {string} text
 * @param {number} [maxWords=35]
 * @returns {string}
 */
function truncateWords(text, maxWords = 35) {
  const clean = stripHtml(text).replace(/\s+/g, " ").trim();
  const words = clean.split(" ");
  if (words.length <= maxWords) return clean;
  return words.slice(0, maxWords).join(" ") + "...";
}

/**
 * @param {string} dateStr
 * @returns {string}
 */
function formatTimeAgo(dateStr) {
  const date = new Date(dateStr);
  if (isNaN(date.getTime())) return "Recently";
  const mins = Math.floor((Date.now() - date.getTime()) / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return date.toLocaleDateString("en-KE", { day: "numeric", month: "short" });
}

function updateOnlineStatus() {
  const online = navigator.onLine;
  statusBadge.textContent = online ? "Live" : "Offline";
  statusBadge.className = `status-badge ${online ? "online" : "offline"}`;
}

// Fetch all feeds in parallel
async function fetchAllFeeds() {
  updateOnlineStatus();
  metaEl.textContent = "Fetching latest stories from Kenyan newsrooms...";

  const requests = FEEDS.map(async (feed) => {
    try {
      const res = await fetch(RSS_BRIDGE + encodeURIComponent(feed.url));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      /** @type {Rss2JsonResponse} */
      const data = await res.json();
      if (data.status !== "ok" || !Array.isArray(data.items)) return [];

      /** @type {NewsArticle[]} */
      const items = data.items.slice(0, 10).map((item) => ({
        id: item.guid || item.link || "",
        source: feed.name,
        title: stripHtml(item.title || ""),
        snippet: truncateWords(item.description || item.content || "", 35),
        link: item.link || "",
        pubDate: item.pubDate || "",
        image: item.thumbnail || item.enclosure?.link || ""
      }));
      return items;
    } catch (err) {
      console.warn(`Failed to fetch ${feed.name}:`, err);
      return [];
    }
  });

  const results = await Promise.all(requests);
  const combined = results.flat().sort((a, b) => new Date(b.pubDate).getTime() - new Date(a.pubDate).getTime());

  if (combined.length > 0) {
    allArticles = combined.slice(0, 50);
    localStorage.setItem(CACHE_KEY, JSON.stringify(allArticles));
    metaEl.textContent = `Showing ${allArticles.length} stories · Updated just now`;
  } else {
    loadFromCache();
  }

  renderFeed();
}

function loadFromCache() {
  /** @type {NewsArticle[]} */
  const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || "[]");
  if (cached.length > 0) {
    allArticles = cached;
    metaEl.textContent = `Cached Edition · ${cached.length} saved stories`;
  } else {
    metaEl.textContent = "Could not load feeds. Check your connection or RSS URLs.";
  }
}

// Save / Unsave favorite articles offline
/**
 * @param {string} articleId
 */
function toggleSave(articleId) {
  const exists = savedArticles.some((a) => a.id === articleId);
  if (exists) {
    savedArticles = savedArticles.filter((a) => a.id !== articleId);
  } else {
    const target = allArticles.find((a) => a.id === articleId);
    if (target) savedArticles.unshift(target);
  }
  localStorage.setItem(SAVED_KEY, JSON.stringify(savedArticles));
  renderFeed();
}

// Render UI
function renderFeed() {
  let list = activeFilter === "saved" ? savedArticles : allArticles;

  if (activeFilter !== "all" && activeFilter !== "saved") {
    list = list.filter((a) => a.source === activeFilter);
  }

  if (searchQuery.trim() !== "") {
    const q = searchQuery.toLowerCase();
    list = list.filter(
      (a) =>
        a.title.toLowerCase().includes(q) ||
        a.snippet.toLowerCase().includes(q) ||
        a.source.toLowerCase().includes(q)
    );
  }

  if (list.length === 0) {
    feedEl.innerHTML = `
      <div class="empty-state">
        <p>${activeFilter === "saved" ? "No saved articles yet. Tap ☆ Save on any story to keep it offline." : "No stories match your current filter."}</p>
      </div>
    `;
    return;
  }

  feedEl.innerHTML = list
    .map((article) => {
      const isSaved = savedArticles.some((a) => a.id === article.id);
      const safeImg = article.image
        ? `<img src="${article.image}" class="card-img" alt="" loading="lazy" onerror="this.style.display='none'" />`
        : "";

      return `
        <article class="card">
          ${safeImg}
          <div class="card-body">
            <div class="card-top">
              <span class="source-tag">${article.source}</span>
              <span class="time-tag">${formatTimeAgo(article.pubDate)}</span>
            </div>
            <h2 class="card-title">${article.title}</h2>
            <p class="card-snippet">${article.snippet}</p>
            <div class="card-actions">
              <a href="${article.link}" target="_blank" rel="noopener noreferrer" class="read-btn">
                Read on ${article.source} →
              </a>
              <button class="save-btn ${isSaved ? "saved" : ""}" data-id="${encodeURIComponent(article.id)}">
                ${isSaved ? "★ Saved" : "☆ Save"}
              </button>
            </div>
          </div>
        </article>
      `;
    })
    .join("");

  document.querySelectorAll(".save-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const el = /** @type {HTMLElement} */ (btn);
      toggleSave(decodeURIComponent(el.dataset.id || ""));
    });
  });
}

// Event Listeners
filterButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    filterButtons.forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    const el = /** @type {HTMLElement} */ (btn);
    activeFilter = el.dataset.source || "all";
    renderFeed();
  });
});

searchInput.addEventListener("input", (e) => {
  const target = /** @type {HTMLInputElement} */ (e.target);
  searchQuery = target.value;
  renderFeed();
});

refreshBtn.addEventListener("click", fetchAllFeeds);
window.addEventListener("online", updateOnlineStatus);
window.addEventListener("offline", updateOnlineStatus);

// Boot App
initTheme();
setTodayDate();
loadFromCache();
renderFeed();
fetchAllFeeds();