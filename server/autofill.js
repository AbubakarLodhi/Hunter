// Auto-fill a job application in a real Chrome window — and STOP before Submit.
//
// 1. Open the application page (Greenhouse, Lever, Ashby, Workable, or any simple form).
// 2. Read every field and its label.
// 3. Ask Claude which of your real details/answers go where (never invents facts).
// 4. Fill text, dropdowns, radios, checkboxes; upload your tailored CV + cover letter.
// 5. Highlight what still needs you, show a banner, and leave Submit to you.
// 6. Watch for the "thank you" page and mark the job as Applied.

import { chromium } from 'playwright-core';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR, ROOT, CV_DIR } from './paths.js';
import { findCv, compile, tools, runClaude } from './tailor.js';
import { getSettings, getTracker, updateTracker } from './store.js';

let context = null;
let running = false;

async function getBrowser() {
  if (context) {
    try { context.pages(); return context; } catch { context = null; }
  }
  context = await chromium.launchPersistentContext(path.join(DATA_DIR, 'browser-profile'), {
    channel: 'chrome', headless: false, viewport: null, args: ['--start-maximized'],
  });
  context.on('close', () => { context = null; });
  return context;
}

// ---------- where to apply ----------
export function applyUrl(job) {
  const id = String(job.id || '');
  if (id.startsWith('greenhouse:')) {
    const [, slug, jobId] = id.split(':');
    return `https://job-boards.greenhouse.io/${slug}/jobs/${jobId}`;
  }
  const u = String(job.url || '');
  if (/jobs\.lever\.co\/[^/]+\/[\w-]+\/?$/.test(u)) return u.replace(/\/?$/, '/apply');
  if (/jobs\.ashbyhq\.com\/[^/]+\/[\w-]+\/?$/.test(u)) return u.replace(/\/?$/, '/application');
  if (/apply\.workable\.com\/[^/]+\/j\/\w+\/?$/.test(u)) return u.replace(/\/?$/, '/apply/');
  return u;
}

function atsName(url) {
  if (/greenhouse/.test(url)) return 'Greenhouse';
  if (/lever\.co/.test(url)) return 'Lever';
  if (/ashbyhq/.test(url)) return 'Ashby';
  if (/workable/.test(url)) return 'Workable';
  if (/linkedin\.com/.test(url)) return 'LinkedIn';
  if (/indeed\./.test(url)) return 'Indeed';
  return 'company site';
}

// ---------- files to upload ----------
const fromUrlPath = (p) => (p ? path.join(ROOT, decodeURI(String(p).split('?')[0])) : null);

async function exists(p) { try { await fs.access(p); return true; } catch { return false; } }

/** A PDF of your original CV (compiled once and reused) for jobs without a tailored one. */
async function originalCvPdf() {
  const cv = await findCv();
  if (!cv) return null;
  const dir = path.join(DATA_DIR, 'cv-build');
  const pdf = path.join(dir, cv.file.replace(/\.tex$/, '.pdf'));
  const [srcStat, pdfStat] = await Promise.all([fs.stat(cv.path), fs.stat(pdf).catch(() => null)]);
  if (pdfStat && pdfStat.mtimeMs > srcStat.mtimeMs) return pdf;
  const t = tools();
  if (!t.latex) return null;
  await fs.rm(dir, { recursive: true, force: true });
  await fs.cp(CV_DIR, dir, { recursive: true });
  const c = await compile(dir, cv.file, t.latex);
  return c.ok ? pdf : null;
}

async function filesFor(entry, profile) {
  const name = [profile.firstName, profile.lastName].filter(Boolean).join(' ') || 'Applicant';
  const files = {};
  const cvPath = (entry?.cv?.pdf && fromUrlPath(entry.cv.pdf)) || await originalCvPdf();
  if (cvPath && await exists(cvPath)) {
    files.cv = { name: `${name} - CV.pdf`, mimeType: 'application/pdf', buffer: await fs.readFile(cvPath) };
  }
  const coverPath = fromUrlPath(entry?.kit?.coverPdf);
  if (coverPath && await exists(coverPath)) {
    files.cover = { name: `${name} - Cover Letter.pdf`, mimeType: 'application/pdf', buffer: await fs.readFile(coverPath) };
  }
  return files;
}

