import crypto from "crypto";
import { initializeApp, cert } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import Parser from "rss-parser";

const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || "{}");
initializeApp({ credential: cert(serviceAccount) });
const db = getFirestore();

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = "gemini-3.5-flash-lite";
const parser = new Parser({ timeout: 15000 });

const FEEDS = [
  { name: "Nation", url: "https://nation.africa/kenya/rss.xml" },
  { name: "Standard", url: "https://www.standardmedia.co.ke/rss/headlines.php" },
  { name: "Citizen", url: "https://www.citizen.digital/rss" },
  { name: "Tuko", url: "https://www.tuko.co.ke/rss/all.rss" },
  { name: "The Star", url: "https://www.the-star.co.ke/rss" }
];

const makeId = (str) => crypto.createHash("sha256").update(str).digest("hex").slice(0, 24);

function extractImage(item) {
  if (item.enclosure?.url) return item.enclosure.url;
  const html = item["content:encoded"] || item.content || "";
  const match = html.match(/<img[^>]+src="([^">]+)"/i);
  return match ? match[1] : "";
}

async function callChuPaSAI(article) {
  const prompt = `
You are ChuPaS AI, a Kenyan news editor for HabariHub.
Source: ${article.source}
Title: ${article.title}
Snippet: ${article.snippet}

Return ONLY valid JSON with this exact structure:
{
  "category": "Politics|Business|Sports|County|Tech|General",
  "topicKey": "short-lowercase-hyphenated-event-slug-max-5-words",
  "en": { "headline": "Clear English headline", "bullets": ["bullet 1", "bullet 2", "bullet 3"] },
  "sw": { "headline": "Kichwa cha habari kwa Kiswahili sanifu", "bullets": ["hoja 1", "hoja 2", "hoja 3"] },
  "sheng": { "headline": "Casual Kenyan Sheng headline", "bullets": ["point 1", "point 2", "point 3"] }
}
`;

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json" }
      })
    }
  );

  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}: ${await res.text()}`);
  const data = await res.json();
  return JSON.parse(data?.candidates?.[0]?.content?.parts?.[0]?.text || "{}");
}

async function run() {
  const rawItems = [];

  for (const feed of FEEDS) {
    try {
      const parsed = await parser.parseURL(feed.url);
      for (const item of (parsed.items || []).slice(0, 8)) {
        const link = item.link || item.guid;
        if (!link || !item.title) continue;
        rawItems.push({
          id: makeId(link),
          source: feed.name,
          title: item.title.trim(),
          snippet: (item.contentSnippet || "").replace(/\s+/g, " ").trim().slice(0, 280),
          link,
          publishedAtMs: item.pubDate ? new Date(item.pubDate).getTime() || Date.now() : Date.now(),
          image: extractImage(item)
        });
      }
    } catch (err) {
      console.warn(`RSS failed for ${feed.name}:`, err.message);
    }
  }

  // Write newest first; skip already-stored articles to stay inside free quotas
  rawItems.sort((a, b) => b.publishedAtMs - a.publishedAtMs);
  let created = 0;

  for (const article of rawItems) {
    const docRef = db.collection("articles").doc(article.id);
    const snap = await docRef.get();
    if (snap.exists) continue;

    try {
      const briefs = await callChuPaSAI(article);
      await docRef.set({
        ...article,
        category: briefs.category || "General",
        clusterId: briefs.topicKey || article.id,
        briefs,
        createdAtMs: Date.now()
      });
      created++;
    } catch (err) {
      console.warn(`ChuPaS AI failed for "${article.title}":`, err.message);
    }
  }

  console.log(`Done. Checked ${rawItems.length} items, added ${created} new stories.`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});