import { hunterSvg, setState } from '../mascot.js';
import { esc, icon, ago, avatar, MODE, STATUS, scoreClass, toast } from '../lib.js';
import { state, onChange, setJobStatus, untrack } from '../state.js';
import { tailorJob, showResult } from '../tailor.js';
import { openApplyKit } from '../applykit.js';
import { autofillJob } from '../autofill.js';

const root = document.getElementById('view-search');
const SAVED_FILTERS = 'hunter.filters.v2';
const QUICK = ['laravel, php', 'react, next.js', 'full stack developer', 'node.js, typescript'];

let jobs = [];
let selectedId = null;
let quickMode = 'all';
let textFilter = '';
let sortBy = 'score';
let searching = false;
let es = null;

export function renderSearch() {
  root.innerHTML = `
    <header class="page-head">
      <div><h1>Find jobs</h1><p class="muted">Hunter searches job boards and company career pages, then tailors your CV for the jobs you pick.</p></div>
    </header>

    <form class="searchbar card" id="searchForm" autocomplete="off">
      <div class="sb-main">
        <label class="sb-field grow">${icon('search')}<input name="keywords" placeholder="Role or skills — e.g. laravel, react developer" required /></label>
        <label class="sb-field loc">${icon('pin')}<input name="location" id="locInput" placeholder="Any of my countries" title="Leave empty to search all your countries, or type one place, e.g. Lahore, London, Berlin" /></label>
        <button class="btn primary lg" id="goBtn" type="submit">${icon('sparkles')}<span>Send Hunter</span></button>
      </div>
      <div class="sb-filters">
        <div class="seg" role="radiogroup" aria-label="Work mode">
          ${['any', 'remote', 'hybrid', 'onsite'].map((m) => `<label><input type="radio" name="workMode" value="${m}" ${m === 'any' ? 'checked' : ''}/><span>${m === 'any' ? 'Any mode' : MODE[m]}</span></label>`).join('')}
        </div>
        <label class="select">${icon('clock')}<select name="days">
          <option value="">Any time</option><option value="1">Past 24 hours</option><option value="3">Past 3 days</option>
          <option value="7">Past week</option><option value="14">Past 2 weeks</option><option value="30">Past month</option>
        </select>${icon('chevron')}</label>
        <label class="select">${icon('briefcase')}<select name="level">
          <option value="any">Any level</option><option value="junior">Junior / entry</option><option value="mid">Mid level</option><option value="senior">Senior / lead</option>
        </select>${icon('chevron')}</label>
        <label class="sb-field small">${icon('x')}<input name="exclude" placeholder="Exclude words, e.g. senior" /></label>
        <label class="toggle" title="Hide remote jobs limited to other countries and on-site jobs abroad">
          <input type="checkbox" name="openToMe" value="1" checked /><span class="switch"></span><span id="openToMeLabel">Only jobs open to me</span>
        </label>
        <div class="dropdown" id="srcDrop">
          <button type="button" class="select as-btn" id="srcBtn">${icon('layers')}<span>Sources</span><b id="srcCount"></b>${icon('chevron')}</button>
          <div class="menu" id="srcMenu" hidden></div>
        </div>
      </div>
    </form>

    <div class="stage card" id="stage" hidden>
      <div class="stage-row">
        <div class="track" id="track"><div class="walker" id="walker"><div class="hunter idle" id="hunter">${hunterSvg()}</div></div></div>
        <div class="stage-text">
          <div class="bubble" id="bubble"></div>
          <ul class="chips" id="chips"></ul>
        </div>
      </div>
      <div class="console-slot" id="consoleStage"></div>
    </div>

    <div class="hero" id="hero">
      <button class="hero-mascot" id="heroMascot" type="button" title="Wake Hunter up">
        <span class="ring"></span>
        <span class="hero-hunter hunter sleep" id="heroHunter">${hunterSvg({ props: false })}</span>
        <span class="zzz" aria-hidden="true"><i>z</i><i>z</i><i>Z</i></span>
      </button>
      <div class="bubble hero-bubble" id="heroBubble">Zzz… Say “Hey Hunter”, or type below to wake me up.</div>
      <div class="console-slot" id="consoleHome"></div>
      <p class="muted small">Or start a quick search:</p>
      <div class="quick-searches">${QUICK.map((q) => `<button class="pill-btn" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>
    </div>

    <div class="results" id="results" hidden>
      <div class="list-pane card">
        <div class="list-head">
          <div class="list-title"><b id="count">0</b> jobs</div>
          <div class="list-tools">
            <label class="mini-search">${icon('search')}<input id="textFilter" placeholder="Filter results" /></label>
            <label class="select sm"><select id="sortBy"><option value="score">Best match</option><option value="date">Newest</option></select>${icon('chevron')}</label>
          </div>
          <div class="tabs" id="modeTabs"></div>
        </div>
        <ul class="job-list" id="jobList"></ul>
      </div>
      <article class="detail-pane card" id="detail"></article>
    </div>`;

  wire();
  restoreFilters();
  updateLocHint();
  renderSources();
}

// ---------- mascot stage ----------
const $ = (id) => document.getElementById(id);

function say(text) { const b = $('bubble'); if (b) b.textContent = text; }

/** Put Hunter's words in whichever speech bubble is on screen. */
export function hunterSays(text) {
  if ($('hero') && !$('hero').hidden) $('heroBubble').textContent = text;
  else say(text);
}

function mood(kind) {
  const h = $('hunter');
  if (!h) return;
  setState(h, kind);
  const walker = $('walker');
  const walking = kind === 'searching';
  walker.classList.toggle('walking', walking);
  if (walking) walker.style.setProperty('--dist', `${Math.max(0, $('track').clientWidth - walker.clientWidth)}px`);
  if (kind === 'done') setTimeout(() => !searching && h.classList.contains('done') && setState(h, 'idle'), 1800);
}

export function stage(kind, text) {
  const s = $('stage');
  if (!s) return;
  s.hidden = false;
  s.classList.toggle('big', kind === 'searching' || kind === 'writing');
  $('hero').hidden = true;
  requestAnimationFrame(() => mood(kind));
  if (text) say(text);
}

// ---------- filters ----------
function wire() {
  const form = $('searchForm');
  form.addEventListener('submit', (e) => { e.preventDefault(); runSearch(); });
  form.addEventListener('change', () => { saveFilters(); updateLocHint(); });

  root.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => {
    form.keywords.value = b.dataset.q;
    runSearch();
  }));

  $('srcBtn').addEventListener('click', (e) => { e.stopPropagation(); $('srcMenu').hidden = !$('srcMenu').hidden; });
  document.addEventListener('click', (e) => { if (!e.target.closest('#srcDrop')) $('srcMenu').hidden = true; });
  $('srcMenu').addEventListener('change', () => { updateSrcCount(); saveFilters(); });

  $('textFilter').addEventListener('input', (e) => { textFilter = e.target.value.toLowerCase(); renderList(); });
  $('sortBy').addEventListener('change', (e) => { sortBy = e.target.value; renderList(); });
  $('modeTabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-mode]');
    if (b) { quickMode = b.dataset.mode; renderList(); }
  });
  $('jobList').addEventListener('click', (e) => {
    const li = e.target.closest('[data-id]');
    if (li) select(li.dataset.id);
  });
  $('jobList').addEventListener('keydown', (e) => {
    if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    const items = [...$('jobList').querySelectorAll('[data-id]')];
    const i = items.findIndex((x) => x.dataset.id === selectedId);
    const next = items[Math.max(0, Math.min(items.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
    if (next) { select(next.dataset.id); next.focus(); }
  });

  window.addEventListener('resize', () => { if ($('walker')?.classList.contains('walking')) mood('searching'); });
  onChange(() => { renderSources(); if (jobs.length) { renderList(); renderDetail(); } });
}

function renderSources() {
  const menu = $('srcMenu');
  if (!menu || !state.status) return;
  const countries = state.status.countries || [];
  if (countries.length) {
    $('openToMeLabel').textContent = `Only my countries (${countries.length})`;
    $('openToMeLabel').parentElement.title = `Shows jobs in, or remote jobs open to: ${countries.join(', ')}. Hides jobs limited to other countries. Edit the list in Settings.`;
  }
  const saved = JSON.parse(localStorage.getItem(SAVED_FILTERS) || '{}').sources;
  const groups = {};
  for (const s of state.status.sources) (groups[s.group] ||= []).push(s);
  menu.innerHTML = Object.entries(groups).map(([g, list]) => `
    <div class="menu-group"><div class="menu-label">${esc(g)}</div>
      ${list.map((s) => {
        const on = s.available && (!saved || saved.includes(s.key));
        return `<label class="check ${s.available ? '' : 'off'}">
          <input type="checkbox" name="sources" value="${s.key}" ${on ? 'checked' : ''} ${s.available ? '' : 'disabled'} />
          <span><b>${esc(s.name)}</b><small>${s.available ? esc(s.note || (s.modes.length > 1 ? 'Remote, hybrid & on-site' : 'Remote only')) : 'Add a free key in Settings'}</small></span>
        </label>`;
      }).join('')}
    </div>`).join('');
  updateSrcCount();
}

function updateLocHint() {
  const on = $('searchForm').openToMe.checked;
  $('locInput').placeholder = on ? 'Any of my countries' : 'Anywhere';
}

function updateSrcCount() {
  const n = $('srcMenu').querySelectorAll('input:checked').length;
  $('srcCount').textContent = n;
}

function saveFilters() {
  const fd = new FormData($('searchForm'));
  const data = Object.fromEntries([...fd.entries()].filter(([k]) => k !== 'sources'));
  data.sources = [...$('srcMenu').querySelectorAll('input:checked')].map((i) => i.value);
  data.openToMe = $('searchForm').openToMe.checked ? '1' : '0';
  localStorage.setItem(SAVED_FILTERS, JSON.stringify(data));
}

function restoreFilters() {
  const saved = JSON.parse(localStorage.getItem(SAVED_FILTERS) || 'null');
  if (!saved) { $('searchForm').days.value = '14'; return; }
  const form = $('searchForm');
  for (const [k, v] of Object.entries(saved)) {
    if (k === 'sources' || !form.elements[k]) continue;
    if (k === 'openToMe') { form.openToMe.checked = v !== '0'; continue; }
    if (form.elements[k] instanceof RadioNodeList) form.querySelectorAll(`[name="${k}"]`).forEach((r) => (r.checked = r.value === v));
    else form.elements[k].value = v;
  }
}

// ---------- search ----------
function runSearch() {
  if (searching) return;
  saveFilters();
  const fd = new FormData($('searchForm'));
  const params = new URLSearchParams();
  for (const k of ['keywords', 'exclude', 'workMode', 'location', 'days', 'level']) {
    const v = fd.get(k);
    if (v) params.set(k, v);
  }
  const sources = [...$('srcMenu').querySelectorAll('input:checked')].map((i) => i.value);
  if (!sources.length) return toast('Pick at least one source.', 'error');
  params.set('sources', sources.join(','));
  params.set('openToMe', $('searchForm').openToMe.checked ? '1' : '0');

  searching = true;
  $('goBtn').disabled = true;
  $('chips').innerHTML = '';
  $('results').hidden = true;
  stage('searching', `On it! Hunting for “${params.get('keywords')}”…`);

  es?.close();
  es = new EventSource(`/api/search?${params}`);
  const chip = {};
  es.addEventListener('status', (e) => say(JSON.parse(e.data).message));
  es.addEventListener('source', (e) => {
    const s = JSON.parse(e.data);
    if (!chip[s.key]) { chip[s.key] = document.createElement('li'); $('chips').append(chip[s.key]); }
    chip[s.key].className = s.state;
    chip[s.key].innerHTML = `${s.state === 'done' ? icon('check') : s.state === 'error' ? icon('alert') : '<span class="spin"></span>'}${esc(s.name)}${s.state === 'done' ? ` <b>${s.count}</b>` : ''}`;
    chip[s.key].title = s.error || '';
    if (s.state === 'running') say(`Sniffing around ${s.name}…`);
  });
  es.addEventListener('done', (e) => {
    es.close();
    finish();
    jobs = JSON.parse(e.data).jobs;
    quickMode = 'all';
    textFilter = '';
    $('textFilter').value = '';
    selectedId = jobs[0]?.id || null;
    $('stage').classList.remove('big');
    if (jobs.length) {
      say(`Found ${jobs.length} job${jobs.length === 1 ? '' : 's'}. Pick one and I'll tailor your CV for it.`);
      mood('done');
    } else {
      say('Nothing matched. Try fewer filters, a wider date range or other keywords.');
      mood('idle');
    }
    $('results').hidden = !jobs.length;
    renderList();
    renderDetail();
  });
  const fail = (msg) => { es.close(); finish(); $('stage').classList.remove('big'); say(msg); mood('error'); };
  es.addEventListener('fail', (e) => fail(`Something went wrong: ${JSON.parse(e.data).error}`));
  es.onerror = () => es.readyState !== EventSource.CLOSED && fail('Lost connection to the Hunter server. Is it still running?');
}