// ---------- reading the form (runs inside the page) ----------
function scanForm() {
  const text = (el) => (el?.innerText || el?.textContent || '').replace(/\s+/g, ' ').trim();
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
  };
  const ownLabel = (el) => {
    if (el.id) {
      const l = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (l && text(l)) return text(l);
    }
    if (el.getAttribute('aria-label')) return el.getAttribute('aria-label');
    const by = el.getAttribute('aria-labelledby');
    if (by) return by.split(/\s+/).map((id) => text(document.getElementById(id))).join(' ').trim();
    const wrap = el.closest('label');
    if (wrap) return text(wrap);
    return '';
  };
  // The question text for a field/group: nearest label/legend/heading above it that isn't one of its options.
  const questionFor = (els) => {
    let p = els[0].parentElement;
    for (let i = 0; i < 7 && p; i++, p = p.parentElement) {
      if (!els.every((e) => p.contains(e))) continue;
      const fs = p.closest('fieldset');
      if (fs && fs.querySelector('legend')) return text(fs.querySelector('legend'));
      const cand = [...p.querySelectorAll('label, legend, h3, h4, [class*="label"], [class*="question"], [class*="Label"]')]
        .find((n) => !els.some((e) => n.contains(e) || e.closest('label') === n) && text(n).length > 1);
      if (cand) return text(cand);
    }
    return '';
  };

  const out = [];
  const seen = new Set();
  let n = 0;
  for (const el of document.querySelectorAll('input, textarea, select')) {
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute('type') || (tag === 'input' ? 'text' : tag)).toLowerCase();
    if (['hidden', 'submit', 'button', 'reset', 'image', 'search'].includes(type)) continue;
    if (el.disabled || el.readOnly) continue;
    // Skip hidden helper inputs that custom dropdowns use for validation (e.g. Greenhouse/react-select).
    if (type !== 'file' && (el.getAttribute('aria-hidden') === 'true' || (el.tabIndex === -1 && !(type === 'radio' || type === 'checkbox')))) continue;
    if (type !== 'file' && !visible(el) && !(type === 'radio' || type === 'checkbox')) continue;

    if (type === 'radio' || type === 'checkbox') {
      const key = `${type}:${el.name || el.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const group = el.name ? [...document.querySelectorAll(`input[type="${type}"][name="${CSS.escape(el.name)}"]`)] : [el];
      if (!group.some(visible) && !group.some((g) => visible(g.closest('label') || g.parentElement))) continue;
      const id = `h${n++}`;
      group.forEach((g, i) => g.setAttribute('data-hunter', `${id}.${i}`));
      const q = questionFor(group);
      const options = group.map((g) => { const l = ownLabel(g); return l && l !== 'on' ? l : (group.length === 1 ? (q || 'Yes') : g.value); });
      out.push({
        id, kind: type, label: group.length > 1 ? q : (q || ownLabel(el)),
        options, required: group.some((g) => g.required), checked: group.map((g) => g.checked),
      });
      continue;
    }

    const id = `h${n++}`;
    el.setAttribute('data-hunter', id);
    out.push({
      id,
      kind: tag === 'select' ? 'select' : tag === 'textarea' ? 'textarea' : type,
      // Upload buttons are often just labelled "Attach"; the section title ("Resume/CV") says what they are.
      label: type === 'file'
        ? [questionFor([el]), ownLabel(el), el.name, el.id].filter(Boolean).join(' · ')
        : ownLabel(el) || questionFor([el]) || el.placeholder || el.name || '',
      placeholder: el.placeholder || undefined,
      required: el.required || el.getAttribute('aria-required') === 'true',
      options: tag === 'select' ? [...el.options].map((o) => o.text.trim()).filter(Boolean).slice(0, 80) : undefined,
      combobox: el.getAttribute('role') === 'combobox' || el.getAttribute('aria-autocomplete') === 'list' || undefined,
      filled: type === 'file' ? el.files?.length > 0 : Boolean(el.value),
      accept: el.accept || undefined,
    });
  }
  return out;
}

async function scanAll(page) {
  const fields = [];
  const frames = page.frames();
  for (let i = 0; i < frames.length; i++) {
    try {
      const list = await frames[i].evaluate(scanForm);
      list.forEach((f) => fields.push({ ...f, frame: i, key: `f${i}_${f.id}` }));
    } catch { /* cross-origin frame that can't be read */ }
  }
  return fields;
}

// ---------- deciding answers ----------
function cvBody(tex = '') {
  const i = tex.indexOf('\\begin{document}');
  return (i >= 0 ? tex.slice(i) : tex).slice(0, 8000);
}

function buildPrompt({ job, profile, kit, cvText, fields, files }) {
  const slim = fields.filter((f) => !f.filled).map((f) => ({
    key: f.key, kind: f.combobox ? 'combobox' : f.kind, label: f.label.slice(0, 200),
    ...(f.placeholder && { placeholder: f.placeholder.slice(0, 80) }),
    ...(f.options && { options: f.options.map((o) => String(o).slice(0, 80)) }),
    ...(f.required && { required: true }),
  }));
  return `You fill in a job application form for the candidate below. Use ONLY the facts given here. Never invent anything.

RULES
- Contact/profile fields come from PROFILE. If PROFILE lacks the answer (e.g. salary, notice period, visa), put the field in "needsYou" — never guess.
- File inputs: resume/CV → {"key":..., "file":"cv"}. Cover letter upload → {"key":..., "file":"cover"} (only if available: ${files.cover ? 'yes' : 'no'}). CV available: ${files.cv ? 'yes' : 'no'}.
- A cover-letter textarea → paste COVER LETTER exactly.
- Free-text questions → short, honest first-person answers based on the CV and READY ANSWERS (2-5 sentences). For "how did you hear about us" use "Job board".
- Dropdown / radio / checkbox → choose from its exact option texts. Return {"key":..., "choose":["Option text"]}.
- Combobox (type-to-search) → {"key":..., "value":"text to type"}.
- Demographic / EEO / diversity questions (gender, race, veteran, disability, sexual orientation) → choose the "decline / prefer not to say / I don't wish to answer" option if present; otherwise skip.
- NEVER tick boxes that accept terms, privacy policies, data processing, marketing or "I certify" statements. Put them in "needsYou" with why "Please read and tick this yourself".
- Skip optional fields you have no good answer for.
- Skip any "Autofill from resume" / "parse resume" upload; only use the real Resume/CV upload field.
- Full-name fields get first + last name. Location fields get "City, Country".

Return ONLY JSON:
{"fills":[{"key":"f0_h1","value":"..."} | {"key":"f0_h2","choose":["Yes"]} | {"key":"f0_h3","file":"cv"}],
 "needsYou":[{"key":"f0_h9","why":"short reason"}]}

JOB: ${job.title} at ${job.company} (${job.location || ''})

PROFILE:
${JSON.stringify(profile, null, 1)}

COVER LETTER:
${kit?.coverLetter || '(none — leave cover letter text fields for the candidate)'}

READY ANSWERS:
${(kit?.answers || []).map((a) => `Q: ${a.question}\nA: ${a.answer}`).join('\n\n') || '(none)'}

CV (LaTeX):
${cvBody(cvText)}

FORM FIELDS:
${JSON.stringify(slim)}`;
}

function parseJson(text) {
  const s = text.indexOf('{');
  const e = text.lastIndexOf('}');
  if (s < 0 || e < s) throw new Error('Could not understand the form answers. Try again.');
  return JSON.parse(text.slice(s, e + 1));
}

// ---------- filling ----------
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
function pickOption(options, wanted) {
  const w = norm(wanted);
  let i = options.findIndex((o) => norm(o) === w);
  if (i < 0) i = options.findIndex((o) => norm(o).startsWith(w) || w.startsWith(norm(o)));
  if (i < 0) i = options.findIndex((o) => norm(o).includes(w) || (norm(o) && w.includes(norm(o))));
  return i;
}

async function fillField(page, f, fill, files) {
  const frame = page.frames()[f.frame];
  const loc = (sel) => frame.locator(sel).first();

  if (fill.file) {
    const file = files[fill.file];
    if (!file) return false;
    await loc(`[data-hunter="${f.id}"]`).setInputFiles(file);
    return true;
  }
  if (f.kind === 'radio' || f.kind === 'checkbox') {
    let any = false;
    for (const want of [].concat(fill.choose || fill.value || [])) {
      const i = pickOption(f.options, want);
      if (i < 0) continue;
      const box = loc(`[data-hunter="${f.id}.${i}"]`);
      try { await box.check({ force: true, timeout: 3000 }); } catch { await box.click({ force: true, timeout: 3000 }); }
      any = true;
    }
    return any;
  }
  const el = loc(`[data-hunter="${f.id}"]`);
  if (f.kind === 'select') {
    const i = pickOption(f.options, [].concat(fill.choose || fill.value)[0]);
    if (i < 0) return false;
    await el.selectOption({ label: f.options[i] }, { timeout: 3000 });
    return true;
  }
  const value = String([].concat(fill.value ?? fill.choose ?? '')[0] ?? '');
  if (!value) return false;
  if (f.combobox) {
    await el.click({ timeout: 3000 });
    await el.fill(value, { timeout: 3000 });
    await page.waitForTimeout(800);
    await el.press('Enter');
    return true;
  }
  await el.fill(value, { timeout: 4000 });
  return true;
}

// Yellow outline on fields that need you + a banner that says Submit is yours.
async function markPage(page, needKeys, filled) {
  const byFrame = {};
  for (const k of needKeys) {
    const [fr, id] = k.split('_');
    (byFrame[fr.slice(1)] ||= []).push(id);
  }
  const frames = page.frames();
  for (const [fi, ids] of Object.entries(byFrame)) {
    await frames[Number(fi)]?.evaluate((list) => {
      for (const id of list) {
        document.querySelectorAll(`[data-hunter="${id}"], [data-hunter^="${id}."]`).forEach((el) => {
          const box = el.closest('fieldset, .field, [class*="question"], [class*="Field"], div') || el;
          box.style.outline = '3px solid #f5c542';
          box.style.outlineOffset = '4px';
          box.style.borderRadius = '6px';
        });
      }
    }, ids).catch(() => {});
  }
  await page.evaluate(({ filled, need }) => {
    document.getElementById('hunter-banner')?.remove();
    const b = document.createElement('div');
    b.id = 'hunter-banner';
    b.innerHTML = `<b>🤖 Hunter filled ${filled} field${filled === 1 ? '' : 's'}.</b> ${need ? `<span style="background:#f5c542;color:#1a120e;padding:1px 6px;border-radius:5px">${need} yellow field${need === 1 ? '' : 's'}</span> need you. ` : ''}Review everything, then click <b>Submit</b> yourself.`;
    Object.assign(b.style, {
      position: 'fixed', top: '12px', left: '50%', transform: 'translateX(-50%)', zIndex: 2147483647,
      background: '#1c1b19', color: '#f3f1ea', font: '14px/1.4 -apple-system, sans-serif', padding: '10px 16px',
      borderRadius: '12px', boxShadow: '0 10px 30px rgba(0,0,0,.35)', border: '2px solid #d97757', maxWidth: '90vw',
    });
    const x = document.createElement('button');
    x.textContent = '×';
    Object.assign(x.style, { marginLeft: '12px', background: 'none', border: 0, color: '#f3f1ea', fontSize: '18px', cursor: 'pointer' });
    x.onclick = () => b.remove();
    b.append(x);
    document.body.append(b);
  }, { filled, need: needKeys.length }).catch(() => {});
}

// Watch for a confirmation page after YOU click Submit, then mark the job Applied.
const DONE_TEXT = /thank you for (applying|your application|your interest)|application (has been |was )?(received|submitted|sent)|we('ve| have) received your application|successfully (applied|submitted)/i;
function watchForSubmission(page, job) {
  const started = Date.now();
  const timer = setInterval(async () => {
    if (page.isClosed() || Date.now() - started > 45 * 60000) return clearInterval(timer);
    try {
      for (const frame of page.frames()) {
        const body = await frame.evaluate(() => document.body?.innerText?.slice(0, 5000) || '').catch(() => '');
        if (DONE_TEXT.test(body)) {
          clearInterval(timer);
          const entry = (await getTracker())[job.id];
          if (!entry || entry.status === 'saved') await updateTracker(job.id, { job, status: 'applied' });
          return;
        }
      }
    } catch { /* page navigating */ }
  }, 3000);
}

// ---------- main ----------
export async function autofill(job, onEvent = () => {}) {
  if (running) throw new Error('Hunter is already filling an application. Finish that one first.');
  running = true;
  try {
    const settings = await getSettings();
    const profile = settings.profile || {};
    if (!profile.email || !profile.firstName) {
      throw new Error('Add your details first: Settings → Your application details (name, email, phone…).');
    }
    const url = applyUrl(job);
    if (/linkedin\.com|indeed\./i.test(url)) {
      throw new Error('LinkedIn and Indeed don’t allow automated applying. Use the apply kit and apply there yourself.');
    }

    const entry = (await getTracker())[job.id];
    const files = await filesFor(entry, profile);
    const cv = await findCv();

    onEvent('status', { message: `Opening the ${atsName(url)} application…` });
    const ctx = await getBrowser();
    const page = await ctx.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {});
    await page.bringToFront();

    onEvent('status', { message: 'Reading the form…', phase: 'read' });
    let fields = await scanAll(page);
    if (fields.filter((f) => f.kind !== 'checkbox').length < 3) {
      // Many job pages need an "Apply" click before the form appears.
      const btn = page.locator('a, button').filter({ hasText: /^\s*(apply( now| for this job| to this job)?|i'?m interested)\s*$/i }).first();
      if (await btn.count()) {
        await btn.click({ timeout: 5000 }).catch(() => {});
        await page.waitForLoadState('domcontentloaded').catch(() => {});
        await page.waitForTimeout(2500);
        fields = await scanAll(page);
      }
    }
    const usable = fields.filter((f) => !f.filled);
    if (usable.length < 2) {
      return { url, ats: atsName(url), filled: 0, needsYou: [], note: 'I couldn’t find an application form on this page. It may need an account or another click. I left it open for you.' };
    }

    onEvent('status', { message: `Found ${usable.length} fields. Choosing your answers…`, phase: 'think' });
    const plan = parseJson(await runClaude(buildPrompt({ job, profile, kit: entry?.kit, cvText: cv?.text || '', fields, files }), ROOT, 'sonnet'));

    onEvent('status', { message: 'Filling in the form…', phase: 'fill' });
    const byKey = Object.fromEntries(fields.map((f) => [f.key, f]));
    let filled = 0;
    const failed = [];
    for (const fill of plan.fills || []) {
      const f = byKey[fill.key];
      if (!f) continue;
      try {
        if (await fillField(page, f, fill, files)) filled++;
        else failed.push(f.key);
      } catch {
        failed.push(f.key);
      }
      await page.waitForTimeout(120);
    }

    const answered = new Set((plan.fills || []).map((x) => x.key));
    const needs = [
      ...(plan.needsYou || []).filter((n) => byKey[n.key]),
      ...failed.map((key) => ({ key, why: 'I couldn’t fill this one' })),
      ...usable.filter((f) => f.required && !answered.has(f.key) && !(plan.needsYou || []).some((n) => n.key === f.key))
        .map((f) => ({ key: f.key, why: 'Required' })),
    ];
    const uniqueNeeds = [...new Map(needs.map((n) => [n.key, n])).values()];
    await markPage(page, uniqueNeeds.map((n) => n.key), filled);
    watchForSubmission(page, job);

    return {
      url, ats: atsName(url), filled,
      uploaded: Object.keys(files).filter((k) => (plan.fills || []).some((x) => x.file === k)),
      needsYou: uniqueNeeds.map((n) => ({ label: byKey[n.key]?.label?.slice(0, 120) || 'Field', why: n.why })),
    };
  } finally {
    running = false;
  }
}
