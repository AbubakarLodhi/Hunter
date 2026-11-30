// Tiny JSON-file storage for settings and the application tracker (kept in ./data, git-ignored).

import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR } from './paths.js';

const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const TRACKER_FILE = path.join(DATA_DIR, 'tracker.json');

export const DEFAULT_COMPANIES = [
  // Companies hiring in Pakistan
  { ats: 'greenhouse', slug: 'gomotive', name: 'Motive' },
  { ats: 'greenhouse', slug: 'careem', name: 'Careem' },
  { ats: 'lever', slug: 'educative', name: 'Educative' },
  { ats: 'ashby', slug: 'tajir', name: 'Tajir' },
  // Remote-first companies
  { ats: 'greenhouse', slug: 'gitlab', name: 'GitLab' },
  { ats: 'greenhouse', slug: 'vercel', name: 'Vercel' },
  { ats: 'greenhouse', slug: 'canonical', name: 'Canonical' },
  { ats: 'greenhouse', slug: 'turing', name: 'Turing' },
  { ats: 'ashby', slug: 'supabase', name: 'Supabase' },
  { ats: 'ashby', slug: 'posthog', name: 'PostHog' },
  { ats: 'ashby', slug: 'zapier', name: 'Zapier' },
  { ats: 'ashby', slug: 'clickup', name: 'ClickUp' },
  { ats: 'lever', slug: 'toptal', name: 'Toptal' },
];

export const DEFAULT_COUNTRIES = [
  'Pakistan', 'United Kingdom', 'United States', 'Germany', 'Canada',
  'United Arab Emirates', 'Saudi Arabia', 'Netherlands', 'Ireland', 'Australia',
];

export const PROFILE_FIELDS = [
  'firstName', 'lastName', 'email', 'phone', 'city', 'country', 'linkedin', 'github', 'portfolio',
  'currentTitle', 'currentCompany', 'yearsExperience', 'expectedSalary', 'noticePeriod',
  'workAuthorization', 'relocate', 'extraNotes',
];

export const DEFAULT_SETTINGS = {
  model: '',
  chatModel: 'haiku',
  voice: 'Daniel',
  countries: DEFAULT_COUNTRIES,
  companies: DEFAULT_COMPANIES,
  keys: { adzunaId: '', adzunaKey: '', adzunaCountry: 'gb', jooble: '', jsearch: '', spotifyId: '', spotifySecret: '', youtube: '' },
  musicDefault: 'youtube',
  profile: {},
};

async function readJSON(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return structuredClone(fallback);
  }
}

async function writeJSON(file, data) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2));
  await fs.rename(tmp, file);
}

export async function getSettings() {
  const saved = await readJSON(SETTINGS_FILE, {});
  const s = {
    ...DEFAULT_SETTINGS,
    ...saved,
    keys: { ...DEFAULT_SETTINGS.keys, ...(saved.keys || {}) },
  };
  // .env values still work as a fallback.
  const env = process.env;
  s.keys.adzunaId ||= env.ADZUNA_APP_ID || '';
  s.keys.adzunaKey ||= env.ADZUNA_APP_KEY || '';
  s.keys.adzunaCountry ||= env.ADZUNA_COUNTRY || 'gb';
  s.keys.jooble ||= env.JOOBLE_KEY || '';
  s.keys.jsearch ||= env.JSEARCH_KEY || env.RAPIDAPI_KEY || '';
  s.model ||= env.HUNTER_MODEL || '';
  if (!Array.isArray(s.countries) || !s.countries.length) s.countries = [...DEFAULT_COUNTRIES];
  return s;
}

export async function saveSettings(next) {
  const clean = {
    model: String(next.model || ''),
    chatModel: String(next.chatModel ?? 'haiku'),
    musicDefault: next.musicDefault === 'spotify' ? 'spotify' : 'youtube',
    profile: Object.fromEntries(PROFILE_FIELDS.map((k) => [k, String(next.profile?.[k] ?? '').trim().slice(0, k === 'extraNotes' ? 2000 : 300)])),
    voice: String(next.voice ?? 'Daniel').replace(/[^\w ().-]/g, '').slice(0, 60),
    countries: [...new Set([].concat(next.countries || []).map((c) => String(c).trim().slice(0, 60)).filter(Boolean))].slice(0, 40),
    companies: (next.companies || [])
      .filter((c) => ['greenhouse', 'lever', 'ashby', 'workable'].includes(c.ats) && /^[\w.-]+$/.test(c.slug || ''))
      .map((c) => ({ ats: c.ats, slug: c.slug.trim(), name: String(c.name || c.slug).trim() })),
    keys: Object.fromEntries(Object.keys(DEFAULT_SETTINGS.keys).map((k) => [k, String(next.keys?.[k] || '').trim()])),
  };
  await writeJSON(SETTINGS_FILE, clean);
  return getSettings();
}

// ---------- tracker ----------

export const STATUSES = ['saved', 'applied', 'interview', 'offer', 'rejected'];

export const getTracker = () => readJSON(TRACKER_FILE, {});

export async function updateTracker(id, patch) {
  const all = await getTracker();
  const prev = all[id] || { status: 'saved', notes: '', addedAt: new Date().toISOString() };
  const next = { ...prev, ...patch, updatedAt: new Date().toISOString() };
  if (!STATUSES.includes(next.status)) next.status = prev.status;
  if (!next.job) throw new Error('Unknown job.');
  if (next.status === 'applied' && !prev.appliedAt) next.appliedAt = next.updatedAt;
  all[id] = next;
  await writeJSON(TRACKER_FILE, all);
  return next;
}

export async function removeFromTracker(id) {
  const all = await getTracker();
  delete all[id];
  await writeJSON(TRACKER_FILE, all);
}
