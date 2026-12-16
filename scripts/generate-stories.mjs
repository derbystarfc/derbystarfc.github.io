import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const SITE = "https://derbystarfc.github.io";
const SUPABASE_URL = (process.env.SUPABASE_URL || "https://naeobofkxydobzdzhsiq.supabase.co").replace(/\/$/, "");
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || "sb_publishable_5tTsV1siTHRheib-qVcIdA__MuP49w6";
const ROOT = process.cwd();

const TABLES = [
  {
    type: "club_news",
    label: "Club News",
    select: "id,title,body,image_url,published_at,created_at",
    back: "/news.html"
  },
  {
    type: "club_updates",
    label: "Club Update",
    select: "id,title,body,image_url,published_at,created_at",
    back: "/updates.html"
  },
  {
    type: "match_reports",
    label: "Match Report",
    select: "id,title,opponent,match_date,scoreline,venue,body,image_url,published_at,created_at",
    back: "/news.html"
  },
  {
    type: "upcoming_fixtures",
    label: "Upcoming Fixture",
    select: "id,opponent,match_date,kick_off,venue,description,image_url,published_at,created_at",
    back: "/fixtures.html"
  }
];

const ALLOWED = new Set([
  "p", "br", "strong", "b", "em", "i", "u", "ul", "ol", "li",
  "h2", "h3", "h4", "blockquote", "a", "span", "font", "div"
]);

function esc(value = "") {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

function stripHTML(value = "") {
  return String(value ?? "")
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, " ")
    .trim();
}

