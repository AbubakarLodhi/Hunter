// Apply kit: cover letter, drafted answers, checklist and follow-up email for one job.
import { hunterSvg } from './mascot.js';
import { esc, icon, openModal, setModalClosable, toast, api, avatar, fmtDate } from './lib.js';
import { state, loadTracker, setJobStatus, notify } from './state.js';
import { tailorJob } from './tailor.js';
import { autofillJob } from './autofill.js';

export const FOLLOW_UP_DAYS = 7;
let running = false;

const head = (job) => `<div class="modal-head">
  ${avatar(job.company, 'lg')}
  <div><h2>Apply kit · ${esc(job.title)}</h2><p class="muted">${esc(job.company)} · ${esc(job.location || '')}</p></div>
</div>`;

export function followUpDate(entry) {
  if (!entry?.appliedAt) return null;
  return new Date(new Date(entry.appliedAt).getTime() + FOLLOW_UP_DAYS * 86400000);
}

export function followUpDue(entry) {
  const d = followUpDate(entry);
  return Boolean(d && entry.status === 'applied' && !entry.followedUpAt && d <= new Date());
}

/** Open the kit for a job, building it first if needed. */
export async function openApplyKit(job, { onStage, section } = {}) {
  const entry = state.tracker[job.id];
  if (entry?.kit) return showKit(job, section);
  return buildKit(job, { onStage });
}

async function buildKit(job, { onStage } = {}) {
  if (running) return toast('Hunter is already writing an apply kit.', 'error');
  if (!state.status?.cv) return toast('Add your CV to the cv/ folder first.', 'error');
  running = true;
  onStage?.('writing', `Writing your apply kit for ${job.company}…`);

  const steps = [
    ['read', 'Reading the job post'],
    ['writing', 'Writing cover letter and answers'],
    ['compiling', 'Making the cover letter PDF'],
  ];
  const card = openModal(`${head(job)}
    <div class="writing">
      <div class="writing-hunter hunter writing">${hunterSvg()}</div>
      <ol class="steps">${steps.map(([k, l], i) => `<li data-step="${k}" class="${i ? '' : 'active'}"><span class="dot"></span>${l}</li>`).join('')}</ol>
      <p class="muted small">Uses only facts from your CV${state.tracker[job.id]?.cv ? ' (the version tailored for this job)' : ''}. Usually 20–60 seconds.</p>
    </div>`, { closable: false });

  const setStep = (key) => {
    let passed = true;
    card.querySelectorAll('.steps li').forEach((li) => {
      if (li.dataset.step === key) { passed = false; li.className = 'active'; } else li.className = passed ? 'done' : '';
    });
  };

  try {
    const res = await fetch('/api/applykit', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: job.id }),
    });
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = '', done = false;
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
        if (ev.type === 'done') done = true;
      }
    }
    if (!done) throw new Error('The server stopped before finishing.');
    await loadTracker();
    onStage?.('done', 'Your apply kit is ready!');
    showKit(job);
  } catch (err) {
    setModalClosable(true);
    card.querySelector('.writing').outerHTML = `<div class="callout bad">${icon('alert')}<div><b>Couldn't build the apply kit</b><p>${esc(err.message)}</p></div></div>`;
    onStage?.('error', 'That didn’t work. The details are in the window.');
  } finally {
    running = false;
  }
}

function copyBtn(text, label = 'Copy') {
  return `<button class="btn sm" data-copy="${esc(text)}">${icon('copy')} ${label}</button>`;
}