function finish() { searching = false; $('goBtn').disabled = false; }

// ---------- results list ----------
function visibleJobs() {
  let list = jobs;
  if (quickMode !== 'all') list = list.filter((j) => j.workMode === quickMode);
  if (textFilter) list = list.filter((j) => `${j.title} ${j.company} ${j.location}`.toLowerCase().includes(textFilter));
  return [...list].sort(sortBy === 'date'
    ? (a, b) => (b.postedAt || '').localeCompare(a.postedAt || '')
    : (a, b) => b.score - a.score || (b.postedAt || '').localeCompare(a.postedAt || ''));
}

function renderList() {
  const counts = { all: jobs.length, remote: 0, hybrid: 0, onsite: 0 };
  for (const j of jobs) counts[j.workMode]++;
  $('modeTabs').innerHTML = ['all', 'remote', 'hybrid', 'onsite'].map((m) =>
    `<button class="tab ${quickMode === m ? 'on' : ''}" data-mode="${m}" ${counts[m] || m === 'all' ? '' : 'disabled'}>${m === 'all' ? 'All' : MODE[m]} <span>${counts[m]}</span></button>`).join('');

  const list = visibleJobs();
  $('count').textContent = list.length;
  $('jobList').innerHTML = list.length ? list.map((j) => {
    const t = state.tracker[j.id];
    return `<li class="job-item ${j.id === selectedId ? 'on' : ''}" data-id="${esc(j.id)}" tabindex="0">
      ${avatar(j.company)}
      <div class="job-body">
        <div class="job-title">${esc(j.title)}</div>
        <div class="job-sub">${esc(j.company)}${j.location ? ` · ${esc(j.location)}` : ''}</div>
        <div class="job-meta">
          <span class="badge ${j.workMode}">${MODE[j.workMode]}</span>
          ${j.postedAt ? `<span>${ago(j.postedAt)}</span>` : ''}
          ${j.salary ? `<span>${esc(j.salary)}</span>` : ''}
          ${t ? `<span class="status-dot ${t.status}">${STATUS[t.status]}</span>` : ''}
          ${t?.cv ? `<span class="cv-flag">${icon('file')}CV</span>` : ''}
        </div>
      </div>
      <div class="score ${scoreClass(j.score)}" title="Keyword match">${j.score}</div>
    </li>`;
  }).join('') : '<li class="list-empty">No jobs match these quick filters.</li>';
}

