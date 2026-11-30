import { esc, icon, avatar, fmtDate, api, toast } from '../lib.js';
import { state, onChange } from '../state.js';
import { showResult } from '../tailor.js';

const root = document.getElementById('view-cvs');

export function renderCvs() {
  const items = state.history;
  root.innerHTML = `
    <header class="page-head">
      <div><h1>Tailored CVs</h1><p class="muted">Every CV Hunter has tailored, saved in <code>output/</code>. Your original in <code>cv/</code> is never changed.</p></div>
    </header>
    ${items.length ? `<div class="cv-grid">
      ${items.map((r, i) => `
      <article class="cv-card card" data-i="${i}">
        <div class="cv-top">
          ${avatar(r.job.company)}
          <div class="cv-titles"><b>${esc(r.job.title)}</b><small>${esc(r.job.company)}</small></div>
          ${r.match != null ? `<span class="fit-pill ${r.match >= 70 ? 'hi' : r.match >= 45 ? 'mid' : 'lo'}">${r.match}%</span>` : ''}
        </div>
        <p class="cv-meta muted">${fmtDate(r.createdAt)} · ${r.changes?.length || 0} changes · ${r.gaps?.length || 0} gaps</p>
        <div class="cv-actions">
          <button class="btn sm" data-act="view">${icon('sparkles')} Summary</button>
          ${r.pdf ? `<a class="btn sm" href="${esc(r.pdf)}" target="_blank">${icon('file')} PDF</a>` : '<span class="muted small">No PDF</span>'}
          <a class="icon-btn" href="${esc(r.tex)}" download title="Download .tex">${icon('download')}</a>
          <button class="icon-btn" data-act="folder" title="Show in Finder">${icon('folder')}</button>
        </div>
      </article>`).join('')}
    </div>` : `
    <div class="card empty">
      ${icon('file', 'xl')}
      <h3>No tailored CVs yet</h3>
      <p class="muted">Open a job in <a href="#/search">Find jobs</a> and press <b>Tailor my CV</b>.</p>
    </div>`}`;

  root.querySelectorAll('.cv-card').forEach((card) => {
    const r = items[card.dataset.i];
    card.querySelector('[data-act="view"]').addEventListener('click', () => showResult(r.job, r));
    card.querySelector('[data-act="folder"]').addEventListener('click', () =>
      api('/api/reveal', { method: 'POST', body: { folder: r.folder } }).catch((e) => toast(e.message, 'error')));
  });
}

onChange(() => { if (!root.hidden) renderCvs(); });
