import { hunterSvg } from './mascot.js';
import { hydrateIcons, icon, esc, closeModal } from './lib.js';
import { state, onChange, loadStatus, loadTracker, loadHistory } from './state.js';
import { renderSearch } from './views/search.js';
import { renderTracker } from './views/tracker.js';
import { renderCvs } from './views/cvs.js';
import { renderSettings } from './views/settings.js';
import { followUpDue } from './applykit.js';
import { initVoice } from './voice.js';

const VIEWS = { search: null, tracker: renderTracker, cvs: renderCvs, settings: renderSettings };

document.getElementById('logoMark').innerHTML = `<span class="hunter idle">${hunterSvg({ props: false })}</span>`;
hydrateIcons();

function route() {
  const name = (location.hash.replace('#/', '') || 'search').split('?')[0];
  const view = name in VIEWS ? name : 'search';
  for (const v of Object.keys(VIEWS)) document.getElementById(`view-${v}`).hidden = v !== view;
  document.querySelectorAll('#nav a').forEach((a) => a.classList.toggle('on', a.dataset.route === view));
  if (document.getElementById('modal').dataset.closable) closeModal();
  VIEWS[view]?.();
  document.querySelector('.main').scrollTop = 0;
}

function renderChrome() {
  const s = state.status;
  const entries = Object.values(state.tracker);
  const due = entries.filter(followUpDue).length;
  const nav = document.getElementById('navTracker');
  nav.textContent = due ? `${due} due` : entries.length || '';
  nav.classList.toggle('alert', due > 0);
  nav.title = due ? `${due} follow-up${due > 1 ? 's' : ''} due` : '';
  document.getElementById('navCvs').textContent = state.history.length || '';
  if (!s) return;
  const row = (ok, label, value, hint = '') =>
    `<li class="${ok}" title="${esc(hint)}"><span class="dot"></span><span>${label}</span><b>${esc(value)}</b></li>`;
  document.getElementById('system').innerHTML = `
    <div class="system-label">System</div>
    <ul>
      ${row(s.cv ? 'ok' : 'warn', 'CV', s.cv || 'missing', 'Your LaTeX CV in the cv/ folder')}
      ${row(s.claude ? 'ok' : 'bad', 'Claude', s.claude ? 'ready' : 'not found', 'Claude Code CLI, signed in with your subscription')}
      ${row(s.latex ? 'ok' : 'warn', 'PDF', s.latex || 'off', 'LaTeX compiler for PDFs')}
    </ul>`;
}

onChange(renderChrome);
window.addEventListener('hashchange', route);
window.addEventListener('focus', () => loadTracker().catch(() => {}));

renderSearch();
route();
initVoice();
Promise.all([loadStatus(), loadTracker(), loadHistory()]).catch((e) => {
  document.getElementById('system').innerHTML = `<div class="system-error">${icon('alert')} Can't reach the Hunter server. ${esc(e.message)}</div>`;
});
