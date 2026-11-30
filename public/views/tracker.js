import { esc, icon, ago, avatar, MODE, STATUS, toast } from '../lib.js';
import { state, onChange, setJobStatus, setJobNotes, untrack } from '../state.js';
import { tailorJob, showResult } from '../tailor.js';
import { openApplyKit, followUpDue, followUpDate } from '../applykit.js';
import { autofillJob } from '../autofill.js';

const root = document.getElementById('view-tracker');
let filter = 'all';
let openNotes = null;

export function renderTracker() {
  const entries = Object.entries(state.tracker)
    .map(([id, e]) => ({ id, ...e }))
    .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  const counts = { all: entries.length };
  for (const k of Object.keys(STATUS)) counts[k] = entries.filter((e) => e.status === k).length;
  const due = entries.filter(followUpDue);
  const list = filter === 'all' ? entries : filter === 'followup' ? due : entries.filter((e) => e.status === filter);

  root.innerHTML = `
    <header class="page-head">
      <div><h1>Applications</h1><p class="muted">Every job you saved, applied to or tailored a CV for.</p></div>
    </header>

    ${due.length ? `<div class="callout warn followup-banner">${icon('clock')}<div><b>${due.length} follow-up${due.length > 1 ? 's' : ''} due</b><p>You applied over a week ago and haven't marked a follow-up yet. Hunter already wrote the email.</p></div><button class="btn sm" data-filter="followup">Show</button></div>` : ''}

    <div class="stat-row">
      ${Object.entries(STATUS).map(([k, v]) => `<div class="stat card ${k}"><span>${v}</span><b>${counts[k]}</b></div>`).join('')}
    </div>

    <div class="card table-card">
      <div class="table-tools">
        <div class="tabs">${['all', ...Object.keys(STATUS)].map((k) =>
          `<button class="tab ${filter === k ? 'on' : ''}" data-filter="${k}">${k === 'all' ? 'All' : STATUS[k]} <span>${counts[k]}</span></button>`).join('')}</div>
      </div>
      ${list.length ? `
      <table class="table">
        <thead><tr><th>Role</th><th>Location</th><th>Status</th><th>CV</th><th>Apply kit</th><th>Updated</th><th></th></tr></thead>
        <tbody>
          ${list.map((e) => `
          <tr data-id="${esc(e.id)}">
            <td><div class="cell-role">${avatar(e.job.company)}<div><b>${esc(e.job.title)}</b><small>${esc(e.job.company)}</small></div></div></td>
            <td><span class="badge ${e.job.workMode}">${MODE[e.job.workMode]}</span><small class="cell-loc">${esc(e.job.location || '')}</small></td>
            <td><label class="select sm status-select ${e.status}"><select data-act="status">
              ${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${e.status === k ? 'selected' : ''}>${v}</option>`).join('')}
            </select>${icon('chevron')}</label></td>
            <td>${e.cv
              ? `<button class="link-btn" data-act="cv">${icon('file')}${e.cv.match != null ? `${e.cv.match}% fit` : 'View'}</button>`
              : `<button class="link-btn muted" data-act="tailor">${icon('sparkles')}Tailor</button>`}</td>
            <td>${e.kit
              ? `<button class="link-btn" data-act="kit">${icon('send')}Open</button>`
              : `<button class="link-btn muted" data-act="kit">${icon('plus')}Build</button>`}</td>
            <td class="nowrap">${followUpDue(e)
              ? `<button class="due-pill" data-act="followup">${icon('clock')}Follow up</button>`
              : e.followedUpAt ? `<span class="muted">Followed up</span>`
              : e.status === 'applied' && followUpDate(e) ? `<span class="muted" title="Follow-up reminder">Applied ${ago(e.appliedAt)}</span>`
              : `<span class="muted">${ago(e.updatedAt)}</span>`}</td>
            <td class="row-actions">
              ${/linkedin\.com|indeed\./i.test(e.job.url) ? '' : `<button class="icon-btn" data-act="autofill" title="Auto-fill application (you click Submit)">${icon('sparkles')}</button>`}
              <button class="icon-btn ${e.notes ? 'has' : ''}" data-act="notes" title="Notes">${icon('note')}</button>
              <a class="icon-btn" href="${esc(e.job.url)}" target="_blank" rel="noopener" title="Open job post">${icon('external')}</a>
              <button class="icon-btn danger" data-act="remove" title="Remove">${icon('trash')}</button>
            </td>
          </tr>
          ${openNotes === e.id ? `<tr class="notes-row"><td colspan="7"><textarea data-notes="${esc(e.id)}" placeholder="Recruiter name, interview date, salary discussed…">${esc(e.notes || '')}</textarea><small class="muted">Saved automatically.</small></td></tr>` : ''}`).join('')}
        </tbody>
      </table>` : `
      <div class="empty">
        ${icon('board', 'xl')}
        <h3>${entries.length ? 'Nothing here yet' : 'No applications yet'}</h3>
        <p class="muted">${entries.length ? 'No jobs have this status.' : 'Save a job or tailor a CV from <a href="#/search">Find jobs</a> and it will show up here.'}</p>
      </div>`}
    </div>`;

  root.querySelectorAll('[data-filter]').forEach((b) => b.addEventListener('click', () => { filter = b.dataset.filter; renderTracker(); }));

  root.querySelectorAll('tr[data-id]').forEach((tr) => {
    const e = state.tracker[tr.dataset.id];
    const id = tr.dataset.id;
    tr.querySelector('[data-act="status"]').addEventListener('change', async (ev) => {
      await setJobStatus(e.job, ev.target.value).catch((err) => toast(err.message, 'error'));
      toast(`Marked as ${STATUS[ev.target.value]}`);
    });
    tr.querySelector('[data-act="cv"]')?.addEventListener('click', () => showResult(e.job, e.cv));
    tr.querySelector('[data-act="tailor"]')?.addEventListener('click', () => tailorJob(e.job));
    tr.querySelector('[data-act="kit"]').addEventListener('click', () => openApplyKit(e.job));
    tr.querySelector('[data-act="autofill"]')?.addEventListener('click', () => autofillJob(e.job));
    tr.querySelector('[data-act="followup"]')?.addEventListener('click', () => openApplyKit(e.job, { section: 'followup' }));
    tr.querySelector('[data-act="notes"]').addEventListener('click', () => { openNotes = openNotes === id ? null : id; renderTracker(); root.querySelector('textarea')?.focus(); });
    tr.querySelector('[data-act="remove"]').addEventListener('click', async () => {
      if (!confirm(`Remove “${e.job.title}” from Applications? Its tailored CV files stay in output/.`)) return;
      await untrack(id);
      toast('Removed');
    });
  });

  root.querySelector('textarea[data-notes]')?.addEventListener('input', debounce((ev) =>
    setJobNotes(ev.target.dataset.notes, ev.target.value).catch((err) => toast(err.message, 'error')), 600));
}

function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

// Re-render when data changes, but never while the user is typing notes.
onChange(() => { if (!root.hidden && !root.contains(document.activeElement)) renderTracker(); });
