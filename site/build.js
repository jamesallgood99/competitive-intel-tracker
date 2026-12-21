#!/usr/bin/env node
// Builds the static site into dist/: one page per battlecard at /battlecards/<slug>/, the monthly updates,
// and the changes feed. GitHub Pages serves it; every approved change in Slack triggers a rebuild.
import { mkdirSync, writeFileSync, copyFileSync, rmSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { loadConfig, categoryById, PATHS } from '../src/lib/config.js';
import { listCompetitors, readChanges, listUpdates } from '../src/lib/kb.js';
import { prettyDate, prettyMonth, isStale, daysBetween, isoDate } from '../src/lib/dates.js';

const config = loadConfig();
const today = process.env.BUILD_DATE || isoDate();
const competitors = listCompetitors();
const live = competitors.filter((c) => c.status === 'active');
const changes = readChanges();
const updates = listUpdates();
const DEMO_COMPANIES = [config.company.name, ...new Set(config.categories.map((c) => c.company).filter(Boolean))].join(' and ');
const isDemo = updates.some((u) => u.demo) || competitors.some((c) => c.website?.endsWith('.example'));

// ---------- helpers ----------
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const VERDICT = { win: 'Win', parity: 'Parity', loss: 'Loss' };
const mark = (v) => `<span class="mark mark-${v}" aria-hidden="true"></span>`;
const verdict = (v) => `<span class="verdict verdict-${v}">${mark(v)}${VERDICT[v] ?? v}</span>`;
const tally = (card) => card.scorecard.reduce((t, s) => ((t[s.verdict] = (t[s.verdict] ?? 0) + 1), t), { win: 0, parity: 0, loss: 0 });
function tallyText(card) {
  const t = tally(card);
  return `${t.win} win, ${t.parity} parity, ${t.loss} loss`;
}
const cardHref = (prefix, slug) => `${prefix}battlecards/${slug}/`;
const changeTypeLabel = {
  product: 'Product', pricing: 'Pricing', messaging: 'Messaging', compliance: 'Compliance and security',
  news: 'News', intel: 'Field intel', reviews: 'Customer reviews', employees: 'Employee reviews',
};

function freshness(card) {
  if (card.status !== 'active') return `<span class="tag tag-draft">${card.status === 'review' ? 'Waiting for admin review' : 'Draft'}</span>`;
  if (isStale(card.lastConfirmed, config.site.staleAfterDays, today)) {
    return `<span class="tag tag-stale">Not confirmed in ${config.site.staleAfterDays}+ days: check before using</span>`;
  }
  return `<span class="tag">Confirmed ${prettyDate(card.lastConfirmed)}</span>`;
}

// The public demo carries a ribbon linking James Allgood's other GTM tools. Forks with their own data don't show it.
const PROJECT_RIBBON = `<!-- Project ribbon: cross-links the tools in James Allgood's Product Marketing OS through one project menu. -->
<style>
  .ja-ribbon { position: sticky; top: 0; z-index: 40; box-sizing: border-box; height: 36px; display: flex; align-items: center; gap: 14px; padding: 0 24px; background: #15181e; color: #f3f4f6; font: 13px/1 "IBM Plex Sans", "Segoe UI", Roboto, Arial, sans-serif; white-space: nowrap; }
  .ja-ribbon a { color: #f3f4f6; text-decoration: none; }
  .ja-ribbon .ja-who { font-weight: 600; }
  .ja-ribbon .ja-sep { width: 1px; height: 16px; background: #3a3f4a; }
  .ja-switch { position: relative; }
  .ja-switch > button { font: inherit; color: #f3f4f6; background: transparent; border: 1px solid #3a3f4a; border-radius: 4px; padding: 5px 8px 5px 10px; display: inline-flex; align-items: center; gap: 8px; cursor: pointer; }
  .ja-switch > button:hover, .ja-switch > button[aria-expanded="true"] { background: #232832; border-color: #4a5160; }
  .ja-switch > button .ja-cur { font-weight: 600; }
  .ja-switch > button .ja-count { color: #9aa3b2; }
  .ja-switch > button svg { width: 12px; height: 12px; transition: transform .15s ease; }
  .ja-switch > button[aria-expanded="true"] svg { transform: rotate(180deg); }
  .ja-menu { position: absolute; top: calc(100% + 6px); left: 0; width: 360px; max-width: calc(100vw - 32px); background: #1b1f27; border: 1px solid #2f3541; border-radius: 10px; box-shadow: 0 18px 48px rgba(0,0,0,.45); padding: 6px; white-space: normal; text-align: left; }
  .ja-menu[hidden] { display: none; }
  .ja-menu .ja-label { font-size: 11px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: #8a93a3; padding: 8px 10px 6px; }
  .ja-menu a { display: grid; grid-template-columns: 28px 1fr auto; gap: 2px 10px; align-items: center; padding: 8px 10px; border-radius: 7px; border: 0; opacity: 1; }
  .ja-menu a:hover, .ja-menu a:focus-visible { background: #262c37; outline: none; text-decoration: none; }
  .ja-menu a[aria-current="page"] { background: #232a3d; box-shadow: inset 3px 0 0 #7f98ff; }
  .ja-menu .ja-ico { grid-row: span 2; width: 28px; height: 28px; border-radius: 7px; display: grid; place-items: center; font-weight: 700; font-size: 12px; color: #15181e; }
  .ja-menu b { font-weight: 600; font-size: 13.5px; line-height: 1.3; color: #f3f4f6; }
  .ja-menu small { grid-column: 2; color: #9aa3b2; font-size: 12px; line-height: 1.35; }
  .ja-menu .ja-here { grid-row: span 2; font-size: 11px; font-weight: 600; color: #7f98ff; }
  .ja-menu .ja-foot { display: flex; justify-content: space-between; gap: 10px; border-top: 1px solid #2f3541; margin-top: 6px; padding: 10px 10px 6px; font-size: 12.5px; }
  .ja-menu .ja-foot a { display: inline; padding: 0; color: #a3b5ff; }
  .ja-menu .ja-foot a:hover { background: none; text-decoration: underline; }
  .ja-ribbon .ja-gh { margin-left: auto; opacity: .75; }
  .ja-ribbon .ja-gh:hover, .ja-ribbon .ja-gh:focus-visible { opacity: 1; text-decoration: underline; }
  .ja-ribbon .ja-tour { font: inherit; color: #15181e; background: #7f98ff; border: 0; border-radius: 3px; padding: 5px 10px; font-weight: 600; cursor: pointer; }
  .ja-ribbon .ja-tour:hover, .ja-ribbon .ja-tour:focus-visible { background: #a3b5ff; }
  @media (max-width: 640px) {
    .ja-ribbon { padding: 0 12px; gap: 10px; }
    .ja-ribbon .ja-who, .ja-ribbon .ja-sep, .ja-ribbon .ja-gh, .ja-switch .ja-count { display: none; }
    .ja-menu { position: fixed; top: 42px; left: 12px; right: 12px; width: auto; max-width: none; }
  }
  @media (prefers-reduced-motion: reduce) { .ja-switch > button svg { transition: none; } }
</style>
<div class="ja-ribbon" role="navigation" aria-label="James Allgood's projects">
  <a class="ja-who" href="https://jamesallgood.com/ai-skills.html">James Allgood</a>
  <span class="ja-sep" aria-hidden="true"></span>
  <div class="ja-switch">
    <button type="button" aria-expanded="false" aria-controls="ja-menu">
      <span class="ja-cur">Competitive Intel Tracker</span><span class="ja-count">10 projects</span>
      <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </button>
    <div class="ja-menu" id="ja-menu" hidden>
      <div class="ja-label">The Product Marketing OS</div>
      <a href="https://jamesallgood99.github.io/hivemind/"><span class="ja-ico" style="background:#7f98ff">H</span><b>Hivemind</b><span></span><small>One store of cited claims that feeds every tool</small></a>
      <a href="https://jamesallgood99.github.io/gtm-simulator/"><span class="ja-ico" style="background:#5fd3a8">G</span><b>GTM Simulator</b><span></span><small>Test messaging against a synthetic market</small></a>
      <a href="https://jamesallgood99.github.io/pricing-lab/"><span class="ja-ico" style="background:#ee86b8">$</span><b>Pricing Lab</b><span></span><small>Pick a pricing model, set price, defend it with value</small></a>
      <a href="https://jamesallgood99.github.io/competitive-intel-tracker/" aria-current="page"><span class="ja-ico" style="background:#f0b43a">C</span><b>Competitive Intel Tracker</b><span class="ja-here">You are here</span><small>Win, parity and loss scorecards by competitor</small></a>
      <a href="https://jamesallgood99.github.io/acme-prospecting-agents/"><span class="ja-ico" style="background:#f08a63">P</span><b>Prospecting Agents</b><span></span><small>Agentic outbound email, persona by persona</small></a>
      <a href="https://jamesallgood99.github.io/full-funnel-attribution/"><span class="ja-ico" style="background:#9a82f7">F</span><b>Full-Funnel Attribution</b><span></span><small>Which assets and channels actually drive pipeline</small></a>
      <a href="https://jamesallgood99.github.io/win-loss-engine/"><span class="ja-ico" style="background:#6fc3e8">W</span><b>Win/Loss Engine</b><span></span><small>The real reasons deals close or die</small></a>
      <a href="https://jamesallgood99.github.io/ai-search-visibility/"><span class="ja-ico" style="background:#e9bd55">A</span><b>AI Search Visibility</b><span></span><small>Your share of AI answers against competitors</small></a>
      <a href="https://jamesallgood99.github.io/ramptime/"><span class="ja-ico" style="background:#8fd16a">R</span><b>RampTime</b><span></span><small>Onboard new hires on the PMM OS, launch by launch</small></a>
      <a href="https://jamesallgood99.github.io/contentwaggle/"><span class="ja-ico" style="background:#f2b33d">CW</span><b>ContentWaggle</b><span></span><small>Enablement content that knows when it's stale, and who opened it</small></a>
      <div class="ja-foot"><a href="https://github.com/jamesallgood99">All projects on GitHub</a><a href="https://jamesallgood.com/ai-skills.html">jamesallgood.com</a></div>
    </div>
  </div>
  <a class="ja-gh" href="https://github.com/jamesallgood99/competitive-intel-tracker">View source on GitHub</a>
  <button class="ja-tour" type="button" data-tour-open>Take the tour</button>
</div>
<script>
  // Project menu: opens on click, closes on Escape, outside click or picking a project.
  (function () {
    var sw = document.querySelector('.ja-switch');
    if (!sw) return;
    var btn = sw.querySelector('button');
    var menu = sw.querySelector('.ja-menu');
    var links = function () { return Array.prototype.slice.call(menu.querySelectorAll('a[href]')); };
    var set = function (open, focus) {
      btn.setAttribute('aria-expanded', String(open));
      menu.hidden = !open;
      if (open && focus) (menu.querySelector('[aria-current]') || links()[0]).focus();
      if (!open && focus) btn.focus();
    };
    btn.addEventListener('click', function () { set(menu.hidden, false); });
    btn.addEventListener('keydown', function (e) { if (e.key === 'ArrowDown') { e.preventDefault(); set(true, true); } });
    menu.addEventListener('keydown', function (e) {
      var l = links(), i = l.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); l[(i + 1) % l.length].focus(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); l[(i - 1 + l.length) % l.length].focus(); }
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !menu.hidden) set(false, true); });
    document.addEventListener('click', function (e) { if (!sw.contains(e.target)) set(false, false); });
  })();
</script>
`;

// The demo's product tour (site/assets/tour.js) gets its examples from the demo data, so the tour never
// describes a card or an update that isn't on the site.
function tourData() {
  const byslug = new Map(competitors.map((c) => [c.slug, c]));
  const featured = live.find((c) => c.slug === 'watchpost-ai') ?? live.find((c) => c.fieldIntel.length) ?? live[0];
  if (!featured) return null;
  const intel = [...featured.fieldIntel].sort((a, b) => b.date.localeCompare(a.date))[0];
  const change = [...changes]
    .filter((c) => c.severity === 'major' && byslug.get(c.slug)?.status === 'active')
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  const latest = updates.find((u) => u.status === 'published');
  const firstSentence = (s) => String(s ?? '').split(/(?<=[.!?])\s+(?=[A-Z])/)[0];
  return {
    company: config.company.name,
    intelChannel: config.slack.intelChannel,
    updatesChannel: config.slack.updatesChannel,
    competitors: live.length,
    categories: config.categories.length,
    card: {
      slug: featured.slug,
      name: featured.name,
      positioning: firstSentence(featured.positioning),
      scorecard: tourScorecard(featured.scorecard),
      tally: tally(featured),
    },
    intel: intel ? { author: intel.author, text: intel.text } : null,
    change: change
      ? { slug: change.slug, name: byslug.get(change.slug).name, date: prettyDate(change.date), type: changeTypeLabel[change.type] ?? change.type, summary: change.summary, before: change.before ?? null, after: change.after ?? null }
      : null,
    update: latest ? { id: latest.id, month: prettyMonth(latest.id), title: latest.title, tldr: latest.tldr.map((t) => firstSentence(t.text)) } : null,
  };
}
// Four scorecard rows, with one of each verdict when the card has them, in the card's own order.
function tourScorecard(rows) {
  const picked = new Set(['win', 'parity', 'loss'].map((v) => rows.find((r) => r.verdict === v)).filter(Boolean));
  for (const r of rows) if (picked.size < 4) picked.add(r);
  return rows.filter((r) => picked.has(r)).map((r) => ({ capability: r.capability, verdict: r.verdict }));
}
const TOUR_DATA = isDemo ? JSON.stringify(tourData()).replace(/</g, '\\u003c') : 'null';

// Same shell as the other tools in the Product Marketing OS (GTM Simulator, Hivemind, Pricing Lab):
// a light sidebar with icons and verb hints, panels on a soft background, Instrument Sans, light and dark themes.
const ICONS = {
  home: 'M4 5h16v14H4zM8 9h8M8 13h5',
  updates: 'M5 4h14v16l-7-4-7 4z',
  changes: 'M3 12h4l3-8 4 16 3-8h4',
  github: 'M9 19c-4 1.3-4-2-6-2.5m12 5v-3.5a3 3 0 0 0-.9-2.4c3-.3 6-1.5 6-6.6a5.2 5.2 0 0 0-1.4-3.6 4.8 4.8 0 0 0-.1-3.6s-1.1-.3-3.6 1.4a12.4 12.4 0 0 0-6.5 0C6 .8 4.9 1.1 4.9 1.1a4.8 4.8 0 0 0-.1 3.6 5.2 5.2 0 0 0-1.4 3.6c0 5.1 3 6.3 6 6.6a3 3 0 0 0-.9 2.4V22',
};
const icon = (n) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[n]}"/></svg>`;
// Brand mark: the three verdict shapes (win square, parity triangle, loss circle) on the shared dark tile.
const BRAND_MARK = `<svg class="brand-mark" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="var(--ink)"/><rect x="5.5" y="17" width="6" height="6" rx="1" fill="var(--win)"/><path d="M16 9.5l3.6 6.5h-7.2z" fill="var(--parity)"/><circle cx="23.5" cy="20" r="3.2" fill="var(--loss)"/></svg>`;
const FAVICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%2317233A'/%3E%3Crect x='5.5' y='17' width='6' height='6' rx='1' fill='%2311A07A'/%3E%3Cpath d='M16 9.5l3.6 6.5h-7.2z' fill='%23E8A317'/%3E%3Ccircle cx='23.5' cy='20' r='3.2' fill='%23C7522A'/%3E%3C/svg%3E";

