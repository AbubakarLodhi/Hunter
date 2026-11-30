import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './paths.js';

// Job sources. Every source returns jobs in one shared shape:
// { id, title, company, location, workMode, url, description, tags, postedAt, salary, level }
// Filtering, scoring and de-duplication happen in search.js.

const UA = 'Mozilla/5.0 (Hunter personal job agent)';

async function getJSON(url, { timeout = 20000, ...init } = {}) {
  const res = await fetch(url, {
    ...init,
    headers: { 'User-Agent': UA, Accept: 'application/json', ...(init.headers || {}) },
    signal: AbortSignal.timeout(timeout),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// Small in-memory cache so repeat searches are instant and we don't hammer free APIs.
const cache = new Map();
async function cached(key, minutes, fn) {
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.value;
  const value = await fn();
  cache.set(key, { value, until: Date.now() + minutes * 60000 });
  return value;
}

const ENTITIES ={ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", '#x27': "'", '#x2F': '/' };

export function decodeEntities(s = '') {
  return String(s).replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e) => {
    if (ENTITIES[e] != null) return ENTITIES[e];
    if (e[0] === '#') {
      const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return m;
  });
}

export function htmlToText(html = '') {
  return decodeEntities(
    String(html)
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
      .replace(/<(br|\/p|\/li|\/h\d|\/div|\/tr)[^>]*>/gi, '\n')
      .replace(/<p[^>]*>/gi, '\n')
      .replace(/<li[^>]*>/gi, '• ')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/[ \t ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/•\s*\n+\s*/g, '• ')
    .replace(/^\s*•\s*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function detectMode(text, fallback) {
  const t = String(text).toLowerCase();
  if (/\bhybrid\b/.test(t)) return 'hybrid';
  if (/\b(remote|work from home|wfh|anywhere|distributed)\b/.test(t)) return 'remote';
  if (/\b(on-?site|in[- ]office)\b/.test(t)) return 'onsite';
  return fallback;
}

function money(min, max, currency = 'USD', period = '') {
  const n = (v) => Number(v) || 0;
  if (!n(min) && !n(max)) return '';
  if (Math.max(n(min), n(max)) > 2_000_000) return ''; // clearly bad source data
  const f = (v) => (n(v) >= 1000 ? `${Math.round(n(v) / 1000)}k` : String(n(v)));
  const range = n(min) && n(max) ? `${f(min)}–${f(max)}` : f(min || max);
  return `${currency ? currency + ' ' : ''}${range}${period ? ' / ' + String(period).replace(/ly$/, '').replace(/^dai$/, 'day') : ''}`;
}

function toISO(v) {
  if (v == null || v === '') return null;
  let d;
  if (typeof v === 'number' || /^\d+$/.test(v)) {
    const n = Number(v);
    d = new Date(n > 1e12 ? n : n * 1000);
  } else d = new Date(v);
  return isNaN(d) ? null : d.toISOString();
}

// ---------- Remote job boards (no key) ----------

async function remotive({ keywords }) {
  const q = encodeURIComponent(keywords.join(' '));
  const data = await getJSON(`https://remotive.com/api/remote-jobs?search=${q}&limit=150`);
  return (data.jobs || []).map((j) => ({
    id: `remotive:${j.id}`,
    title: j.title,
    company: (j.company_name || '').trim(),
    location: j.candidate_required_location || 'Worldwide',
    workMode: 'remote',
    url: j.url,
    description: htmlToText(j.description),
    tags: [j.category, ...(j.tags || [])].filter(Boolean),
    postedAt: toISO(j.publication_date),
    salary: j.salary || '',
    jobType: (j.job_type || '').replace('_', ' '),
  }));
}

async function remoteok() {
  const data = await cached('remoteok', 10, () => getJSON('https://remoteok.com/api'));
  return data.filter((j) => j.id).map((j) => ({
    id: `remoteok:${j.id}`,
    title: htmlToText(j.position),
    company: htmlToText(j.company),
    location: j.location || 'Worldwide',
    workMode: 'remote',
    url: j.url,
    description: htmlToText(j.description),
    tags: j.tags || [],
    postedAt: toISO(j.epoch),
    salary: money(j.salary_min, j.salary_max, 'USD', 'yearly'),
  }));
}

async function jobicy({ keywords }) {
  const tag = encodeURIComponent(keywords.join(' '));
  let data = await getJSON(`https://jobicy.com/api/v2/remote-jobs?count=100&tag=${tag}`);
  if (!data.jobs?.length) data = await getJSON('https://jobicy.com/api/v2/remote-jobs?count=100');
  return (data.jobs || []).map((j) => ({
    id: `jobicy:${j.id}`,
    title: htmlToText(j.jobTitle),
    company: j.companyName,
    location: j.jobGeo || 'Anywhere',
    workMode: 'remote',
    url: j.url,
    description: htmlToText(j.jobDescription || j.jobExcerpt),
    tags: [].concat(j.jobIndustry || []),
    postedAt: toISO(j.pubDate),
    salary: money(j.salaryMin, j.salaryMax, j.salaryCurrency, j.salaryPeriod),
    level: j.jobLevel || null,
    jobType: [].concat(j.jobType || []).join(', '),
  }));
}

async function himalayas({ keywords }) {
  const q = encodeURIComponent(keywords.join(' '));
  const pages = await Promise.allSettled(
    [1, 2, 3].map((p) => getJSON(`https://himalayas.app/jobs/api/search?q=${q}&page=${p}`)),
  );
  const jobs = pages.flatMap((p) => (p.status === 'fulfilled' ? p.value.jobs || [] : []));
  if (!jobs.length && pages.every((p) => p.status === 'rejected')) throw pages[0].reason;
  return jobs.map((j) => ({
    id: `himalayas:${j.guid}`,
    title: j.title,
    company: j.companyName,
    location: [].concat(j.locationRestrictions || []).join(', ') || 'Worldwide',
    workMode: 'remote',
    url: j.applicationLink || j.guid,
    description: htmlToText(j.description || j.excerpt),
    tags: [].concat(j.categories || []).map((c) => c.replace(/-/g, ' ')),
    postedAt: toISO(j.pubDate),
    salary: money(j.minSalary, j.maxSalary, j.currency, j.salaryPeriod),
    level: [].concat(j.seniority || []).join(', ') || null,
    jobType: j.employmentType || '',
  }));
}

// ---------- Remote + on-site sources (no key) ----------

async function arbeitnow() {
  const pages = await Promise.allSettled(
    [1, 2, 3].map((p) => cached(`arbeitnow:${p}`, 10, () => getJSON(`https://www.arbeitnow.com/api/job-board-api?page=${p}`))),
  );
  const jobs = pages.flatMap((p) => (p.status === 'fulfilled' ? p.value.data || [] : []));
  if (!jobs.length && pages.every((p) => p.status === 'rejected')) throw pages[0].reason;
  return jobs.map((j) => ({
    id: `arbeitnow:${j.slug}`,
    title: j.title,
    company: j.company_name,
    location: j.location || '',
    workMode: j.remote ? 'remote' : detectMode(`${j.title} ${j.location}`, 'onsite'),
    url: j.url,
    description: htmlToText(j.description),
    tags: j.tags || [],
    postedAt: toISO(j.created_at),
    salary: '',
    jobType: (j.job_types || []).join(', '),
  }));
}

// Hacker News "Ask HN: Who is hiring?" — the latest monthly thread.
async function hackernews() {
  return cached('hackernews', 60, hackernewsFetch);
}

async function hackernewsFetch() {
  const list = await getJSON('https://hn.algolia.com/api/v1/search_by_date?tags=story,author_whoishiring&hitsPerPage=6');
  const thread = list.hits.find((h) => /who is hiring/i.test(h.title));
  if (!thread) return [];
  const item = await getJSON(`https://hn.algolia.com/api/v1/items/${thread.objectID}`, { timeout: 45000 });
  const ROLE = /engineer|developer|designer|manager|scientist|lead|analyst|architect|devops|sre|intern|head of|founding|cto|programmer|consultant|specialist/i;
  const PLACE = /remote|onsite|on-site|hybrid|,|\b(sf|nyc|london|berlin|usa|us|uk|eu|europe|canada|india|pakistan)\b/i;

  return (item.children || []).filter((c) => c.text).map((c) => {
    const text = htmlToText(c.text);
    const first = text.split('\n')[0];
    const parts = first.split('|').map((s) => s.trim()).filter(Boolean);
    const company = (parts[0] || 'Unknown').slice(0, 60);
    const role = parts.slice(1).find((p) => ROLE.test(p) && p.length <= 90) || 'Multiple roles (see post)';
    const location = parts.slice(1).filter((p) => p !== role && p.length <= 60 && PLACE.test(p)).join(' · ');
    return {
      id: `hackernews:${c.id}`,
      title: role.slice(0, 140),
      company,
      location: location.slice(0, 120) || 'See post',
      workMode: detectMode(first, 'onsite'),
      url: `https://news.ycombinator.com/item?id=${c.id}`,
      description: text,
      tags: ['Hacker News'],
      postedAt: toISO(c.created_at),
      salary: (first.match(/[$€£]\s?\d[\d,.]*k?(\s?[-–]\s?[$€£]?\d[\d,.]*k?)?/) || [''])[0],
    };
  });
}

// ---------- Company career pages (Greenhouse / Lever / Ashby / Workable, no key) ----------

const ATS = {
  async greenhouse({ slug, name }) {
    const d = await getJSON(`https://boards-api.greenhouse.io/v1/boards/${slug}/jobs?content=true`, { timeout: 30000 });
    return (d.jobs || []).map((j) => {
      const location = j.location?.name || '';
      return {
        id: `greenhouse:${slug}:${j.id}`,
        title: j.title,
        company: name,
        location,
        workMode: detectMode(`${location} ${j.title}`, 'onsite'),
        url: j.absolute_url,
        description: htmlToText(decodeEntities(j.content)),
        tags: (j.departments || []).map((x) => x.name),
        postedAt: toISO(j.first_published || j.updated_at),
        salary: '',
      };
    });
  },
  async lever({ slug, name }) {
    const d = await getJSON(`https://api.lever.co/v0/postings/${slug}?mode=json`);
    return d.map((j) => {
      const location = j.categories?.location || (j.categories?.allLocations || []).join(', ');
      const lists = (j.lists || []).map((l) => `${l.text}\n${htmlToText(l.content)}`).join('\n\n');
      return {
        id: `lever:${slug}:${j.id}`,
        title: j.text,
        company: name,
        location,
        workMode: ['remote', 'hybrid', 'onsite'].includes(j.workplaceType) ? j.workplaceType : detectMode(location, 'onsite'),
        url: j.hostedUrl,
        description: [j.descriptionPlain, lists, j.additionalPlain].filter(Boolean).join('\n\n').trim(),
        tags: [j.categories?.team, j.categories?.department].filter(Boolean),
        postedAt: toISO(j.createdAt),
        salary: j.salaryRange ? money(j.salaryRange.min, j.salaryRange.max, j.salaryRange.currency, j.salaryRange.interval) : '',
        jobType: j.categories?.commitment || '',
      };
    });
  },
  async ashby({ slug, name }) {
    const d = await getJSON(`https://api.ashbyhq.com/posting-api/job-board/${slug}?includeCompensation=true`);
    return (d.jobs || []).filter((j) => j.isListed !== false).map((j) => {
      const location = [j.location, ...(j.secondaryLocations || []).map((x) => x.location)].filter(Boolean).join(', ');
      const wp = String(j.workplaceType || '').toLowerCase();
      return {
        id: `ashby:${slug}:${j.id}`,
        title: j.title,
        company: name,
        location,
        workMode: j.isRemote || wp === 'remote' ? 'remote' : wp === 'hybrid' ? 'hybrid' : detectMode(location, 'onsite'),
        url: j.jobUrl,
        description: j.descriptionPlain || htmlToText(j.descriptionHtml),
        tags: [j.department, j.team].filter(Boolean),
        postedAt: toISO(j.publishedAt),
        salary: j.compensation?.compensationTierSummary || '',
        jobType: j.employmentType || '',
      };
    });
  },
  async workable({ slug, name }) {
    const d = await getJSON(`https://apply.workable.com/api/v1/widget/accounts/${slug}?details=true`);
    return (d.jobs || []).map((j) => {
      const location = [j.city, j.state, j.country].filter(Boolean).join(', ');
      return {
        id: `workable:${slug}:${j.shortcode}`,
        title: j.title,
        company: name || d.name,
        location,
        workMode: j.telecommuting ? 'remote' : detectMode(`${j.title} ${location}`, 'onsite'),
        url: j.url || j.application_url,
        description: htmlToText(j.description),
        tags: [j.department, j.function].filter(Boolean),
        postedAt: toISO(j.published_on || j.created_at),
        salary: '',
        jobType: j.employment_type || '',
      };
    });
  },
};

async function companies({ settings, onProgress }) {
  const list = settings.companies || [];
  const results = await Promise.allSettled(list.map((c) => cached(`${c.ats}:${c.slug}:${c.name}`, 20, () => ATS[c.ats](c))));
  const failed = list.filter((_, i) => results[i].status === 'rejected').map((c) => c.name);
  if (failed.length) onProgress?.(`Couldn't reach: ${failed.join(', ')}`);
  return results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
}

// ---------- Sources that need a free key ----------

async function adzuna({ keywords, location, days, settings }) {
  const { adzunaId, adzunaKey, adzunaCountry = 'gb' } = settings.keys;
  const params = new URLSearchParams({
    app_id: adzunaId, app_key: adzunaKey, results_per_page: '50', what_or: keywords.join(' '),
  });
  if (location) params.set('where', location);
  if (days) params.set('max_days_old', String(days));
  const pages = await Promise.allSettled(
    [1, 2].map((p) => getJSON(`https://api.adzuna.com/v1/api/jobs/${adzunaCountry}/search/${p}?${params}`)),
  );
  if (pages.every((p) => p.status === 'rejected')) throw pages[0].reason;
  const jobs = pages.flatMap((p) => (p.status === 'fulfilled' ? p.value.results || [] : []));
  return jobs.map((j) => ({
    id: `adzuna:${j.id}`,
    title: htmlToText(j.title),
    company: j.company?.display_name || '',
    location: j.location?.display_name || '',
    workMode: detectMode(`${j.title} ${j.description}`, 'onsite'),
    url: j.redirect_url,
    description: htmlToText(j.description),
    tags: [j.category?.label].filter(Boolean),
    postedAt: toISO(j.created),
    salary: money(j.salary_min, j.salary_max, '', 'yearly'),
    jobType: [j.contract_time, j.contract_type].filter(Boolean).join(', ').replace(/_/g, ' '),
  }));
}

async function jooble({ keywords, location, region, settings }) {
  const pages = await Promise.allSettled([1, 2].map((page) => getJSON(`https://jooble.org/api/${settings.keys.jooble}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ keywords: keywords.join(', '), location: location || region || '', page: String(page) }),
  })));
  if (pages.every((p) => p.status === 'rejected')) throw pages[0].reason;
  const jobs = pages.flatMap((p) => (p.status === 'fulfilled' ? p.value.jobs || [] : []));
  return jobs.map((j) => ({
    id: `jooble:${j.id}`,
    title: htmlToText(j.title),
    company: j.company || '',
    location: j.location || '',
    workMode: detectMode(`${j.title} ${j.location} ${j.type}`, 'onsite'),
    url: j.link,
    description: htmlToText(j.snippet),
    tags: [j.source].filter(Boolean),
    postedAt: toISO(j.updated),
    salary: j.salary || '',
    jobType: j.type || '',
  }));
}

// ---------- JSearch: LinkedIn, Indeed, Glassdoor… via Google for Jobs (free RapidAPI key) ----------
// Free plan ≈ 200 requests/month, so each search makes at most 2 requests and results are cached.

const regionName = (() => {
  try { const d = new Intl.DisplayNames(['en'], { type: 'region' }); return (c) => (c ? d.of(String(c).toUpperCase()) || c : ''); }
  catch { return (c) => c || ''; }
})();

// "Pakistan" / "UK" / "Lahore, Pakistan" → ISO code JSearch understands (it defaults to the US otherwise).
const COUNTRY_CODES = (() => {
  const map = { uk: 'gb', 'great britain': 'gb', england: 'gb', usa: 'us', america: 'us', uae: 'ae', ksa: 'sa' };
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (const a of A) for (const b of A) {
    const name = regionName(a + b);
    if (name && name !== a + b) map[name.toLowerCase()] ??= (a + b).toLowerCase();
  }
  return map;
})();
const PK_CITIES = /\b(lahore|karachi|islamabad|rawalpindi|faisalabad|multan|peshawar)\b/i;
function countryCode(place = '') {
  const parts = String(place).toLowerCase().split(',').map((x) => x.trim()).reverse();
  for (const p of parts) if (COUNTRY_CODES[p]) return COUNTRY_CODES[p];
  if (PK_CITIES.test(place)) return 'pk';
  return null;
}

// Remaining requests + reset date, saved in data/ so they survive restarts.
const USAGE_FILE = path.join(DATA_DIR, 'jsearch-usage.json');
export const jsearchUsage = { remaining: null, limit: null, resetAt: null, updatedAt: null, lastError: null };
try { Object.assign(jsearchUsage, JSON.parse(fs.readFileSync(USAGE_FILE, 'utf8')), { lastError: null }); } catch { /* first run */ }
function saveUsage() {
  try { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(USAGE_FILE, JSON.stringify(jsearchUsage, null, 2)); } catch { /* not critical */ }
}

const JSEARCH_DATE = { 1: 'today', 3: '3days', 7: 'week', 14: 'month', 30: 'month' };

async function jsearchQuery(params, key) {
  const url = `https://jsearch.p.rapidapi.com/search-v2?${new URLSearchParams(params)}`;
  const res = await fetch(url, {
    headers: { 'X-RapidAPI-Key': key, 'X-RapidAPI-Host': 'jsearch.p.rapidapi.com', 'User-Agent': UA },
    signal: AbortSignal.timeout(30000),
  });
  const remaining = res.headers.get('x-ratelimit-requests-remaining');
  const limit = res.headers.get('x-ratelimit-requests-limit');
  const resetSec = Number(res.headers.get('x-ratelimit-requests-reset'));
  if (remaining != null) {
    // Two requests run in parallel per search; keep the lower count so a late reply can't overwrite it.
    const recent = jsearchUsage.updatedAt && Date.now() - new Date(jsearchUsage.updatedAt) < 15000;
    Object.assign(jsearchUsage, {
      remaining: recent && jsearchUsage.remaining != null ? Math.min(jsearchUsage.remaining, Number(remaining)) : Number(remaining),
      limit: Number(limit) || null,
      resetAt: resetSec > 0 ? new Date(Date.now() + resetSec * 1000).toISOString() : jsearchUsage.resetAt,
      updatedAt: new Date().toISOString(),
    });
    saveUsage();
  }
  if (res.status === 401 || res.status === 403) throw new Error('JSearch key rejected. Check it in Settings, and that you subscribed to JSearch on RapidAPI.');
  if (res.status === 429) throw new Error('JSearch free limit reached for now.');
  if (!res.ok) throw new Error(`JSearch HTTP ${res.status}`);
  jsearchUsage.lastError = null;
  return res.json();
}

export function normalizeJSearch(j) {
  const country = regionName(j.job_country);
  let location = j.job_location || [j.job_city, j.job_state].filter(Boolean).join(', ');
  if (country && !location.toLowerCase().includes(country.toLowerCase())) location = [location, country].filter(Boolean).join(', ');
  const publisher = j.job_publisher || 'Google Jobs';
  const highlights = Object.entries(j.job_highlights || {})
    .map(([k, list]) => `${k}\n${(list || []).map((x) => `• ${x}`).join('\n')}`).join('\n\n');
  return {
    id: `jsearch:${j.job_id}`,
    title: j.job_title,
    company: j.employer_name || '',
    location: j.job_is_remote && !location ? 'Remote' : location,
    workMode: j.job_is_remote ? 'remote' : detectMode(`${j.job_title} ${location}`, 'onsite'),
    url: j.job_apply_link || j.job_google_link,
    description: [j.job_description, highlights].filter(Boolean).join('\n\n'),
    tags: [publisher, j.job_employment_type].filter(Boolean).map((t) => String(t).replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase())),
    postedAt: toISO(j.job_posted_at_datetime_utc || j.job_posted_at_timestamp),
    salary: j.job_salary_string || money(j.job_min_salary, j.job_max_salary, j.job_salary_currency || '', (j.job_salary_period || '').toLowerCase()),
    jobType: String(j.job_employment_type || '').replace(/_/g, ' ').toLowerCase(),
    sourceName: `${publisher} (JSearch)`,
  };
}

async function jsearch({ keywords, location, region, days, settings, mode }) {
  const key = settings.keys.jsearch;
  const what = keywords.slice(0, 4).join(' ');
  const base = { page: '1', num_pages: '1' };
  if (JSEARCH_DATE[days]) base.date_posted = JSEARCH_DATE[days];

  // One query for the place you asked for (or your first country), one for remote — at most 2 requests.
  const place = location || region || '';
  const cc = countryCode(place) || countryCode(region);
  const queries = [];
  if (mode !== 'remote') queries.push({ ...base, query: place ? `${what} in ${place}` : what, ...(cc && { country: cc }) });
  if (mode === 'remote' || mode === 'any') queries.push({ ...base, query: `${what} remote`, work_from_home: 'true', ...(cc && { country: cc }) });

  const results = await Promise.allSettled(queries.map((q) =>
    cached(`jsearch:${JSON.stringify(q)}`, 120, () => jsearchQuery(q, key))));
  const failed = results.filter((r) => r.status === 'rejected');
  if (failed.length === results.length) { jsearchUsage.lastError = failed[0].reason.message; throw failed[0].reason; }
  const list = (v) => (Array.isArray(v?.data) ? v.data : v?.data?.jobs || []);
  return results.flatMap((r) => (r.status === 'fulfilled' ? list(r.value) : [])).map(normalizeJSearch);
}

export const SOURCES = [
  { key: 'companies', name: 'Company career pages', group: 'Companies', home: 'https://www.greenhouse.com', modes: ['remote', 'hybrid', 'onsite'], run: companies, note: 'Motive, Careem, Educative, GitLab and more' },
  { key: 'remotive', name: 'Remotive', group: 'Remote boards', home: 'https://remotive.com', modes: ['remote'], run: remotive },
  { key: 'remoteok', name: 'Remote OK', group: 'Remote boards', home: 'https://remoteok.com', modes: ['remote'], run: remoteok },
  { key: 'jobicy', name: 'Jobicy', group: 'Remote boards', home: 'https://jobicy.com', modes: ['remote'], run: jobicy },
  { key: 'himalayas', name: 'Himalayas', group: 'Remote boards', home: 'https://himalayas.app', modes: ['remote'], run: himalayas },
  { key: 'arbeitnow', name: 'Arbeitnow', group: 'Global boards', home: 'https://www.arbeitnow.com', modes: ['remote', 'hybrid', 'onsite'], run: arbeitnow, note: 'Mostly Europe' },
  { key: 'hackernews', name: 'HN Who is Hiring', group: 'Global boards', home: 'https://news.ycombinator.com', modes: ['remote', 'hybrid', 'onsite'], run: hackernews, note: 'Monthly startup thread' },
  {
    key: 'adzuna', name: 'Adzuna', group: 'Needs a free key', home: 'https://developer.adzuna.com', modes: ['remote', 'hybrid', 'onsite'], run: adzuna,
    needsKey: true, enabled: (s) => Boolean(s.keys.adzunaId && s.keys.adzunaKey),
  },
  {
    key: 'jsearch', name: 'LinkedIn · Indeed · Glassdoor', group: 'Needs a free key', home: 'https://rapidapi.com/letscrape-6bRBa3QguO5/api/jsearch', modes: ['remote', 'hybrid', 'onsite'], run: jsearch,
    needsKey: true, enabled: (s) => Boolean(s.keys.jsearch), note: 'Via JSearch (Google for Jobs), ~2 of your monthly requests per search',
  },
  {
    key: 'jooble', name: 'Jooble', group: 'Needs a free key', home: 'https://jooble.org/api/about', modes: ['remote', 'hybrid', 'onsite'], run: jooble,
    needsKey: true, enabled: (s) => Boolean(s.keys.jooble), note: 'Covers Pakistan',
  },
];