function showKit(job, section) {
  const entry = state.tracker[job.id];
  const kit = entry.kit;
  const cv = entry.cv;
  const applied = ['applied', 'interview', 'offer', 'rejected'].includes(entry.status);
  const fDate = followUpDate(entry);

  const card = openModal(`${head(job)}
    <ol class="apply-steps">
      <li class="${cv?.pdf ? 'done' : ''}">
        <span class="n">1</span>
        <div><b>CV</b><small>${cv?.pdf ? `Tailored for this job${cv.match != null ? ` · ${cv.match}% fit` : ''}` : 'Using your original CV'}</small></div>
        ${cv?.pdf ? `<a class="btn sm" href="${esc(cv.pdf)}" download="CV - ${esc(kitName(kit))}.pdf">${icon('download')} PDF</a>`
                  : `<button class="btn sm" data-act="tailor">${icon('sparkles')} Tailor</button>`}
      </li>
      <li class="${kit.coverPdf ? 'done' : ''}">
        <span class="n">2</span>
        <div><b>Cover letter</b><small>${kit.coverPdf ? 'PDF ready, or paste the text' : 'Paste the text below'}</small></div>
        ${kit.coverPdf ? `<a class="btn sm" href="${esc(kit.coverPdf)}" download="Cover letter - ${esc(kitName(kit))}.pdf">${icon('download')} PDF</a>` : copyBtn(kit.coverLetter)}
      </li>
      <li>
        <span class="n">3</span>
        <div><b>Apply on their site</b><small>${/linkedin\.com|indeed\./i.test(job.url) ? 'Upload, paste, review, submit' : 'Hunter can fill it for you'}</small></div>
        ${/linkedin\.com|indeed\./i.test(job.url)
          ? `<a class="btn sm primary" href="${esc(job.url)}" target="_blank" rel="noopener">${icon('external')} Open</a>`
          : `<button class="btn sm primary" data-act="autofill">${icon('sparkles')} Auto-fill</button>`}
      </li>
      <li class="${applied ? 'done' : ''}">
        <span class="n">4</span>
        <div><b>${applied ? 'Applied' : 'Submitted?'}</b><small>${applied && fDate ? `Follow up ${fDate <= new Date() ? 'now' : `on ${fmtDate(fDate.toISOString())}`}` : 'Hunter will remind you to follow up'}</small></div>
        ${applied ? `<span class="done-mark">${icon('check')}</span>` : `<button class="btn sm" data-act="applied">${icon('check')} I applied</button>`}
      </li>
    </ol>

    <div class="kit">
      <section class="kit-main">
        <div class="kit-head"><h3>${icon('file')} Cover letter</h3>
          <div class="kit-tools">
            <button class="btn sm" data-act="save-cover" disabled>${icon('check')} Save edits</button>
            <button class="btn sm" data-act="copy-cover">${icon('copy')} Copy</button>
          </div>
        </div>
        <textarea class="letter" id="coverText" spellcheck="true">${esc(kit.coverLetter)}</textarea>
        ${kit.coverError && !kit.coverPdf ? `<p class="muted small">PDF not built: ${esc(kit.coverError.split('\n').pop())}</p>` : ''}

        <div class="kit-head" id="kit-followup"><h3>${icon('clock')} Follow-up email</h3>${copyBtn(`Subject: ${kit.followUp.subject}\n\n${kit.followUp.body}`)}</div>
        <div class="email">
          <div class="email-subject"><span>Subject</span>${esc(kit.followUp.subject)}</div>
          <div class="email-body">${esc(kit.followUp.body)}</div>
        </div>
        <p class="muted small">${fDate ? `Send around <b>${fmtDate(fDate.toISOString())}</b> if you haven't heard back.` : `Send about ${FOLLOW_UP_DAYS} days after you apply if you haven't heard back.`}
          ${entry.followedUpAt ? ` Sent ${fmtDate(entry.followedUpAt)}.` : applied ? ' <button class="link-btn" data-act="followed">Mark as sent</button>' : ''}</p>
      </section>

      <aside class="kit-side">
        <h3>${icon('note')} Ready-made answers</h3>
        ${kit.answers.map((a) => `
          <div class="answer">
            <div class="answer-q">${esc(a.question)}</div>
            <p>${esc(a.answer)}</p>
            <div class="answer-foot">${copyBtn(a.answer)}</div>
          </div>`).join('')}

        <h3>${icon('alert')} Fill these in yourself</h3>
        <ul class="plain">
          <li>Expected salary</li><li>Notice period / start date</li><li>Work authorization or visa</li><li>Willingness to relocate${job.workMode === 'remote' ? '' : ' or commute'}</li>
        </ul>

        ${kit.checklist.length ? `<h3>${icon('check')} The post asks you to</h3><ul class="checklist">${kit.checklist.map((c, i) => `<li><label><input type="checkbox" data-check="${i}" /> ${esc(c)}</label></li>`).join('')}</ul>` : ''}

        ${kit.talkingPoints.length ? `<h3>${icon('sparkles')} Interview talking points</h3><ul class="plain">${kit.talkingPoints.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}

        <div class="kit-foot">
          <button class="link-btn muted" data-act="rebuild">${icon('refresh')} Rewrite the whole kit</button>
          <button class="link-btn muted" data-act="folder">${icon('folder')} Show files</button>
        </div>
      </aside>
    </div>`, { wide: true });

  // ---- wiring ----
  card.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', () => copy(b.dataset.copy)));
  const textarea = card.querySelector('#coverText');
  const saveBtn = card.querySelector('[data-act="save-cover"]');
  textarea.addEventListener('input', () => { saveBtn.disabled = textarea.value.trim() === kit.coverLetter.trim(); });
  card.querySelector('[data-act="copy-cover"]').addEventListener('click', () => copy(textarea.value));
  saveBtn.addEventListener('click', async () => {
    saveBtn.disabled = true;
    saveBtn.innerHTML = `<span class="spin"></span> Saving…`;
    try {
      state.tracker[job.id] = await api(`/api/applykit/${encodeURIComponent(job.id)}/cover`, { method: 'PUT', body: { text: textarea.value } });
      notify();
      toast('Cover letter saved and PDF rebuilt');
      showKit(job);
    } catch (e) {
      toast(e.message, 'error');
      saveBtn.disabled = false;
      saveBtn.innerHTML = `${icon('check')} Save edits`;
    }
  });

  card.querySelector('[data-act="tailor"]')?.addEventListener('click', () => tailorJob(job));
  card.querySelector('[data-act="autofill"]')?.addEventListener('click', () => autofillJob(job));
  card.querySelector('[data-act="applied"]')?.addEventListener('click', async () => {
    await setJobStatus(job, 'applied');
    toast(`Marked as applied. Follow-up reminder set for ${FOLLOW_UP_DAYS} days.`);
    showKit(job);
  });
  card.querySelector('[data-act="followed"]')?.addEventListener('click', async () => {
    state.tracker[job.id] = await api(`/api/tracker/${encodeURIComponent(job.id)}`, { method: 'PUT', body: { followedUp: true } });
    notify();
    toast('Follow-up marked as sent');
    showKit(job);
  });
  card.querySelector('[data-act="rebuild"]').addEventListener('click', () => {
    if (confirm('Rewrite the cover letter, answers and follow-up email from scratch? Your edits will be replaced.')) buildKit(job);
  });
  card.querySelector('[data-act="folder"]').addEventListener('click', () =>
    api('/api/reveal', { method: 'POST', body: { folder: kit.folder } }).catch((e) => toast(e.message, 'error')));

  if (section === 'followup') card.querySelector('#kit-followup')?.scrollIntoView({ block: 'start' });
}

const kitName = (kit) => (kit.contact?.name || 'Applicant').replace(/[^\w .-]/g, '');

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Copied');
  } catch {
    toast('Copy failed. Select the text and copy it yourself.', 'error');
  }
}
