import { esc, icon, api, toast } from '../lib.js';
import { state, loadStatus } from '../state.js';
import { speaker } from '../voice.js';

const NOVELTY = /^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Wobble|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Zarvox)$/;
let voices = null;

const root = document.getElementById('view-settings');
const ATS = { greenhouse: 'Greenhouse', lever: 'Lever', ashby: 'Ashby', workable: 'Workable' };
const ATS_HINT = {
  greenhouse: 'boards.greenhouse.io/<b>slug</b>',
  lever: 'jobs.lever.co/<b>slug</b>',
  ashby: 'jobs.ashbyhq.com/<b>slug</b>',
  workable: 'apply.workable.com/<b>slug</b>',
};
const CHAT_MODELS = [['haiku', 'Haiku (fastest replies)'], ['sonnet', 'Sonnet (smarter, slower)'], ['', 'Claude Code default']];
const MODELS = [['', 'Claude Code default'], ['sonnet', 'Sonnet (fast)'], ['opus', 'Opus (best quality)'], ['haiku', 'Haiku (fastest)']];
const COUNTRIES = { gb: 'United Kingdom', us: 'United States', de: 'Germany', nl: 'Netherlands', fr: 'France', ca: 'Canada', au: 'Australia', in: 'India', sg: 'Singapore', nz: 'New Zealand', pl: 'Poland', it: 'Italy', es: 'Spain', at: 'Austria', be: 'Belgium', ch: 'Switzerland', za: 'South Africa', br: 'Brazil', mx: 'Mexico' };

let draft = null;

function jsUsage() {
  const u = state.status?.jsearch;
  if (!draft?.keys?.jsearch) return '<span class="muted">Add a key to start</span>';
  if (u?.lastError) return `<span class="bad">${esc(u.lastError)}</span>`;
  if (u?.remaining == null) return '<span class="muted">Shown after your first search</span>';
  const pct = u.limit ? Math.round((u.remaining / u.limit) * 100) : 100;
  return `<b class="${pct < 15 ? 'bad' : pct < 40 ? 'warn' : 'ok'}">${u.remaining}${u.limit ? ` / ${u.limit}` : ''}</b><span class="bar"><i style="width:${pct}%"></i></span>${resetText(u.resetAt)}`;
}

function resetText(iso) {
  if (!iso) return '';
  const at = new Date(iso);
  const ms = at - Date.now();
  if (ms <= 0) return '<small class="reset">Resets now, the next search refreshes this</small>';
  const days = Math.floor(ms / 86400000);
  const hours = Math.floor((ms % 86400000) / 3600000);
  const when = days >= 1 ? `in ${days} day${days > 1 ? 's' : ''}` : `in ${Math.max(1, hours)} hour${hours > 1 ? 's' : ''}`;
  const date = at.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  return `<small class="reset" title="${esc(at.toLocaleString())}">Resets ${when} · ${date}</small>`;
}