function safeStyle(value = "") {
  const keep = [];

  for (const rule of String(value).split(";")) {
    const match = rule.match(/^\s*(color|text-align|font-size|font-family)\s*:\s*([^;]+)\s*$/i);
    if (!match) continue;

    const prop = match[1].toLowerCase();
    const v = match[2].trim();

    const ok =
      (prop === "color" && /^(#[0-9a-f]{3,8}|[a-z]{3,20}|rgb\([0-9%,. ]+\))$/i.test(v)) ||
      (prop === "text-align" && /^(left|right|center|justify)$/i.test(v)) ||
      (prop === "font-size" && /^\d{1,2}(px|pt|em|rem|%)$/i.test(v)) ||
      (prop === "font-family" && /^(Arial|Georgia|Verdana|Tahoma|Trebuchet MS|Courier New)(,\s*(sans-serif|serif|monospace))?$/i.test(v));

    if (ok) keep.push(`${prop}:${v}`);
  }

  return keep.join(";");
}

function sanitizeHTML(raw = "") {
  let html = String(raw ?? "");

  html = html
    .replace(/<(script|style|iframe|object|embed|form)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<(script|style|iframe|object|embed|form)\b[^>]*\/?>/gi, "");

  return html.replace(/<\/?([a-z0-9]+)\b([^>]*)>/gi, (whole, tag, attrs) => {
    tag = tag.toLowerCase();
    if (!ALLOWED.has(tag)) return "";
    if (whole.startsWith("</")) return `</${tag}>`;

    let out = "";

    if (tag === "a") {
      const href = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
      const value = href?.[1] ?? href?.[2] ?? href?.[3] ?? "";

      if (/^(https?:|mailto:)/i.test(value)) {
        out += ` href="${esc(value)}" target="_blank" rel="noopener noreferrer"`;
      }
    }

    const style = attrs.match(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const clean = safeStyle(style?.[1] ?? style?.[2] ?? "");
    if (clean) out += ` style="${esc(clean)}"`;

    return `<${tag}${out}>`;
  });
}

function dateText(value) {
  if (!value) return "";

  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? String(value)
    : new Intl.DateTimeFormat("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "UTC"
      }).format(d);
}

function bodyHTML(value) {
  const raw = String(value ?? "");

  if (!raw.trim()) {
    return "<p>Further details have not been added yet.</p>";
  }

  if (/<\/?(p|br|strong|b|em|i|u|ul|ol|li|h[2-4]|blockquote|a|span|font|div)\b/i.test(raw)) {
    return sanitizeHTML(raw);
  }

  return raw
    .split(/\n\s*\n/)
    .map(part => `<p>${esc(part).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

function storyTitle(type, item) {
  return type === "upcoming_fixtures"
    ? `Derby Star FC vs ${item.opponent || "Opponent"}`
    : type === "match_reports"
      ? (item.title || `${item.opponent || "Opponent"} match report`)
      : (item.title || (type === "club_news" ? "Club News" : "Club Update"));
}

function storyDescription(type, item) {
  const text = stripHTML(type === "upcoming_fixtures" ? item.description : item.body);

  const extras = type === "match_reports"
    ? [item.scoreline, item.opponent].filter(Boolean).join(" · ")
    : type === "upcoming_fixtures"
      ? [dateText(item.match_date), item.kick_off, item.venue].filter(Boolean).join(" · ")
      : "";

  return (text || extras || `${storyTitle(type, item)} from Derby Star FC, Ota, Ogun State, Nigeria.`).slice(0, 160);
}

function renderPage(cfg, item) {
  const title = storyTitle(cfg.type, item);
  const date = item.match_date || item.published_at || item.created_at;
  const desc = storyDescription(cfg.type, item);
  const url = `${SITE}/stories/${cfg.type}/${encodeURIComponent(item.id)}.html`;
  const image = /^https?:\/\//i.test(item.image_url || "") ? item.image_url : "";
  const content = cfg.type === "upcoming_fixtures" ? item.description : item.body;

  const extra = cfg.type === "match_reports"
    ? `<p><strong>Result:</strong> ${esc(item.scoreline || "Not stated")} · <strong>Opponent:</strong> ${esc(item.opponent || "Not stated")}${item.venue ? ` · <strong>Venue:</strong> ${esc(item.venue)}` : ""}</p>`
    : cfg.type === "upcoming_fixtures"
      ? `<p><strong>Kick-off:</strong> ${esc(item.kick_off || "To be confirmed")} · <strong>Venue:</strong> ${esc(item.venue || "To be confirmed")}</p>`
      : "";

  const schema = cfg.type === "upcoming_fixtures"
    ? {
        "@context": "https://schema.org",
        "@type": "SportsEvent",
        name: title,
        description: desc,
        startDate: item.match_date || undefined,
        location: item.venue ? { "@type": "Place", name: item.venue } : undefined,
        image: image || undefined,
        url,
        organizer: {
          "@type": "SportsTeam",
          name: "Derby Star FC",
          url: `${SITE}/`
        }
      }
    : {
        "@context": "https://schema.org",
        "@type": "Article",
        headline: title,
        description: desc,
        datePublished: date || undefined,
        image: image || undefined,
        mainEntityOfPage: url,
        publisher: {
          "@type": "SportsTeam",
          name: "Derby Star FC",
          url: `${SITE}/`
        }
      };

  const json = JSON.stringify(schema).replace(/</g, "\\u003c");

  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#07133e"><meta name="robots" content="index,follow,max-image-preview:large">
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="${cfg.type === "upcoming_fixtures" ? "website" : "article"}"><meta property="og:site_name" content="Derby Star FC">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${esc(url)}">
${image ? `<meta property="og:image" content="${esc(image)}">` : ""}
<title>${esc(title)} | Derby Star FC</title>
<script type="application/ld+json">${json}</script>
<style>
:root{--navy:#07133e;--gold:#d9b44a;--ink:#17213b;--muted:#65708a;--bg:#f4f6fb}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.7 Arial,sans-serif}
header,footer{background:var(--navy);color:#fff;padding:20px 18px}.inner{max-width:900px;margin:auto}
header a,footer a{color:#fff;text-decoration:none;font-weight:800}main{max-width:900px;margin:34px auto 60px;padding:0 18px}
.card{background:#fff;border:1px solid #e3e8f1;border-radius:16px;padding:clamp(18px,4vw,34px);box-shadow:0 8px 28px #07133e0c}
.kicker{color:#967515;font-size:12px;font-weight:900;letter-spacing:.15em;text-transform:uppercase}
h1{color:var(--navy);font-size:clamp(29px,6vw,46px);line-height:1.15;margin:8px 0 10px}
.meta{color:var(--muted);font-size:14px;margin-bottom:20px}.story-image{width:100%;height:auto;max-height:620px;object-fit:contain;display:block;border-radius:12px;margin:18px 0;background:#f2f4f8}
.body{overflow-wrap:anywhere}.body p{margin:0 0 1em}.body h2,.body h3,.body h4{color:var(--navy);line-height:1.25}.body a{color:#755900}
.back{display:inline-block;margin:0 0 18px;color:var(--navy);font-weight:800;text-decoration:none}
</style></head><body>
<header><div class="inner"><a href="${SITE}/">DERBY STAR FC</a><span style="float:right"><a href="${SITE}/news.html">News &amp; Media</a></span></div></header>
<main><a class="back" href="${SITE}${cfg.back}">← Back to Derby Star FC</a>
<article class="card"><div class="kicker">${esc(cfg.label)}</div><h1>${esc(title)}</h1>
<div class="meta">${esc(dateText(date))} · Derby Star FC · Ota, Ogun State, Nigeria</div>
${image ? `<img class="story-image" src="${esc(image)}" alt="${esc(title)}">` : ""}
${extra}<div class="body">${bodyHTML(content)}</div>
</article></main><footer><div class="inner">Derby Star FC · Ota, Ogun State, Nigeria · Fight for Glory</div></footer></body></html>`;
}

async function fetchRows(cfg) {
  // ilike makes this match PUBLISHED, Published, or published.
  const endpoint =
    `${SUPABASE_URL}/rest/v1/${cfg.type}` +
    `?select=${encodeURIComponent(cfg.select)}` +
    `&status=ilike.published&order=created_at.desc`;

  const all = [];
  let offset = 0;

  while (true) {
    const response = await fetch(endpoint, {
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        Range: `${offset}-${offset + 999}`,
        "Range-Unit": "items"
      }
    });

    if (!response.ok) {
      throw new Error(`Supabase ${cfg.type}: HTTP ${response.status} ${await response.text()}`);
    }

    const batch = await response.json();
    all.push(...batch);

    if (batch.length < 1000) break;
    offset += 1000;
  }

  return all;
}

async function main() {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_ANON_KEY.");
  }

  const storyRoot = path.join(ROOT, "stories");
  const sitemapPath = path.join(ROOT, "sitemap.xml");

  // Read the current sitemap before rebuilding generated story pages.
  const old = await readFile(sitemapPath, "utf8");

  // Keep non-story URLs already in the sitemap; replace generated story URLs.
  const existing = [
    ...old.matchAll(/<loc>(https:\/\/derbystarfc\.github\.io\/[^<]+)<\/loc>/g)
  ]
    .map(match => match[1])
    .filter(url => !url.includes("/stories/"));

  await rm(storyRoot, { recursive: true, force: true });

  const generated = [];
  let total = 0;

  for (const cfg of TABLES) {
    const rows = await fetchRows(cfg);

    for (const item of rows) {
      if (!item.id) continue;

      const rel = `stories/${cfg.type}/${item.id}.html`;
      const dest = path.join(ROOT, rel);

      await mkdir(path.dirname(dest), { recursive: true });
      await writeFile(dest, renderPage(cfg, item), "utf8");

      generated.push(`${SITE}/${rel}`);
      total++;
    }

    console.log(`${cfg.type}: ${rows.length} published record(s)`);
  }

  const urls = [...new Set([...existing, ...generated])];

  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    `${urls.map(url => `  <url><loc>${url.replace(/&/g, "&amp;")}</loc></url>`).join("\n")}\n` +
    `</urlset>\n`;

  await writeFile(sitemapPath, xml, "utf8");

  console.log(`Generated ${total} individual pages and refreshed sitemap with ${urls.length} URLs.`);
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