function select(id) {
  selectedId = id;
  $('jobList').querySelectorAll('.job-item').forEach((li) => li.classList.toggle('on', li.dataset.id === id));
  renderDetail();
  $('detail').scrollTop = 0;
}

// ---------- detail pane ----------
function formatDescription(text) {
  const blocks = String(text || '').split(/\n{2,}/);
  return blocks.map((b) => {
    const lines = b.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return '';
    const bullets = lines.filter((l) => /^[•\-*·]\s?/.test(l));
    if (bullets.length >= Math.max(2, lines.length - 1)) {
      const headLine = lines.length > bullets.length ? `<p class="d-head">${esc(lines[0])}</p>` : '';
      return `${headLine}<ul>${bullets.map((l) => `<li>${esc(l.replace(/^[•\-*·]\s?/, ''))}</li>`).join('')}</ul>`;
    }
    if (lines.length === 1 && lines[0].length < 70 && !/[.!?]$/.test(lines[0])) return `<h4>${esc(lines[0])}</h4>`;
    return `<p>${lines.map(esc).join('<br>')}</p>`;
  }).join('');
}

function renderDetail() {
  const pane = $('detail');
  const job = jobs.find((j) => j.id === selectedId);
  if (!job) { pane.innerHTML = '<div class="detail-empty muted">Select a job to see the details.</div>'; return; }
  const t = state.tracker[job.id];

  pane.innerHTML = `
    <div class="detail-head">
      ${avatar(job.company, 'lg')}
      <div class="detail-titles">
        <h2>${esc(job.title)}</h2>
        <p class="muted">${esc(job.company)}</p>
      </div>
      <div class="score big ${scoreClass(job.score)}" title="Keyword match">${job.score}<small>match</small></div>
    </div>
    <div class="facts">
      <span class="badge ${job.workMode}">${MODE[job.workMode]}</span>
      ${job.location ? `<span>${icon('pin')}${esc(job.location)}</span>` : ''}
      ${job.jobType ? `<span>${icon('briefcase')}${esc(job.jobType)}</span>` : ''}
      ${job.salary ? `<span>${icon('money')}${esc(job.salary)}</span>` : ''}
      ${job.postedAt ? `<span>${icon('clock')}Posted ${ago(job.postedAt)}</span>` : ''}
      <span>${icon('globe')}via ${esc(job.sourceName)}</span>
    </div>
    <div class="detail-actions">
      <button class="btn ${t?.cv ? '' : 'primary'}" data-act="tailor">${icon('sparkles')} ${t?.cv ? 'Re-tailor CV' : 'Tailor my CV'}</button>
      <button class="btn ${t?.cv ? 'primary' : ''}" data-act="kit">${icon('send')} ${t?.kit ? 'Open apply kit' : 'Apply kit'}</button>
      ${/linkedin\.com|indeed\./i.test(job.url) ? '' : `<button class="btn" data-act="autofill" title="Fills the application in Chrome; you click Submit">${icon('sparkles')} Auto-fill application</button>`}
      <label class="select status-select ${t ? t.status : ''}">${icon('bookmark')}
        <select data-act="status">
          <option value="">Not tracked</option>
          ${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${t?.status === k ? 'selected' : ''}>${v}</option>`).join('')}
        </select>${icon('chevron')}
      </label>
      <a class="btn" href="${esc(job.url)}" target="_blank" rel="noopener">${icon('external')} Open post</a>
    </div>
    ${t?.cv ? `<div class="callout ok">${icon('file')}<div><b>Tailored CV ready</b><p>Made ${ago(t.cv.createdAt)}${t.cv.match != null ? ` · ${t.cv.match}% fit` : ''}.${t.kit ? ' Apply kit ready too.' : ' Next: build the apply kit.'}</p></div><button class="btn sm" data-act="cv">View CV</button></div>` : ''}
    ${job.tags.length ? `<div class="tags">${job.tags.slice(0, 12).map((x) => `<span>${esc(x)}</span>`).join('')}</div>` : ''}
    <div class="description">${formatDescription(job.description) || '<p class="muted">No description provided. Open the original post for details.</p>'}</div>
    <p class="source-note muted small">Listing from ${esc(job.sourceName)}. Always apply through the original post.</p>`;

  pane.querySelector('[data-act="tailor"]').addEventListener('click', () => tailorJob(job, { onStage: stage }));
  pane.querySelector('[data-act="kit"]').addEventListener('click', () => openApplyKit(job, { onStage: stage }));
  pane.querySelector('[data-act="autofill"]')?.addEventListener('click', () => autofillJob(job, { onStage: stage }));
  pane.querySelector('[data-act="cv"]')?.addEventListener('click', () => showResult(job, t.cv));
  pane.querySelector('[data-act="status"]').addEventListener('change', async (e) => {
    try {
      if (e.target.value) { await setJobStatus(job, e.target.value); toast(`Marked as ${STATUS[e.target.value]}`); }
      else { await untrack(job.id); toast('Removed from Applications'); }
    } catch (err) { toast(err.message, 'error'); }
  });
}

// ---------- Controls used by Hunter's voice/chat ----------
export const searchControls = {
  /** What Hunter can "see" on the search page. */
  context() {
    const list = jobs.length ? visibleJobs() : [];
    const sel = jobs.find((j) => j.id === selectedId);
    const form = $('searchForm');
    return {
      total: list.length,
      jobs: list.slice(0, 20).map((j, i) => ({ n: i + 1, title: j.title, company: j.company, location: j.location, workMode: j.workMode, score: j.score })),
      selected: sel ? { title: sel.title, company: sel.company, location: sel.location, workMode: sel.workMode, salary: sel.salary, description: sel.description } : null,
      filters: form ? {
        keywords: form.keywords.value, location: form.location.value, workMode: form.querySelector('[name="workMode"]:checked')?.value,
        days: form.days.value, level: form.level.value, onlyMyCountries: form.openToMe.checked,
      } : {},
    };
  },
  /** Fill the filters Hunter was asked to change, then run the search. */
  search(a = {}) {
    const form = $('searchForm');
    if (a.keywords) form.keywords.value = a.keywords;
    if (a.location !== undefined) form.location.value = a.location || '';
    if (a.workMode) form.querySelectorAll('[name="workMode"]').forEach((r) => (r.checked = r.value === a.workMode));
    if (a.days !== undefined && [...form.days.options].some((o) => o.value === String(a.days))) form.days.value = String(a.days);
    if (a.level && [...form.level.options].some((o) => o.value === a.level)) form.level.value = a.level;
    [form.days, form.level].forEach((s) => s.dispatchEvent(new Event('change', { bubbles: true })));
    runSearch();
  },
  selectNumber(n) {
    const job = visibleJobs()[Number(n) - 1];
    if (!job) return false;
    select(job.id);
    document.querySelector(`.job-item[data-id="${CSS.escape(job.id)}"]`)?.scrollIntoView({ block: 'nearest' });
    return true;
  },
  selectedJob() { return jobs.find((j) => j.id === selectedId) || null; },
  isSearching() { return searching; },
  stageBusy() { return searching || Boolean($('stage')?.classList.contains('big')); },
};