function page({ title, body, depth, active, description }) {
  const prefix = '../'.repeat(depth);
  const nav = [
    ['Battlecards', '', 'home', 'by rival'],
    ['Monthly updates', 'updates/', 'updates', '1st Tue'],
    ['Changes', 'changes/', 'changes', 'weekly'],
  ]
    .map(([label, href, key, hint]) => `<a href="${prefix}${href}"${active === key ? ' aria-current="page"' : ''}>${icon(key)}${label}<span class="verb-hint">${hint}</span></a>`)
    .join('');
  const latest = updates.find((u) => u.status === 'published');
  const majors = changes.filter((c) => c.severity === 'major' && daysBetween(c.date, today) <= 30).length;
  return `<!doctype html>
<html lang="en">
<head>
<!-- Google Analytics (jamesallgood.com) -->
<script async src="https://www.googletagmanager.com/gtag/js?id=G-BYF2QH090L"></script>
<script>
window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', 'G-BYF2QH090L', { content_group: 'PMM OS demo' });
</script>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
${description ? `<meta name="description" content="${esc(description)}">\n<meta property="og:description" content="${esc(description)}">` : ''}
<meta property="og:title" content="${esc(title)}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="${prefix}assets/style.css">
${isDemo ? `<link rel="stylesheet" href="${prefix}assets/tour.css">` : ''}
<link rel="icon" href="${FAVICON}">
</head>
<body>
${isDemo ? PROJECT_RIBBON : ''}
<div class="shell${isDemo ? ' has-ribbon' : ''}">
<aside class="sidebar">
<a class="brand" href="${prefix}">${BRAND_MARK}<span class="brand-name">${esc(config.site.title)}</span></a>
<nav class="nav" aria-label="Main">${nav}</nav>
<div class="side-card"><h4>Coverage</h4><div class="big">${live.length} competitors</div><div class="sub">${config.categories.length} categories${majors ? ` · ${majors} major change${majors > 1 ? 's' : ''} in 30 days` : ''}</div></div>
${latest ? `<div class="side-card"><h4>Latest update</h4><a class="big" href="${prefix}updates/${latest.id}/">${esc(prettyMonth(latest.id))}</a><div class="sub">${esc(latest.title)}</div></div>` : ''}
<div class="sidebar-foot">${isDemo ? '<span class="mode-pill demo">Demo data</span>' : ''}<span>Reps add intel in #${esc(config.slack.intelChannel)}</span><a class="btn small ghost" href="https://github.com/jamesallgood99/competitive-intel-tracker" rel="noopener">${icon('github')}Source and method</a></div>
</aside>
<main>
${isDemo ? `<div class="banner"><span>You're looking at demo data. ${esc(DEMO_COMPANIES)} and every competitor here are fictional.</span><button class="btn small" type="button" data-tour-open>Take the tour</button></div>` : ''}
${body}
<footer>Built from the ${esc(config.company.name)} competitive knowledge base. Reps add intel in #${esc(config.slack.intelChannel)}; an admin approves every change. Page built ${prettyDate(today)}.</footer>
</main>
</div>
<script src="${prefix}assets/app.js" defer></script>
${isDemo ? `<script type="application/json" id="tour-data">${TOUR_DATA}</script>
<script src="${prefix}assets/tour.js" data-base="${prefix}" data-autostart="${active === 'home' && depth === 0 ? 'true' : 'false'}" defer></script>` : ''}
</body>
</html>`;
}

// ---------- home ----------
function homePage() {
  const recentCount = (slug) => changes.filter((c) => c.slug === slug && daysBetween(c.date, today) <= 30).length;
  const categories = config.categories
    .map((cat) => {
      const members = live.filter((c) => c.category === cat.id);
      const rows = members
        .map((c) => {
          const stale = isStale(c.lastConfirmed, config.site.staleAfterDays, today);
          const recent = recentCount(c.slug);
          return `<li data-search="${esc(`${c.name} ${cat.name} ${c.products.map((p) => p.name).join(' ')}`.toLowerCase())}">
<a href="${cardHref('', c.slug)}">
<span class="name">${esc(c.name)}</span>
<span class="meta">${stale ? '<span class="stale">Needs a check</span>' : `Confirmed ${prettyDate(c.lastConfirmed)}`}${recent ? `<br>${recent} change${recent > 1 ? 's' : ''} in 30 days` : ''}</span>
</a></li>`;
        })
        .join('');
      return `<section class="category" aria-labelledby="cat-${cat.id}">
<h2 id="cat-${cat.id}">${esc(cat.name)} <small>${members.length} tracked</small></h2>
<p>${esc(cat.description)}</p>
<ul class="roster">${rows || '<li class="muted empty-row">No battlecards in this category yet. Ask for one in Slack with /battlecard request.</li>'}</ul>
</section>`;
    })
    .join('');

  const latest = updates.find((u) => u.status === 'published');
  const latestBox = latest
    ? `<aside class="latest" aria-labelledby="latest-h">
<h2 id="latest-h">${esc(prettyMonth(latest.id))} update</h2>
<p class="muted small">The three things to know</p>
<ol>${latest.tldr.map((t) => `<li>${esc(t.text)}${t.slug ? ` <a href="${cardHref('', t.slug)}">Card</a>` : ''}</li>`).join('')}</ol>
<a class="more" href="updates/${latest.id}/">Read the full update</a>
</aside>`
    : '<aside class="latest"><h2>Monthly update</h2><p>The first one is posted on the first Tuesday of next month.</p></aside>';

  const body = `<section class="finder">
<label for="find">Who are you up against?</label>
<input id="find" type="search" placeholder="Company or product name" autocomplete="off" aria-describedby="find-help">
<p id="find-help" class="muted">${live.length} competitors across ${config.categories.length} categories. In Slack, type <code>/battlecard</code> and a name to get the link.</p>
</section>
<div class="home-grid">
<div>
<div class="categories" id="roster">${categories}</div>
<p class="no-match" id="no-match" hidden>No battlecard matches that name. Ask for one in Slack: <code>/battlecard request Company name</code>.</p>
</div>
${latestBox}
</div>`;
  return page({ title: config.site.title, body, depth: 0, active: 'home', description: `Battlecards for ${live.length} competitors.` });
}

// ---------- battlecard ----------
function battlecardPage(card) {
  const cat = categoryById(config, card.category);
  const t = tally(card);
  const cardChanges = changes.filter((c) => c.slug === card.slug).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8);
  const pos = card.positioning
    ? card.positioning.split(/(?<=[.!?])\s+(?=[A-Z])/).map((s) => `<p>${esc(s)}</p>`).join('')
    : '<p class="empty">Positioning statement not written yet.</p>';

  const section = (id, title, inner, lede) =>
    inner ? `<section class="section" aria-labelledby="${id}"><h2 id="${id}">${title}</h2>${lede ? `<p class="lede">${lede}</p>` : ''}${inner}</section>` : '';

  const scorecard = `<section class="quicklook" aria-labelledby="ql">
<div class="quicklook-head"><h2 id="ql">Quick look</h2>
<div class="tally" aria-label="${esc(tallyText(card))}"><span>${mark('win')}${t.win} win</span><span>${mark('parity')}${t.parity} parity</span><span>${mark('loss')}${t.loss} loss</span></div></div>
<table class="scorecard"><thead><tr><th scope="col">Capability</th><th scope="col">Us vs. them</th><th scope="col">Why</th></tr></thead>
<tbody>${card.scorecard.map((s) => `<tr><td>${esc(s.capability)}</td><td>${verdict(s.verdict)}</td><td>${esc(s.note)}</td></tr>`).join('')}</tbody></table>
</section>`;

  const whyWin = card.whyWeWin.length
    ? `<ul class="points">${card.whyWeWin.map((w) => `<li>${mark('win')}<strong>${esc(w.point)}</strong><span>${esc(w.proof)}</span></li>`).join('')}</ul>`
    : '';
  const theyWin = card.whereTheyWin.length
    ? `<ul class="points">${card.whereTheyWin.map((w) => `<li>${mark('loss')}<strong>${esc(w)}</strong></li>`).join('')}</ul>`
    : '';

  const objections = card.objections.length
    ? `<div class="objections">${card.objections
        .map((o) => `<div class="objection"><div><span class="who">They'll say</span><span class="they">“${esc(o.theySay)}”</span></div><div><span class="who">You say</span>${esc(o.youSay)}</div></div>`)
        .join('')}</div>`
    : '';
  const landmines = card.landmines.length ? `<ul class="landmines">${card.landmines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : '';

  const messaging = card.messaging.length
    ? `<ul class="chips">${card.messaging.map((m) => `<li>“${esc(m)}”</li>`).join('')}</ul>${
        cardChanges.length
          ? `<h3 class="sub-h">Recent changes</h3><ul class="changelog">${cardChanges
              .map((c) => `<li><time datetime="${c.date}">${prettyDate(c.date)}</time><span>${c.severity === 'major' ? '<span class="sev-major">Major: </span>' : ''}${esc(c.summary)}</span></li>`)
              .join('')}</ul>`
          : ''
      }`
    : '';
  const products = card.products.length
    ? `<table><thead><tr><th scope="col">Product</th><th scope="col">What it is</th></tr></thead><tbody>${card.products.map((p) => `<tr><td><b>${esc(p.name)}</b></td><td>${esc(p.description)}</td></tr>`).join('')}</tbody></table>`
    : '';
  const compliance = card.compliance.length
    ? `<div class="table-scroll"><table><thead><tr><th scope="col">Area</th><th scope="col">${esc(card.name)} claims</th><th scope="col">${esc(cat?.company ?? config.company.name)}</th></tr></thead><tbody>${card.compliance
        .map((c) => `<tr><td><b>${esc(c.area)}</b></td><td>${esc(c.them)}</td><td>${esc(c.us)}</td></tr>`)
        .join('')}</tbody></table></div>`
    : '';

  const themes = (s) =>
    s && (s.positive?.length || s.negative?.length)
      ? `<div class="two-col themes" style="margin-bottom:0">
<div><h3>${mark('win')}What they like</h3><ul>${(s.positive ?? []).map((p) => `<li><b>${esc(p.theme)}</b>${p.mentions ? ` <small>${p.mentions} mentions</small>` : ''}<br>${esc(p.detail)}</li>`).join('') || '<li class="muted">Nothing notable.</li>'}</ul></div>
<div><h3>${mark('loss')}What they complain about</h3><ul>${(s.negative ?? []).map((p) => `<li><b>${esc(p.theme)}</b>${p.mentions ? ` <small>${p.mentions} mentions</small>` : ''}<br>${esc(p.detail)}</li>`).join('') || '<li class="muted">Nothing notable.</li>'}</ul></div>
</div>`
      : '';
  const cs = card.customerSentiment;
  const customer =
    cs && (cs.sources?.length || cs.positive?.length)
      ? `<div class="ratings">${cs.sources.map((s) => `<div class="rating"><b>${s.rating ?? '–'}</b><small>${esc(s.name)}${s.reviews ? `, ${s.reviews} reviews` : ''}</small></div>`).join('')}</div>${themes(cs)}`
      : '<p class="muted">No review data yet. It refreshes on the first scrape of each month.</p>';

  const es = card.employeeSentiment;
  const employees =
    config.site.showEmployeeSentiment && es
      ? section(
          'employees',
          'Employee sentiment',
          `<div class="ratings"><div class="rating"><b>${es.rating ?? '–'}</b><small>Overall rating</small></div><div class="rating"><b>${es.ceoApproval ?? '–'}%</b><small>CEO approval</small></div><div class="rating"><b>${es.recommendToFriend ?? '–'}%</b><small>Would recommend</small></div></div>${themes(es)}`,
          'For your read on stability and roadmap risk. Don’t quote this to prospects.',
        )
      : '';

  const intel = card.fieldIntel.length
    ? `<ul class="intel">${[...card.fieldIntel]
        .sort((a, b) => b.date.localeCompare(a.date))
        .map((i) => `<li>${esc(i.text)}<div class="by">${esc(i.author)}, ${prettyDate(i.date)}${i.source ? `. Source: ${esc(i.source)}` : ''}</div></li>`)
        .join('')}</ul>`
    : `<p class="muted">Nothing yet. Heard something? Post it in #${esc(config.slack.intelChannel)}.</p>`;

  // Send-ready content from ContentWaggle, for cards that carry a contentWaggle block.
  const cw = config.contentWaggle && card.contentWaggle;
  const cwUrl = (q) => `${config.contentWaggle.baseUrl}?${q}`;
  const enablement = cw && card.contentWaggle.enablement?.length
    ? `<ul class="cw-list">${card.contentWaggle.enablement
        .map((e) => `<li><a href="${esc(cwUrl(`as=${config.contentWaggle.rep}&preview=${e.asset}`))}" rel="noopener">${esc(e.title)}</a><span class="muted">${esc(e.type)} · ${e.audience === 'external' ? 'can be sent to prospects' : 'internal only'}${e.note ? ` · ${esc(e.note)}` : ''}</span></li>`)
        .join('')}</ul><p class="cw-more"><a class="btn small" href="${esc(cwUrl(`as=${config.contentWaggle.rep}&competitor=${encodeURIComponent(card.name)}`))}" rel="noopener">All ${esc(card.name)} content in ContentWaggle ↗</a></p>`
    : '';

  const s = card.snapshot ?? {};
  const facts = [
    ['Founded', s.founded], ['Headquarters', s.hq], ['Employees', s.employees], ['Funding', s.funding], ['Leadership', s.leadership],
  ].filter(([, v]) => v);
  const snapshot = `${facts.length ? `<dl class="facts">${facts.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : ''}${
    s.news?.length ? `<h3 class="sub-h">News</h3><ul class="changelog">${s.news.map((n) => `<li><time datetime="${n.date}">${prettyDate(n.date)}</time><span>${esc(n.headline)}</span></li>`).join('')}</ul>` : ''
  }`;

  const methodLabel = { fetch: 'Page monitored', search: 'Web search', api: 'Licensed API', upload: 'Admin upload' };
  const sources = card.sources.length
    ? `<div class="table-scroll"><table class="sources"><thead><tr><th scope="col">Watching</th><th scope="col">How</th><th scope="col">For</th><th scope="col">Approved</th></tr></thead><tbody>${card.sources
        .map((src) => `<tr><td>${src.method === 'fetch' ? `<a href="${esc(src.url)}" rel="nofollow noopener">${esc(src.url.replace(/^https?:\/\//, ''))}</a>` : esc(src.url)}</td><td class="method">${methodLabel[src.method] ?? src.method}</td><td>${esc(src.purpose)}</td><td>${esc(src.approvedBy)}, ${prettyDate(src.approvedAt)}</td></tr>`)
        .join('')}</tbody></table></div>`
    : '';

  const body = `<p class="crumbs"><a href="../../">Battlecards</a> / <a href="../../#cat-${cat?.id}">${esc(cat?.name ?? card.category)}</a></p>
<div class="card-head">
<div><h1>${esc(card.name)}</h1>
<div class="card-meta">${freshness(card)}<a href="${esc(card.website)}" rel="noopener">${esc(card.website.replace(/^https?:\/\//, ''))}</a><span class="muted">Owner: ${esc(card.owner)}</span>${cw && card.contentWaggle.asset ? `<a href="${esc(cwUrl(`asset=${card.contentWaggle.asset}`))}" rel="noopener">Review status and usage in ContentWaggle ↗</a>` : ''}</div></div>
<div class="actions"><button class="btn" type="button" data-copy-link>Copy link</button><button class="btn" type="button" data-print>Print</button></div>
</div>
<div class="sign" role="note" aria-label="Positioning statement">${pos}</div>
${scorecard}
<div class="two-col">
${section('why', 'Why we win', whyWin) || '<div></div>'}
${section('where', 'Where they win', theyWin, 'Know these before the call so they don’t surprise you.') || '<div></div>'}
</div>
${section('objections-h', 'Objection handling', objections)}
${section('landmines-h', 'Questions to ask the prospect', landmines, 'Each one points at a gap in their offer. Ask, then listen.')}
${section('content-h', 'Send-ready content', enablement, 'Current, approved assets from ContentWaggle. Sending one creates a tracked link for your prospect.')}
${section('intel-h', 'Field intel', intel, 'From reps, approved by the admin. Newest first.')}
<div class="reference-divider">Reference</div>
${section('messaging-h', 'What they say', messaging, 'Their current headline claims, from their own site.')}
${section('products-h', 'Product lineup', products)}
${section('compliance-h', 'Compliance, security and privacy claims', compliance, 'As published on their site, next to ours.')}
${section('customers-h', 'What customers say', customer, cs?.asOf ? `Public reviews on G2, Capterra and Gartner Peer Insights, as of ${prettyDate(cs.asOf)}.` : '')}
${employees}
${section('snapshot-h', 'Company snapshot', snapshot)}
${section('sources-h', 'Approved sources', sources, 'The only pages and searches the tracker is allowed to use for this competitor.')}`;

  return page({ title: `${card.name} battlecard`, body, depth: 2, active: 'home', description: card.positioning });
}

// ---------- monthly updates ----------
function updatePage(u) {
  const ind = config.monthly.industryQuestions;
  const titles = { trends: 'Industry trends', regulatory: 'Regulatory updates', mna: 'Mergers and acquisitions', health: 'Industry health' };
  const industry = Object.keys(ind)
    .map((k) => {
      const s = u.industry?.[k];
      if (!s) return '';
      return `<section><h3>${titles[k] ?? k}</h3><p>${esc(s.summary)}</p>${
        s.items?.length ? `<ul>${s.items.map((i) => `<li>${esc(i.text)}${i.url ? ` <a href="${esc(i.url)}" rel="noopener">Source</a>` : ''}</li>`).join('')}</ul>` : ''
      }</section>`;
    })
    .join('');
  const n = config.monthly.topMoversPerCategory;
  const cats = u.categories
    .map(
      (c) => `<section class="section" aria-labelledby="m-${c.id}"><h2 id="m-${c.id}">${esc(c.name)}</h2>
<p class="lede">Top ${Math.min(n, c.movers.length)} mover${c.movers.length === 1 ? '' : 's'} of ${c.tracked} tracked.</p>
${c.movers.length ? `<ol class="movers">${c.movers
        .map(
          (m, i) => `<li><div><h3><a href="../../battlecards/${m.slug}/">${esc(m.name)}</a></h3><span class="rank">Biggest mover${i ? ` #${i + 1}` : ''}</span></div>
<div><p>${esc(m.whatChanged)}</p><p class="so"><b>What to do:</b> ${esc(m.soWhat)}</p></div></li>`,
        )
        .join('')}</ol>` : '<p>No meaningful movement this month.</p>'}
${c.quiet?.length ? `<p class="quiet">Also tracked, quiet this month: ${c.quiet.map(esc).join(', ')}.</p>` : ''}
</section>`,
    )
    .join('');
  const body = `<p class="crumbs"><a href="../">Monthly updates</a></p>
<div class="update-head">${u.status === 'draft' ? '<span class="tag tag-draft">Draft: not yet published to Slack</span>' : ''}
<h1>${esc(u.title)}</h1>
<p class="muted">${prettyMonth(u.id)} update, covering ${prettyDate(u.window.from)} to ${prettyDate(u.window.to)}${u.publishedAt ? `. Published ${prettyDate(u.publishedAt)}.` : '.'}</p></div>
<section class="tldr" aria-labelledby="tldr-h"><h2 id="tldr-h">TL;DR: three things to know</h2>
<ol>${u.tldr.map((t) => `<li>${esc(t.text)}${t.slug ? ` <a href="../../battlecards/${t.slug}/">Battlecard</a>` : ''}</li>`).join('')}</ol></section>
<section class="section" aria-labelledby="ind-h"><h2 id="ind-h">The market</h2><div class="industry">${industry}</div></section>
<h2 class="group-h">Competitor movers</h2>
${cats}
${u.sources?.length ? `<section class="section"><h2>Sources</h2><ul>${u.sources.map((s) => `<li><a href="${esc(s.url)}" rel="noopener">${esc(s.title)}</a></li>`).join('')}</ul></section>` : ''}`;
  return page({ title: u.title, body, depth: 2, active: 'updates', description: u.tldr.map((t) => t.text).join(' ') });
}

function updatesIndex() {
  const published = updates.filter((u) => u.status === 'published');
  const next = nextFirstWeekday();
  const body = `<div class="page-head"><div><h1>Monthly updates</h1>
<p class="lead">Posted in #${esc(config.slack.updatesChannel)} on the first Tuesday of each month: the top three things to know, the market, and the biggest movers in each category. Next one: ${prettyDate(next)}.</p></div></div>
<ul class="update-list">${published
    .map((u) => `<li><a href="${u.id}/">${esc(u.title)}</a><p class="muted small">${prettyMonth(u.id)}. ${esc(u.tldr[0]?.text ?? '')}</p></li>`)
    .join('') || '<li>The first update will appear here after it’s published.</li>'}</ul>`;
  return page({ title: 'Monthly updates', body, depth: 1, active: 'updates' });
}

function nextFirstWeekday() {
  const d = new Date(`${today}T12:00:00Z`);
  for (let m = 0; m < 3; m++) {
    const y = d.getUTCFullYear();
    const mo = d.getUTCMonth() + m;
    const first = new Date(Date.UTC(y, mo, 1));
    const offset = (config.monthly.weekday - first.getUTCDay() + 7) % 7;
    const cand = new Date(Date.UTC(y, mo, 1 + offset)).toISOString().slice(0, 10);
    if (cand >= today) return cand;
  }
  return today;
}

// ---------- changes feed ----------
function changesPage() {
  const byslug = new Map(competitors.map((c) => [c.slug, c]));
  const items = [...changes]
    .sort((a, b) => b.date.localeCompare(a.date))
    .filter((c) => byslug.get(c.slug)?.status === 'active')
    .map((c) => {
      const comp = byslug.get(c.slug);
      return `<li data-cat="${comp.category}" data-type="${c.type}" data-sev="${c.severity}">
<time datetime="${c.date}">${prettyDate(c.date)}</time>
<div class="who"><a href="../battlecards/${c.slug}/">${esc(comp.name)}</a><span class="kind">${changeTypeLabel[c.type] ?? c.type}${c.severity === 'major' ? ', <span class="sev-major">major</span>' : ''}</span></div>
<div>${esc(c.summary)}${c.before || c.after ? `<div class="ba">${c.before ? `Was: ${esc(c.before)}` : ''}${c.before && c.after ? '. ' : ''}${c.after ? `Now: ${esc(c.after)}` : ''}</div>` : ''}</div>
</li>`;
    })
    .join('');
  const opt = (pairs) => pairs.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
  const body = `<div class="page-head"><div><h1>Changes</h1>
<p class="lead">Everything the tracker has noticed: website changes from the weekly scan, review and rating moves, news, and field intel approved from Slack.</p></div></div>
<div class="filters" role="group" aria-label="Filter changes">
<label>Category<select data-filter="cat"><option value="">All</option>${opt(config.categories.map((c) => [c.id, c.name]))}</select></label>
<label>Type<select data-filter="type"><option value="">All</option>${opt(Object.entries(changeTypeLabel))}</select></label>
<label>Severity<select data-filter="sev"><option value="">All</option><option value="major">Major only</option></select></label>
</div>
<ul class="feed" id="feed">${items}</ul>
<p id="feed-empty" hidden>No changes match those filters.</p>`;
  return page({ title: 'Changes', body, depth: 1, active: 'changes' });
}

// ---------- write ----------
function out(rel, html) {
  const file = path.join(PATHS.dist, rel);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, html);
}

rmSync(PATHS.dist, { recursive: true, force: true });
mkdirSync(path.join(PATHS.dist, 'assets'), { recursive: true });
for (const f of readdirSync(path.join(PATHS.site, 'assets'))) copyFileSync(path.join(PATHS.site, 'assets', f), path.join(PATHS.dist, 'assets', f));
writeFileSync(path.join(PATHS.dist, '.nojekyll'), '');

out('index.html', homePage());
// Draft and review cards get pages too, so the admin can preview them; they aren't linked from the home page.
for (const c of competitors) out(`battlecards/${c.slug}/index.html`, battlecardPage(c));
out('updates/index.html', updatesIndex());
for (const u of updates) out(`updates/${u.id}/index.html`, updatePage(u));
out('changes/index.html', changesPage());
// A small JSON index the Slack bot and others can read.
out('index.json', JSON.stringify(live.map((c) => ({ slug: c.slug, name: c.name, category: c.category, positioning: c.positioning, url: `battlecards/${c.slug}/` })), null, 2));
console.log(`Built ${competitors.length} battlecards, ${updates.length} update(s) and the changes feed into dist/`);
