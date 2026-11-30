// "Auto-fill application": Hunter fills the form in Chrome and stops before Submit.
import { hunterSvg } from './mascot.js';
import { esc, icon, openModal, setModalClosable, avatar } from './lib.js';
import { loadTracker } from './state.js';

let running = false;

const head = (job) => `<div class="modal-head">
  ${avatar(job.company, 'lg')}
  <div><h2>Auto-fill · ${esc(job.title)}</h2><p class="muted">${esc(job.company)} · ${esc(job.location || '')}</p></div>
</div>`;

export async function autofillJob(job, { onStage } = {}) {
  if (running) return;
  running = true;
  const steps = [['open', 'Opening the application in Chrome'], ['read', 'Reading the form'], ['think', 'Choosing your answers'], ['fill', 'Filling it in']];
  const card = openModal(`${head(job)}
    <div class="writing">
      <div class="writing-hunter hunter writing">${hunterSvg()}</div>
      <ol class="steps">${steps.map(([k, l], i) => `<li data-step="${k}" class="${i ? '' : 'active'}"><span class="dot"></span>${l}</li>`).join('')}</ol>
      <p class="muted small">A Chrome window will open. Hunter fills everything he can and <b>never clicks Submit</b>. That's yours.</p>
    </div>`, { closable: false });
  onStage?.('writing', `Filling in the ${job.company} application, boss…`);

  const setStep = (key) => {
    let passed = true;
    card.querySelectorAll('.steps li').forEach((li) => {
      if (li.dataset.step === key) { passed = false; li.className = 'active'; } else li.className = passed ? 'done' : '';
    });
  };

  let result = null;
  try {
    const res = await fetch('/api/autofill', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: job.id }) });
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = '';
    for (;;) {
      const r = await reader.read();
      if (r.done) break;
      buf += r.value;
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const ev = JSON.parse(buf.slice(0, nl));
        buf = buf.slice(nl + 1);
        if (ev.type === 'status') { if (ev.phase) setStep(ev.phase); onStage?.('writing', ev.message); }
        if (ev.type === 'fail') throw new Error(ev.error);
        if (ev.type === 'done') result = ev.result;
      }
    }
    if (!result) throw new Error('The server stopped before finishing.');
  } catch (err) {
    setModalClosable(true);
    card.querySelector('.writing').outerHTML = `<div class="callout bad">${icon('alert')}<div><b>Couldn't auto-fill</b><p>${esc(err.message)}</p>${/Settings/.test(err.message) ? '<p><a href="#/settings">Open Settings →</a></p>' : ''}</div></div>`;
    onStage?.('error', 'That didn’t work, boss. Details are in the window.');
    running = false;
    return null;
  }
  running = false;
  await loadTracker();

  const r = result;
  openModal(`${head(job)}
    ${r.note
      ? `<div class="callout warn">${icon('alert')}<div><b>Opened, but no form found</b><p>${esc(r.note)}</p></div></div>`
      : `<div class="fill-summary">
          <div class="big-ok">${icon('check')}</div>
          <div><b>${r.filled} field${r.filled === 1 ? '' : 's'} filled on ${esc(r.ats)}</b>
          <p class="muted">${r.uploaded?.length ? `Uploaded your ${r.uploaded.map((u) => (u === 'cv' ? 'CV' : 'cover letter')).join(' and ')}. ` : ''}Switch to the Chrome window to review it.</p></div>
        </div>
        ${r.needsYou?.length ? `<h4 class="need-h">${icon('alert')} Needs you (highlighted in yellow)</h4>
          <ul class="need-list">${r.needsYou.map((n) => `<li><b>${esc(n.label)}</b><span>${esc(n.why)}</span></li>`).join('')}</ul>` : '<p class="muted">Nothing left for you except a final check.</p>'}
        <div class="callout ok">${icon('send')}<div><b>Last step is yours</b><p>Read it through, then click <b>Submit</b> in Chrome. Hunter will notice the confirmation page and mark this job <b>Applied</b>.</p></div></div>`}
    <div class="result-actions"><button class="btn primary" data-close>Got it</button></div>`);
  onStage?.('done', r.note ? 'I opened the page, boss, but couldn’t find a form there.' : `Filled ${r.filled} fields, boss. Check it and hit Submit yourself.`);
  return r;
}
