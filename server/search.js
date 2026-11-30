import { SOURCES } from './sources.js';

// Remote jobs with these location words are open to (almost) everyone.
const WORLDWIDE = /\b(worldwide|anywhere|global|international|all countries)\b/i;

// Typing a country also matches its main cities and the regions it belongs to.
const PLACES = {
  pakistan: { also: ['lahore', 'karachi', 'islamabad', 'rawalpindi', 'faisalabad', 'multan', 'peshawar'], regions: ['asia', 'apac', 'south asia'] },
  'united arab emirates': { also: ['uae', 'dubai', 'abu dhabi', 'sharjah'], regions: ['middle east', 'mena', 'emea'] },
  uae: { also: ['united arab emirates', 'dubai', 'abu dhabi', 'sharjah'], regions: ['middle east', 'mena', 'emea'] },
  'saudi arabia': { also: ['ksa', 'riyadh', 'jeddah'], regions: ['middle east', 'mena', 'emea'] },
  'united kingdom': { also: ['uk', 'london', 'manchester', 'england'], regions: ['europe', 'emea'] },
  uk: { also: ['united kingdom', 'london', 'manchester', 'england'], regions: ['europe', 'emea'] },
  germany: { also: ['berlin', 'munich', 'hamburg', 'deutschland'], regions: ['europe', 'emea', 'eu'] },
  'united states': { also: ['usa', 'us', 'new york', 'san francisco'], regions: ['americas', 'north america'] },
  usa: { also: ['united states', 'us', 'new york', 'san francisco'], regions: ['americas', 'north america'] },
  canada: { also: ['toronto', 'vancouver', 'montreal'], regions: ['americas', 'north america'] },
  netherlands: { also: ['amsterdam', 'rotterdam', 'the hague', 'utrecht', 'eindhoven'], regions: ['europe', 'emea', 'eu'] },
  ireland: { also: ['dublin', 'cork'], regions: ['europe', 'emea', 'eu'] },
  australia: { also: ['sydney', 'melbourne', 'brisbane', 'perth'], regions: ['apac', 'oceania'] },
  qatar: { also: ['doha'], regions: ['middle east', 'mena', 'emea'] },
};