export async function renderSettings() {
  let suggested = false;
  if (!draft) {
    draft = await api('/api/settings');
    if (!draft.profile?.email) {
      const sug = await api('/api/profile/suggest').catch(() => ({}));
      draft.profile = { ...sug, ...Object.fromEntries(Object.entries(draft.profile || {}).filter(([, v]) => v)) };
      suggested = Object.keys(sug).length > 0;
    }
  }
  const p = draft.profile || {};
  if (!voices) voices = (await api('/api/voices').catch(() => [])).filter((v) => !NOVELTY.test(v.name));
  const st = state.status || {};

  root.innerHTML = `
    <header class="page-head">
      <div><h1>Settings</h1><p class="muted">Stored locally in <code>data/settings.json</code>. Nothing leaves your Mac except the job searches and your Claude requests.</p></div>
      <button class="btn primary" id="saveSettings">${icon('check')} Save changes</button>
    </header>

    <section class="card settings-card">
      <div class="settings-title"><h3>You, your CV &amp; AI</h3><p class="muted">Hunter tailors <code>cv/${esc(st.cv || 'cv.tex')}</code> with your Claude subscription through the Claude Code CLI.</p></div>
      <div class="kv">
        <div><span>CV file</span><b class="${st.cv ? 'ok' : 'warn'}">${st.cv ? esc(st.cv) : 'Missing — add a .tex file to cv/'}</b></div>
        <div><span>Claude Code CLI</span><b class="${st.claude ? 'ok' : 'bad'}">${st.claude ? 'Installed' : 'Not found'}</b></div>
        <div><span>PDF compiler</span><b class="${st.latex ? 'ok' : 'warn'}">${st.latex ? esc(st.latex) : 'Not installed'}</b></div>
      </div>
      <div class="grid-2">
      <label class="field">
        <span>Countries you're targeting</span>
        <input id="countries" value="${esc((draft.countries || []).join(', '))}" placeholder="e.g. Pakistan, United Kingdom, Germany" />
        <small class="muted">Comma-separated. With “Only my countries” on, search shows jobs in these countries (and remote jobs open to them) and hides jobs limited to anywhere else.</small>
      </label>
      <label class="field">
        <span>Claude model for tailoring</span>
        <label class="select"><select id="model">${MODELS.map(([v, l]) => `<option value="${v}" ${draft.model === v ? 'selected' : ''}>${l}</option>`).join('')}</select>${icon('chevron')}</label>
      </label>
      <label class="field">
        <span>Hunter's voice</span>
        <div class="voice-row">
          <label class="select"><select id="voice">${(voices.length ? voices : [{ name: draft.voice || 'Daniel', lang: '' }]).map((v) => `<option value="${esc(v.name)}" ${(draft.voice || 'Daniel') === v.name ? 'selected' : ''}>${esc(v.name)}${v.lang ? ` · ${v.lang.replace('en_', '')}` : ''}</option>`).join('')}</select>${icon('chevron')}</label>
          <button type="button" class="btn" id="testVoice">${icon('volume')} Test</button>
        </div>
      </label>
      <label class="field">
        <span>Claude model for chat &amp; voice</span>
        <label class="select"><select id="chatModel">${CHAT_MODELS.map(([v, l]) => `<option value="${v}" ${(draft.chatModel ?? 'haiku') === v ? 'selected' : ''}>${l}</option>`).join('')}</select>${icon('chevron')}</label>
      </label>
      </div>
    </section>

    <section class="card settings-card">
      <div class="settings-title"><h3>${icon('briefcase')} Your application details</h3><p class="muted">Hunter types these into application forms when he auto-fills. He never guesses things that aren't here. ${suggested ? '<b class="pre">Pre-filled from your CV. Check them and Save.</b>' : ''}</p></div>
      <div class="grid-3">
        <label class="field"><span>First name</span><input data-p="firstName" type="text" value="${esc(p.firstName || '')}" placeholder="" /></label>
        <label class="field"><span>Last name</span><input data-p="lastName" type="text" value="${esc(p.lastName || '')}" placeholder="" /></label>
        <label class="field"><span>Email</span><input data-p="email" type="email" value="${esc(p.email || '')}" placeholder="" /></label>
        <label class="field"><span>Phone</span><input data-p="phone" type="text" value="${esc(p.phone || '')}" placeholder="+92 …" /></label>
        <label class="field"><span>City</span><input data-p="city" type="text" value="${esc(p.city || '')}" placeholder="" /></label>
        <label class="field"><span>Country</span><input data-p="country" type="text" value="${esc(p.country || '')}" placeholder="" /></label>
        <label class="field"><span>LinkedIn URL</span><input data-p="linkedin" type="text" value="${esc(p.linkedin || '')}" placeholder="https://linkedin.com/in/…" /></label>
        <label class="field"><span>GitHub URL</span><input data-p="github" type="text" value="${esc(p.github || '')}" placeholder="" /></label>
        <label class="field"><span>Portfolio / website</span><input data-p="portfolio" type="text" value="${esc(p.portfolio || '')}" placeholder="" /></label>
        <label class="field"><span>Current job title</span><input data-p="currentTitle" type="text" value="${esc(p.currentTitle || '')}" placeholder="e.g. Software Engineer" /></label>
        <label class="field"><span>Current company</span><input data-p="currentCompany" type="text" value="${esc(p.currentCompany || '')}" placeholder="" /></label>
        <label class="field"><span>Years of experience</span><input data-p="yearsExperience" type="text" value="${esc(p.yearsExperience || '')}" placeholder="e.g. 1" /></label>
        <label class="field"><span>Expected salary</span><input data-p="expectedSalary" type="text" value="${esc(p.expectedSalary || '')}" placeholder="e.g. PKR 250,000 / month, or USD 2,000 / month" /></label>
        <label class="field"><span>Notice period / start date</span><input data-p="noticePeriod" type="text" value="${esc(p.noticePeriod || '')}" placeholder="e.g. 1 month" /></label>
        <label class="field"><span>Willing to relocate?</span><label class="select"><select data-p="relocate">
          ${['', 'Yes', 'No', 'Depends on the role'].map((o) => `<option value="${o}" ${(p.relocate || '') === o ? 'selected' : ''}>${o || 'Not set'}</option>`).join('')}
        </select>${icon('chevron')}</label></label>
        <label class="field span-2"><span>Work authorization / visa</span><input data-p="workAuthorization" type="text" value="${esc(p.workAuthorization || '')}" placeholder="e.g. Pakistani citizen; need visa sponsorship for UK/US/EU" /></label>
        <label class="field span-3"><span>Anything else Hunter should know for forms</span><textarea data-p="extraNotes" rows="2" placeholder="e.g. Available for interviews after 5pm PKT. Prefer remote roles.">${esc(p.extraNotes || '')}</textarea></label>
      </div>
    </section>

    <section class="card settings-card">
      <div class="settings-title"><h3>LinkedIn, Indeed &amp; Glassdoor jobs</h3><p class="muted">Through <b>JSearch</b>, which searches Google for Jobs. Nothing is scraped and your LinkedIn account is never used.</p></div>
      <div class="grid-2">
        <label class="field"><span>JSearch API key <small class="muted">(RapidAPI)</small></span><input id="jsearch" type="password" value="${esc(draft.keys.jsearch || '')}" placeholder="Paste your X-RapidAPI-Key" autocomplete="off" /></label>
        <div class="field"><span>Free requests left</span>
          <div class="usage">${jsUsage()}</div>
        </div>
      </div>
      <ol class="steps-help">
        <li>Sign up free at <a href="https://rapidapi.com/auth/sign-up" target="_blank" rel="noopener">rapidapi.com</a>.</li>
        <li>Open <a href="https://rapidapi.com/letscrape-6bRBa3QguO5/api/jsearch/pricing" target="_blank" rel="noopener">JSearch → Pricing</a> and subscribe to the free <b>Basic</b> plan.</li>
        <li>Copy the <code>X-RapidAPI-Key</code> shown on the JSearch page, paste it above, then <b>Save changes</b>.</li>
      </ol>
      <p class="muted small">The free plan gives about 200 requests a month. Each Hunter search uses at most 2, and the same search is remembered for 2 hours.</p>
    </section>

    <section class="card settings-card">
      <div class="settings-title"><h3>${icon('music')} Music</h3><p class="muted">Say “Hey Hunter, play Kesariya on Spotify” or “play some lo-fi on YouTube”. Then “pause”, “next song”, “louder” or “stop the music”. Hunter lowers the music while he talks.</p></div>
      <div class="grid-2">
        <label class="field"><span>Play on, when you don't say</span>
          <label class="select"><select id="musicDefault">
            <option value="youtube" ${draft.musicDefault !== 'spotify' ? 'selected' : ''}>YouTube</option>
            <option value="spotify" ${draft.musicDefault === 'spotify' ? 'selected' : ''}>Spotify</option>
          </select>${icon('chevron')}</label>
        </label>
        <label class="field"><span>YouTube API key <small class="muted">(plays songs inside Hunter)</small></span><input id="youtube" type="password" value="${esc(draft.keys.youtube || '')}" placeholder="Optional" autocomplete="off" /></label>
        <label class="field"><span>Spotify Client ID <small class="muted">(lets Hunter press play)</small></span><input id="spotifyId" value="${esc(draft.keys.spotifyId || '')}" placeholder="Optional" autocomplete="off" /></label>
        <label class="field"><span>Spotify Client Secret</span><input id="spotifySecret" type="password" value="${esc(draft.keys.spotifySecret || '')}" placeholder="Optional" autocomplete="off" /></label>
      </div>
      <details class="how">
        <summary>How to get these free keys</summary>
        <p><b>Without keys:</b> Spotify opens its search for the song in your Spotify app, and YouTube opens search results in a new tab.</p>
        <p><b>Spotify (plays the exact song in your Spotify app):</b></p>
        <ol class="steps-help">
          <li>Go to <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noopener">developer.spotify.com/dashboard</a> and log in with your Spotify account.</li>
          <li>Click <b>Create app</b>. Any name works, e.g. “Hunter”. For Redirect URI enter <code>http://127.0.0.1:4747</code>. Tick <b>Web API</b>, then save.</li>
          <li>Open the app's <b>Settings</b> and copy the <b>Client ID</b> and <b>Client Secret</b> into the boxes above.</li>
          <li>The first time Hunter controls Spotify, macOS asks for permission. Click <b>OK</b>.</li>
        </ol>
        <p><b>YouTube (plays inside Hunter):</b></p>
        <ol class="steps-help">
          <li>Go to <a href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" target="_blank" rel="noopener">Google Cloud → YouTube Data API v3</a>, create a project if asked, and click <b>Enable</b>.</li>
          <li>Open <b>Credentials → Create credentials → API key</b>, and copy the key above.</li>
        </ol>
      </details>
    </section>

    <section class="card settings-card">
      <div class="settings-title"><h3>Company career pages</h3><p class="muted">Hunter reads these companies' public job boards directly. Find the slug in the company's careers link.</p></div>
      <table class="table compact">
        <thead><tr><th>Company</th><th>Platform</th><th>Slug</th><th></th></tr></thead>
        <tbody id="companyRows">
          ${draft.companies.map((c, i) => `<tr>
            <td><b>${esc(c.name)}</b></td>
            <td>${ATS[c.ats]}</td>
            <td><code>${esc(c.slug)}</code></td>
            <td class="row-actions"><button class="icon-btn danger" data-remove="${i}" title="Remove">${icon('trash')}</button></td>
          </tr>`).join('')}
        </tbody>
      </table>
      <form class="add-row" id="addCompany">
        <input name="name" placeholder="Company name" required />
        <label class="select"><select name="ats">${Object.entries(ATS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>${icon('chevron')}</label>
        <input name="slug" placeholder="slug" required />
        <button class="btn" type="submit">${icon('plus')} Add</button>
      </form>
      <p class="muted small" id="atsHint">Slug comes from ${ATS_HINT.greenhouse}</p>
    </section>


    <section class="card settings-card">
      <div class="settings-title"><h3>More optional API keys</h3><p class="muted">Both are free and add many more on-site jobs.</p></div>
      <div class="grid-2">
        <label class="field"><span>Adzuna App ID</span><input id="adzunaId" value="${esc(draft.keys.adzunaId)}" placeholder="e.g. 1a2b3c4d" /></label>
        <label class="field"><span>Adzuna App Key</span><input id="adzunaKey" type="password" value="${esc(draft.keys.adzunaKey)}" placeholder="••••••••" /></label>
        <label class="field"><span>Adzuna country</span><label class="select"><select id="adzunaCountry">${Object.entries(COUNTRIES).map(([k, v]) => `<option value="${k}" ${draft.keys.adzunaCountry === k ? 'selected' : ''}>${v}</option>`).join('')}</select>${icon('chevron')}</label></label>
        <label class="field"><span>Jooble API key <small class="muted">(covers Pakistan)</small></span><input id="jooble" type="password" value="${esc(draft.keys.jooble)}" placeholder="••••••••" /></label>
      </div>
      <p class="muted small">Get keys at <a href="https://developer.adzuna.com/signup" target="_blank" rel="noopener">developer.adzuna.com</a> and <a href="https://jooble.org/api/about" target="_blank" rel="noopener">jooble.org/api/about</a>.</p>
    </section>`;

  root.querySelector('#addCompany [name="ats"]').addEventListener('change', (e) => { root.querySelector('#atsHint').innerHTML = `Slug comes from ${ATS_HINT[e.target.value]}`; });
  root.querySelector('#addCompany').addEventListener('submit', (e) => {
    e.preventDefault();
    collect();
    const f = e.target;
    const slug = f.slug.value.trim().replace(/^https?:\/\/[^/]+\//, '').split(/[/?#]/)[0];
    draft.companies.push({ name: f.name.value.trim(), ats: f.ats.value, slug });
    renderSettings();
  });
  root.querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', () => {
    collect();
    draft.companies.splice(Number(b.dataset.remove), 1);
    renderSettings();
  }));
  root.querySelector('#saveSettings').addEventListener('click', save);
  root.querySelector('#testVoice').addEventListener('click', () => {
    speaker.stop();
    speaker.setVoice(root.querySelector('#voice').value);
    speaker.say('Hey boss! This is how I sound. Ready to hunt some jobs?');
  });
}

function collect() {
  const v = (id) => root.querySelector(`#${id}`)?.value ?? '';
  draft.model = v('model');
  draft.chatModel = v('chatModel');
  draft.profile = Object.fromEntries([...root.querySelectorAll('[data-p]')].map((el) => [el.dataset.p, el.value.trim()]));
  draft.voice = v('voice');
  draft.countries = v('countries').split(',').map((c) => c.trim()).filter(Boolean);
  draft.keys = { adzunaId: v('adzunaId'), adzunaKey: v('adzunaKey'), adzunaCountry: v('adzunaCountry'), jooble: v('jooble'), jsearch: v('jsearch'), youtube: v('youtube'), spotifyId: v('spotifyId'), spotifySecret: v('spotifySecret') };
  draft.musicDefault = v('musicDefault');
}

async function save() {
  collect();
  try {
    draft = await api('/api/settings', { method: 'PUT', body: draft });
    speaker.setVoice(draft.voice);
    await loadStatus();
    toast('Settings saved');
    renderSettings();
  } catch (e) {
    toast(e.message, 'error');
  }
}
