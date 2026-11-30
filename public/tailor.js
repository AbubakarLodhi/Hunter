// The "Tailor CV" flow: a modal where Hunter writes, then the result with a PDF preview.
import { hunterSvg } from './mascot.js';
import { esc, icon, openModal, setModalClosable, toast, api, avatar } from './lib.js';
import { state, loadHistory, loadTracker, setJobStatus } from './state.js';

let running = false;

const STEPS = [
  { key: 'read', label: 'Reading the job post' },
  { key: 'writing', label: 'Rewriting your CV with Claude' },
  { key: 'compiling', label: 'Compiling the PDF' },
];

function head(job) {
  return `<div class="modal-head">
    ${avatar(job.company, 'lg')}
    <div><h2>${esc(job.title)}</h2><p class="muted">${esc(job.company)} · ${esc(job.location || '')}</p></div>
  </div>`;
}

export async function tailorJob(job, { onStage } = {}) {
  if (running) return toast('Hunter is already tailoring a CV.', 'error');
  if (!state.status?.cv) {
    openModal(`${head(job)}<div class="callout warn">${icon('alert')}<div><b>Add your CV first</b><p>Put your LaTeX CV (<code>.tex</code>, plus any <code>.cls</code>/<code>.sty</code> files) in the <code>cv/</code> folder, then reload.</p></div></div>`);
    return;
  }

  running = true;
  onStage?.('writing', `Tailoring your CV for ${job.company}…`);
  const card = openModal(`${head(job)}
    <div class="writing">
      <div class="writing-hunter hunter writing">${hunterSvg()}</div>
      <ol class="steps" id="steps">${STEPS.map((s, i) => `<li data-step="${s.key}" class="${i === 0 ? 'active' : ''}"><span class="dot"></span>${s.label}</li>`).join('')}</ol>
      <p class="muted small">Uses your Claude subscription via Claude Code. Usually 15–60 seconds. Hunter only reorders and rewords what is already in your CV.</p>
    </div>`, { closable: false });

  const setStep = (key) => {
    let passed = true;
    card.querySelectorAll('#steps li').forEach((li) => {
      if (li.dataset.step === key) { passed = false; li.className = 'active'; } else li.className = passed ? 'done' : '';
    });
  };

  try {
    const res = await fetch('/api/tailor', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: job.id }),
    });
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = '', result = null;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value;
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const ev = JSON.parse(buf.slice(0, nl));
        buf = buf.slice(nl + 1);
        if (ev.type === 'status') {
          if (ev.phase) setStep(ev.phase);
          onStage?.('writing', ev.message);
        }
        if (ev.type === 'fail') throw new Error(ev.error);
        if (ev.type === 'done') result = ev.result;
      }
    }
    if (!result) throw new Error('The server stopped before finishing.');
    await Promise.all([loadHistory(), loadTracker()]);
    showResult(job, result);
    onStage?.('done', result.pdf ? 'Your tailored CV is ready!' : 'Your tailored .tex is ready.');
  } catch (err) {
    setModalClosable(true);
    card.querySelector('.writing').outerHTML = `<div class="callout bad">${icon('alert')}<div><b>Tailoring failed</b><p>${esc(err.message)}</p></div></div>`;
    onStage?.('error', 'That didn’t work. The details are in the window.');
  } finally {
    running = false;
  }
}

export function showResult(job, r) {
  const list = (items, cls) => items?.length
    ? `<ul class="${cls}">${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`
    : '<p class="muted small">Nothing to list.</p>';
  const entry = state.tracker[job.id];
  const applied = entry && entry.status !== 'saved';

  const card = openModal(`${head(job)}
    <div class="result">
      <div class="result-preview">
        ${r.pdf
          ? `<iframe src="${esc(r.pdf)}#view=FitH&toolbar=0" title="Tailored CV preview"></iframe>`
          : `<div class="callout warn">${icon('alert')}<div><b>PDF not built</b><p>You still have the tailored <code>.tex</code>.</p>${r.compileError ? `<pre>${esc(r.compileError)}</pre>` : ''}</div></div>`}
      </div>
      <div class="result-side">
        ${r.match != null ? `<div class="fit"><div class="fit-num ${r.match >= 70 ? 'hi' : r.match >= 45 ? 'mid' : 'lo'}">${r.match}<small>%</small></div><p>How well your real experience fits this job</p></div>` : ''}
        <h4>${icon('sparkles')} What Hunter changed</h4>
        ${list(r.changes, 'changes')}
        <h4>${icon('info')} Gaps (not added to your CV)</h4>
        ${list(r.gaps, 'gaps')}
        <div class="result-actions">
          ${r.pdf ? `<a class="btn primary" href="${esc(r.pdf)}" target="_blank">${icon('external')} Open PDF</a>` : ''}
          <a class="btn" href="${esc(r.tex)}" download>${icon('download')} .tex</a>
          <button class="btn" data-reveal>${icon('folder')} Folder</button>
        </div>
        <div class="result-actions">
          <a class="btn ghost" href="${esc(job.url)}" target="_blank" rel="noopener">${icon('external')} Job post</a>
          <button class="btn ghost" data-applied ${applied ? 'disabled' : ''}>${icon('check')} ${applied ? STATUS_LABEL(entry.status) : 'Mark as applied'}</button>
        </div>
      </div>
    </div>`, { wide: true });

  card.querySelector('[data-reveal]').addEventListener('click', () =>
    api('/api/reveal', { method: 'POST', body: { folder: r.folder } }).catch((e) => toast(e.message, 'error')));
  card.querySelector('[data-applied]')?.addEventListener('click', async (e) => {
    await setJobStatus(job, 'applied');
    e.currentTarget.disabled = true;
    e.currentTarget.innerHTML = `${icon('check')} Applied`;
    toast('Moved to Applied');
  });
}

const STATUS_LABEL = (s) => ({ applied: 'Applied', interview: 'Interviewing', offer: 'Offer', rejected: 'Rejected' }[s] || 'Saved');