// Some feeds send UTF-8 text that was decoded as Windows-1252 ("Weâ€™re"). Undo that when we spot it.
const CP1252 = { '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f };
const CONT = '[\\u0080-\\u00bf€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]';
const MOJIBAKE = new RegExp(`[\\u00c2-\\u00f4]${CONT}{1,3}`, 'g');
const utf8 = new TextDecoder('utf-8', { fatal: true });
function fixText(s) {
  if (!s) return s;
  // Repair each broken sequence on its own, so correct characters elsewhere are left alone.
  return s.replace(MOJIBAKE, (run) => {
    try {
      return utf8.decode(new Uint8Array([...run].map((ch) => {
        const c = ch.codePointAt(0);
        return c < 256 ? c : CP1252[ch];
      })));
    } catch {
      return run;
    }
  });
}

const splitList =(s = '') => String(s).split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
const wordRe = (k) => new RegExp(`(^|[^a-z0-9])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s?([^a-z0-9]|$)`, 'i');

function detectLevel(job) {
  const t = `${job.level || ''} ${job.title}`.toLowerCase();
  if (/\b(intern|internship|junior|jr\.?|entry|graduate|trainee|associate)\b/.test(t)) return 'junior';
  if (/\b(senior|sr\.?|lead|principal|staff|head|director|vp|chief|manager)\b/.test(t)) return 'senior';
  return 'mid';
}

function score(job, keyRes) {
  if (!keyRes.length) return 50;
  // Where the best keyword hit is (title > tags > description) sets the base;
  // how many of your keywords appear anywhere adds the rest.
  const tags = job.tags.join(' ');
  let best = 0, found = 0;
  for (const r of keyRes) {
    const hit = r.test(job.title) ? 3 : r.test(tags) ? 2 : r.test(job.description) ? 1 : 0;
    best = Math.max(best, hit);
    if (hit) found++;
  }
  const base = [0, 25, 40, 60][best];
  return Math.min(100, base + Math.round((40 * found) / keyRes.length));
}

// Accepts one place or a list of places (your target countries).
function locationMatcher(input) {
  const list = [].concat(input).map((x) => String(x).trim().toLowerCase()).filter(Boolean);
  if (!list.length) return () => true;
  const exact = [], regions = [];
  for (const q of list) {
    const place = PLACES[q] || { also: [], regions: [] };
    exact.push(...[q, ...place.also].map(wordRe));
    regions.push(...place.regions.map(wordRe));
  }
  return (job) => {
    const loc = job.location.toLowerCase();
    if (exact.some((r) => r.test(loc))) return true;
    if (job.workMode !== 'remote') return false;
    const bare = loc.replace(/[^a-z]+/g, ' ').trim();
    return !bare || bare === 'remote' || WORLDWIDE.test(loc) || regions.some((r) => r.test(loc));
  };
}

/**
 * filters: { keywords, exclude, workMode, location, days, level, sources[] }
 * onEvent(type, payload) streams progress to the UI so Hunter can narrate.
 */
export async function searchJobs(filters, settings, onEvent = () => {}) {
  const keywords = splitList(filters.keywords);
  const keyRes = keywords.map(wordRe);
  const exclude = splitList(filters.exclude);
  const days = Number(filters.days) || 0;
  const mode = filters.workMode || 'any';
  const level = filters.level || 'any';
  const wanted = filters.sources?.length ? new Set(filters.sources) : null;
  // "Only jobs open to me": with no location typed, keep jobs in (or open to) your target
  // countries, and hide remote jobs limited to other countries and on-site jobs elsewhere.
  const openToMe = filters.openToMe !== '0';
  const typed = (filters.location || '').trim();
  const where = typed ? [typed] : openToMe ? settings.countries || [] : [];
  const inLocation = locationMatcher(where);

  const active = SOURCES.filter((s) =>
    (!wanted || wanted.has(s.key)) &&
    (!s.enabled || s.enabled(settings)) &&
    (mode === 'any' || s.modes.includes(mode)));

  if (!active.length) {
    onEvent('status', { message: 'None of the selected job boards cover that work mode.' });
    return [];
  }

  onEvent('status', { message: `Checking ${active.length} job sources…` });

  const results = await Promise.all(active.map(async (src) => {
    onEvent('source', { key: src.key, name: src.name, state: 'running' });
    try {
      const jobs = await src.run({
        keywords, location: typed, region: where[0] || '', days, settings, mode,
        onProgress: (message) => onEvent('status', { message }),
      });
      onEvent('source', { key: src.key, name: src.name, state: 'done', count: jobs.length });
      return jobs.map((j) => ({ ...j, source: src.key, sourceName: j.sourceName || src.name }));
    } catch (err) {
      onEvent('source', { key: src.key, name: src.name, state: 'error', error: err.message });
      return [];
    }
  }));

  const all = results.flat();
  onEvent('status', { message: `Reading ${all.length} job posts…` });

  const cutoff = days ? Date.now() - days * 86400000 : 0;
  const seen = new Set();
  const jobs = [];

  for (const job of all) {
    if (!job.title || !job.url) continue;
    job.tags = (job.tags || []).filter(Boolean).map((t) => fixText(String(t)));
    job.title = fixText(job.title);
    job.company = fixText(job.company || '');
    job.description = fixText(job.description || '');
    job.location = fixText(job.location || '');
    const hay = `${job.title} ${job.tags.join(' ')} ${job.description}`;
    if (keyRes.length && !keyRes.some((r) => r.test(hay))) continue;
    if (exclude.some((k) => job.title.toLowerCase().includes(k))) continue;
    if (mode !== 'any' && job.workMode !== mode) continue;
    if (cutoff && job.postedAt && new Date(job.postedAt).getTime() < cutoff) continue;

    job.level = detectLevel(job);
    if (level !== 'any' && job.level !== level) continue;
    if (!inLocation(job)) continue;

    const key = `${job.company} ${job.title}`.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (seen.has(key)) continue;
    seen.add(key);

    job.score = score(job, keyRes);
    jobs.push(job);
  }

  jobs.sort((a, b) => b.score - a.score || (b.postedAt || '').localeCompare(a.postedAt || ''));
  return jobs.slice(0, 300);
}
