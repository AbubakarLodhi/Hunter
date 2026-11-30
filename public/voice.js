// Hunter's voice + chat: the big Hunter on Find jobs sleeps until "Hey Hunter",
// listens, replies (text + speech), and can drive the app.
import { hunterSvg, setState } from './mascot.js';
import { esc, icon, api, toast } from './lib.js';
import { setJobStatus } from './state.js';
import { searchControls, stage, hunterSays } from './views/search.js';
import { tailorJob } from './tailor.js';
import { openApplyKit } from './applykit.js';
import * as music from './music.js';
import { autofillJob } from './autofill.js';

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const WAKE = /\b(?:hey|hi|hay|hello|okay|ok|yo|a)[\s,.!]+hunters?\b/i;
const FOLLOW_UP_MS = 8000;
const PREFS_KEY = 'hunter.voice.v1';
const LOG_KEY = 'hunter.chat.v1';

const prefs = { wake: false, speak: true, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') };
let messages = JSON.parse(sessionStorage.getItem(LOG_KEY) || '[]');
let mode = 'sleep';           // sleep | listening | thinking | speaking | awake
let rec = null;
let recRunning = false;
let note = null;              // { text } while recording a voice note
let sleepTimer = null;
let busy = false;

const savePrefs = () => localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
const saveLog = () => sessionStorage.setItem(LOG_KEY, JSON.stringify(messages.slice(-40)));
const $ = (id) => document.getElementById(id);

// ---------------- UI ----------------
// Hunter lives on the Find jobs page. His chat (conversation, input, voice controls) sits
// under the big sleeping Hunter, and moves into the small Hunter banner once results show.
let consoleEl = null;

export function initVoice() {
  consoleEl = document.createElement('div');
  consoleEl.className = 'console';
  consoleEl.innerHTML = `
    <div class="caption" id="userCaption" aria-live="polite"></div>
    <form class="chat-input" id="chatForm" autocomplete="off">
      <button type="button" class="icon-btn mic" id="micBtn" title="Voice note: click, speak, click again to send" ${SR ? '' : 'hidden'}>${icon('mic')}</button>
      <input id="chatText" placeholder="Talk to Hunter — e.g. “find remote Laravel jobs in the UK”" />
      <button type="submit" class="icon-btn send" title="Send">${icon('send')}</button>
    </form>
    <div class="console-bar">
      <label class="wake-row ${SR ? '' : 'off'}" title="${SR ? 'Keeps the microphone on and listens for “Hey Hunter”' : 'Voice needs Chrome or Safari'}">
        <input type="checkbox" id="wakeToggle" ${prefs.wake && SR ? 'checked' : ''} ${SR ? '' : 'disabled'} />
        <span class="switch"></span>
        <span>${SR ? 'Wake on “Hey Hunter”' : 'Voice needs Chrome or Safari'}</span>
        <i class="mic-dot" id="micDot" title="Microphone is on"></i>
      </label>
      <span class="console-status" id="dockStatus"></span>
      <button type="button" class="icon-btn" id="speakBtn" title="Read replies aloud">${icon('volume')}</button>
    </div>`;

  music.mountMusicBar(consoleEl);
  consoleEl.querySelector('#speakBtn').addEventListener('click', () => {
    prefs.speak = !prefs.speak; savePrefs(); renderChrome();
    if (!prefs.speak) speaker.stop();
    toast(prefs.speak ? 'Hunter will speak his replies' : 'Hunter will reply in text only');
  });
  consoleEl.querySelector('#wakeToggle').addEventListener('change', (e) => setWake(e.target.checked));
  consoleEl.querySelector('#chatForm').addEventListener('submit', (e) => {
    e.preventDefault();
    if (note) return finishNote();
    const input = consoleEl.querySelector('#chatText');
    const text = input.value.trim();
    if (text) { input.value = ''; send(text, 'text'); }
  });
  consoleEl.querySelector('#micBtn').addEventListener('click', () => (note ? finishNote() : startNote()));
  consoleEl.querySelector('#chatText').addEventListener('focus', () => { if (mode === 'sleep') { setMode('awake'); hunterSays('Hey boss! What can I do for you?'); } });

  // Clicking Hunter (big or small) wakes him up.
  const poke = () => {
    if (mode === 'speaking') { speaker.stop(); return; }
    if (mode === 'sleep') {
      chime();
      setMode('awake');
      hunterSays('I’m up, boss! Ask me anything, or tap the mic.');
      speaker.say('I’m up, boss!');
      speaker.drain().then(() => { if (mode === 'speaking') setMode('awake'); });
    }
    consoleEl.querySelector('#chatText').focus();
  };
  $('heroMascot')?.addEventListener('click', poke);
  $('track')?.addEventListener('click', poke);

  // Move the chat between the big Hunter and the results banner.
  const watch = new MutationObserver(placeConsole);
  for (const id of ['hero', 'stage']) if ($(id)) watch.observe($(id), { attributes: true, attributeFilter: ['hidden'] });
  placeConsole();

  setMode('sleep');
  if (prefs.wake && SR) startRec();
}

function placeConsole() {
  const slot = $('hero') && !$('hero').hidden ? $('consoleHome') : $('consoleStage');
  if (slot && consoleEl.parentElement !== slot) slot.append(consoleEl);
}

function focusHunter() {
  if (location.hash && !location.hash.startsWith('#/search')) location.hash = '#/search';
  placeConsole();
}

const STATUS = {
  sleep: () => (prefs.wake ? 'Sleeping · say “Hey Hunter”' : 'Sleeping'),
  awake: () => 'Awake',
  listening: () => (note ? 'Recording… tap the mic to send' : 'Listening…'),
  thinking: () => 'Thinking…',
  speaking: () => `Speaking · ${TONE_LABEL[speaker.tone] || 'cheerful'}`,
};
const FACE = { sleep: 'sleep', awake: 'idle', listening: 'listening', thinking: 'writing', speaking: 'talking' };
const IDLE_SLEEP_MS = 60000;

function setMode(m) {
  mode = m;
  clearTimeout(sleepTimer);
  document.body.dataset.hunter = m;
  if ($('heroHunter')) setState($('heroHunter'), FACE[m]);
  // The small banner Hunter follows the voice state unless he's busy searching or writing a CV.
  if ($('hunter') && !$('stage')?.hidden && !searchControls.stageBusy()) setState($('hunter'), FACE[m]);
  if (m === 'awake') sleepTimer = setTimeout(goToSleep, IDLE_SLEEP_MS);
  renderChrome();
}

function goToSleep() {
  setMode('sleep');
  hunterSays('Zzz… Say “Hey Hunter”, or type below to wake me up.');
}

function renderChrome() {
  if (!consoleEl) return;
  $('dockStatus').textContent = STATUS[mode]();
  $('speakBtn').innerHTML = icon(prefs.speak ? 'volume' : 'volumeOff');
  $('speakBtn').classList.toggle('on', prefs.speak);
  $('micBtn').classList.toggle('rec', Boolean(note));
  $('micDot').classList.toggle('on', recRunning);
}

// What you said shows briefly as a caption, then fades. Hunter answers in his bubble.
let captionTimer = null;
function showCaption(text, { live = false, via = 'text' } = {}) {
  const el = $('userCaption');
  if (!el) return;
  clearTimeout(captionTimer);
  el.innerHTML = text ? `${via === 'voice' ? icon('mic') : ''}<span>${esc(text)}</span>` : '';
  el.classList.toggle('live', live);
  el.classList.remove('fade');
  el.classList.toggle('show', Boolean(text));
  if (text && !live) {
    captionTimer = setTimeout(() => {
      el.classList.add('fade');
      captionTimer = setTimeout(() => el.classList.remove('show', 'fade'), 650);
    }, 3500);
  }
}

// ---------------- Talking to Claude ----------------
async function send(text, via) {
  if (busy) return toast('Hunter is still thinking…', 'error');
  busy = true;
  focusHunter();
  speaker.stop();
  messages.push({ role: 'user', content: text, via });
  showCaption(text, { via });

  // "Bye", "goodnight", "go to sleep"… → say goodbye and sleep, no need to ask Claude.
  if (isGoodbye(text)) {
    pauseRec();
    const bye = FAREWELLS[Math.floor(Math.random() * FAREWELLS.length)];
    setTone('calm');
    messages.push({ role: 'hunter', content: bye });
    saveLog();
    hunterSays(bye);
    busy = false;
    speaker.say(bye);
    await speaker.drain();
    return afterReply({ sleep: true });
  }

  pauseRec();
  setMode('thinking');
  hunterSays('On it, boss…');

  // A live Hunter message that fills in as words stream from Claude.
  const live = { role: 'hunter', content: '' };
  let spokenUpTo = 0;
  const speakNewSentences = (final) => {
    const rest = live.content.slice(spokenUpTo);
    const re = /[^.!?]+[.!?]+(?=\s|$)/g;
    let m, last = 0;
    while ((m = re.exec(rest))) {
      if (!final && m.index + m[0].length >= rest.length) break; // the sentence may still be growing
      speaker.say(m[0].trim());
      last = m.index + m[0].length;
    }
    if (final && rest.slice(last).trim()) { speaker.say(rest.slice(last).trim()); last = rest.length; }
    spokenUpTo += last;
  };

  let action = null;
  try {
    const page = (location.hash.replace('#/', '') || 'search').split('?')[0];
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: messages.map(({ role, content }) => ({ role, content })), context: { page, ...searchControls.context() } }),
    });
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = '', done = false;
    while (!done) {
      const r = await reader.read();
      if (r.done) break;
      buf += r.value;
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const ev = JSON.parse(buf.slice(0, nl));
        buf = buf.slice(nl + 1);
        if (ev.type === 'tone') {
          setTone(ev.tone);
        } else if (ev.type === 'delta') {
          if (!messages.includes(live)) { messages.push(live); busy = false; }
          live.content = ev.text.trim();
          hunterSays(live.content);
          speakNewSentences(false);
        } else if (ev.type === 'done') {
          if (ev.tone) setTone(ev.tone);
          if (!messages.includes(live)) messages.push(live);
          live.content = ev.reply;
          action = ev.action;
          done = true;
        } else if (ev.type === 'fail') {
          throw new Error(ev.error);
        }
      }
    }
    if (!done) throw new Error('The server stopped before finishing.');
    hunterSays(live.content);
    speakNewSentences(true);
    if (action?.type !== 'sleep') runAction(action).catch((e) => toast(e.message, 'error'));
  } catch (e) {
    if (!messages.includes(live)) messages.push(live);
    live.content = `Sorry boss, something went wrong: ${e.message}`;
    hunterSays(live.content);
    speaker.say(live.content);
  }
  busy = false;
  saveLog();
  await speaker.drain();
  afterReply({ sleep: action?.type === 'sleep' });
}

const GOODBYE = /^(?:(?:ok(?:ay)?|alright|right|thanks?|thank you|just|please|now|you can|you can just)[\s,]+){0,2}(?:bye(?:[\s-]?bye)?|good\s?bye|good\s?night|nighty?\s?night|night|see (?:you|ya)(?: later| tomorrow)?|later|go (?:to )?sleep|sleep(?: now)?|take (?:a |some )?(?:sleep|rest|nap|break)|that'?s (?:it|all)(?: for (?:now|today))?|we'?re done|i'?m done|stop listening)(?:[\s,]+(?:hunter|boss|buddy|now|for now|for today|then))*[\s.!]*$/i;
const isGoodbye = (t) => GOODBYE.test(t.trim().replace(/^(?:hey|hi|ok(?:ay)?)?[\s,]*hunters?[\s,]*/i, ''));
const FAREWELLS = [
  'Goodnight, boss! Wake me up whenever you need me.',
  'Bye, boss! I’ll be right here, napping.',
  'Okay boss, catching some sleep. Just say Hey Hunter.',
  'See you later, boss! Going to sleep now.',
];

function afterReply({ sleep = false } = {}) {
  if (sleep) {
    // Back to sleep. With wake-word on he still listens, but only for "Hey Hunter".
    goToSleep();
    resumeRec();
    return;
  }
  if (prefs.wake && SR) {
    // Stay awake for a follow-up without needing "Hey Hunter" again.
    setMode('listening');
    resumeRec();
    sleepTimer = setTimeout(() => setMode('awake'), FOLLOW_UP_MS);
  } else {
    setMode('awake');
    resumeRec();
  }
}

const tick = () => new Promise((r) => setTimeout(r, 60));

async function runAction(a) {
  if (!a?.type) return;
  const goSearch = async () => { if (!location.hash.startsWith('#/search') && location.hash) { location.hash = '#/search'; await tick(); } };
  switch (a.type) {
    case 'open_page':
      location.hash = `#/${['search', 'tracker', 'cvs', 'settings'].includes(a.page) ? a.page : 'search'}`;
      return;
    case 'search':
      await goSearch();
      return searchControls.search(a);
    case 'play_music': {
      const r = await music.play(a.query, a.platform);
      if (r.mode === 'link') toast(r.platform === 'youtube' ? 'Opened YouTube. Add a YouTube key in Settings so I can play songs right here.' : 'Opened Spotify in the browser.');
      return;
    }
    case 'music':
      return music.control(a.command);
    case 'select_job':
      await goSearch();
      if (!searchControls.selectNumber(a.number)) toast(`There's no job number ${a.number} in the list.`, 'error');
      return;
  }
  const job = searchControls.selectedJob();
  if (!job) return toast('Select a job first.', 'error');
  if (a.type === 'tailor_cv') return tailorJob(job, { onStage: stage });
  if (a.type === 'apply_kit') return openApplyKit(job, { onStage: stage });
  if (a.type === 'autofill') return autofillJob(job, { onStage: stage });
  if (a.type === 'set_status' && a.status) { await setJobStatus(job, a.status); return toast(`Marked as ${a.status}`); }
  if (a.type === 'open_post') window.open(job.url, '_blank', 'noopener');
}

// ---------------- Feelings ----------------
// Claude reads your mood and picks a tone; Hunter's voice and face follow it.
const TONE_VOICE = {
  cheerful: { rate: 1.05, pitch: 1.08, say: 188 },
  excited:  { rate: 1.16, pitch: 1.25, say: 210 },
  playful:  { rate: 1.1,  pitch: 1.2,  say: 198 },
  calm:     { rate: 0.95, pitch: 1.0,  say: 172 },
  gentle:   { rate: 0.88, pitch: 0.94, say: 160, volume: 0.9 },
  serious:  { rate: 0.98, pitch: 0.9,  say: 180 },
};
const TONE_LABEL = { cheerful: 'cheerful', excited: 'excited!', playful: 'playful', calm: 'calm', gentle: 'gentle', serious: 'serious' };
function setTone(t) {
  if (!TONE_VOICE[t]) return;
  speaker.setTone(t);
  document.body.dataset.tone = t;
}

// ---------------- Speech out ----------------
// Sentences are spoken one after another as they stream in. The browser's own voice is
// instant; if it can't start (blocked or missing), Hunter falls back to the Mac's `say` voice.
const speaker = (() => {
  const queue = [];
  let playing = false;
  let waiters = [];
  let current = null;            // { stop() }
  let browserVoiceBroken = !('speechSynthesis' in window);
  let warnedBlocked = false;
  let wanted = 'Daniel';
  let tone = 'cheerful';
  api('/api/settings').then((s) => { wanted = s.voice || wanted; }).catch(() => {});

  const pickVoice = () => {
    const vs = speechSynthesis.getVoices().filter((v) => v.lang?.startsWith('en'));
    return vs.find((v) => v.name === wanted) || vs.find((v) => v.name.startsWith(wanted)) ||
      ['Daniel', 'Samantha', 'Google UK English Male', 'Google US English'].map((n) => vs.find((v) => v.name.includes(n))).find(Boolean) || vs[0] || null;
  };

  const viaBrowser = (text) => new Promise((resolve, reject) => {
    const u = new SpeechSynthesisUtterance(text);
    const v = pickVoice();
    if (v) u.voice = v;
    const tv = TONE_VOICE[tone] || TONE_VOICE.cheerful;
    u.rate = tv.rate;
    u.pitch = tv.pitch;
    u.volume = tv.volume ?? 1;
    let started = false;
    const watchdog = setTimeout(() => { if (!started) { speechSynthesis.cancel(); reject(new Error('no-start')); } }, 1600);
    u.onstart = () => { started = true; };
    // Chrome sometimes drops the "end" event; never wait longer than the sentence could take.
    const maxMs = 4000 + text.split(/\s+/).length * 600;
    const safety = setTimeout(() => { if (!speechSynthesis.speaking) resolve(); else setTimeout(resolve, 3000); }, maxMs);
    u.onend = () => { clearTimeout(watchdog); clearTimeout(safety); resolve(); };
    u.onerror = (e) => { clearTimeout(watchdog); clearTimeout(safety); e.error === 'interrupted' || e.error === 'canceled' ? resolve() : reject(new Error(e.error)); };
    current = { stop: () => speechSynthesis.cancel(), u }; // holding `u` stops Chrome garbage-collecting it mid-sentence
    speechSynthesis.speak(u);
  });

  const fetched = new Map(); // prefetch server audio so there are no gaps
  const audioFor = (text) => {
    if (!fetched.has(text)) {
      fetched.set(text, fetch(`/api/tts?text=${encodeURIComponent(text)}&rate=${(TONE_VOICE[tone] || TONE_VOICE.cheerful).say}`)
        .then((r) => (r.ok ? r.blob() : Promise.reject(new Error('tts failed')))));
    }
    return fetched.get(text);
  };
  const viaServer = async (text) => {
    const blob = await audioFor(text);
    fetched.delete(text);
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    current = { stop: () => { audio.pause(); audio.dispatchEvent(new Event('ended')); } };
    await new Promise((resolve, reject) => {
      audio.onended = resolve;
      audio.onerror = () => reject(new Error('audio error'));
      audio.play().catch(reject);
    }).finally(() => URL.revokeObjectURL(url));
  };

  async function pump() {
    if (playing) return;
    playing = true;
    await music.duck(true);          // lower the music while Hunter talks
    while (queue.length) {
      const text = queue.shift();
      if (browserVoiceBroken && queue[0]) audioFor(queue[0]); // prefetch the next sentence
      setMode('speaking');
      try {
        if (!browserVoiceBroken) {
          try { await viaBrowser(text); continue; } catch { browserVoiceBroken = true; }
        }
        await viaServer(text);
      } catch (e) {
        if (e?.name === 'NotAllowedError' && !warnedBlocked) {
          warnedBlocked = true;
          toast('Click anywhere on the page once so Hunter is allowed to talk.', 'error');
        }
      }
    }
    current = null;
    playing = false;
    music.duck(false);
    waiters.splice(0).forEach((w) => w());
  }

  return {
    say(text) {
      if (!prefs.speak || !text) return;
      queue.push(text);
      if (browserVoiceBroken) audioFor(text);
      pump();
    },
    drain() { return playing || queue.length ? new Promise((r) => waiters.push(r)) : Promise.resolve(); },
    stop() { queue.length = 0; fetched.clear(); current?.stop(); },
    setVoice(name) { wanted = name; },
    setTone(t) { if (TONE_VOICE[t]) tone = t; },
    get tone() { return tone; },
  };
})();
if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = () => {};
export { speaker };

// ---------------- Speech in ----------------
function setWake(on) {
  if (on && !localStorage.getItem('hunter.voice.consent')) {
    const ok = confirm('“Hey Hunter” keeps your microphone on while this page is open.\n\nYour browser turns speech into text using its own speech service (Google in Chrome, Apple in Safari), so audio is sent to them while listening.\n\nTurn it on?');
    if (!ok) { $('wakeToggle').checked = false; return; }
    localStorage.setItem('hunter.voice.consent', '1');
  }
  prefs.wake = on;
  savePrefs();
  if (on) { startRec(); toast('Say “Hey Hunter” to wake me up'); } else { stopRec(); }
  setMode(mode === 'sleep' ? 'sleep' : 'awake');
}

const wantRec = () => (prefs.wake || note) && mode !== 'thinking' && mode !== 'speaking';
let paused = false;

function startRec() {
  if (!SR || recRunning) return;
  rec = new SR();
  rec.lang = navigator.language?.startsWith('en') ? navigator.language : 'en-US';
  rec.continuous = true;
  rec.interimResults = true;
  rec.onresult = onResult;
  rec.onstart = () => { recRunning = true; renderChrome(); };
  rec.onend = () => {
    recRunning = false;
    renderChrome();
    if (!paused && wantRec()) setTimeout(() => wantRec() && !paused && startRec(), 300);
  };
  rec.onerror = (e) => {
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
      prefs.wake = false; savePrefs(); $('wakeToggle').checked = false; note = null;
      toast('Microphone access is blocked. Allow it in the browser’s site settings.', 'error');
    } else if (e.error === 'network' || e.error === 'language-not-supported') {
      prefs.wake = false; savePrefs(); $('wakeToggle').checked = false; note = null;
      toast('Speech recognition isn’t available in this browser. Open Hunter in Chrome or Safari.', 'error');
    }
    renderChrome();
  };
  try { rec.start(); } catch { /* already starting */ }
}

function stopRec() { paused = false; try { rec?.abort(); } catch { /* ignore */ } recRunning = false; renderChrome(); }
function pauseRec() { paused = true; try { rec?.abort(); } catch { /* ignore */ } }
function resumeRec() { paused = false; if (wantRec()) startRec(); }

function onResult(e) {
  for (let i = e.resultIndex; i < e.results.length; i++) {
    const r = e.results[i];
    const text = r[0].transcript.trim();
    if (!text) continue;

    if (note) {                                    // voice note: collect everything
      if (r.isFinal) note.text = `${note.text} ${text}`.trim();
      $('chatText').value = `${note.text} ${r.isFinal ? '' : text}`.trim();
      continue;
    }

    if (mode === 'sleep' || mode === 'awake') {
      const m = text.match(WAKE);
      if (!m) continue;
      const rest = text.slice(m.index + m[0].length).replace(/^[\s,.!]+/, '').trim();
      wake();
      if (r.isFinal) {
        greetPending = false;
        if (rest.split(/\s+/).length >= 2) send(rest, 'voice');   // "Hey Hunter, find me jobs"
        else greet();                                               // just "Hey Hunter"
      }
      continue;
    }

    if (mode === 'listening') {
      clearTimeout(sleepTimer);
      const cmd = text.replace(WAKE, '').replace(/^[\s,.!]+/, '').trim();
      if (cmd) showCaption(cmd, { live: !r.isFinal, via: 'voice' });
      if (r.isFinal) {
        const wasGreeting = greetPending;
        greetPending = false;
        if (cmd) send(cmd, 'voice');
        else if (wasGreeting) greet();                 // you said only "Hey Hunter" and paused
        else sleepTimer = setTimeout(() => setMode('sleep'), FOLLOW_UP_MS);
      }
    }
  }
}

let greetPending = false;

// Wake up visually right away; the spoken "Yes, boss?" waits until you pause, so Hunter
// never talks over a command that follows "Hey Hunter".
function wake() {
  chime();
  focusHunter();
  setMode('listening');
  greetPending = true;
  hunterSays('Yes, boss? I’m listening…');
  sleepTimer = setTimeout(() => { greetPending = false; setMode('awake'); }, FOLLOW_UP_MS);
}

const GREETINGS = ['Yes, boss?', 'Yes boss, I’m listening.', 'Hey boss! What do you need?', 'At your service, boss.'];
async function greet() {
  setTone('cheerful');
  const line = GREETINGS[Math.floor(Math.random() * GREETINGS.length)];
  hunterSays(line);
  pauseRec();                    // don't let the mic hear Hunter's own voice
  speaker.say(line);
  await speaker.drain();
  setMode('listening');
  resumeRec();
  sleepTimer = setTimeout(() => setMode('awake'), FOLLOW_UP_MS);
}

function startNote() {
  note = { text: '' };
  $('chatText').value = '';
  focusHunter();
  setMode('listening');
  hunterSays('Go ahead, boss, I’m recording…');
  if (recRunning) return;   // wake listening already running; reuse it
  startRec();
}

function finishNote() {
  const text = (note?.text || $('chatText').value).trim();
  note = null;
  $('chatText').value = '';
  if (!prefs.wake) stopRec();
  if (text) send(text, 'voice');
  else { setMode('awake'); toast('I didn’t catch anything. Try again?', 'error'); }
}

let audioCtx = null;
function chime() {
  try {
    audioCtx ||= new AudioContext();
    const t = audioCtx.currentTime;
    [[880, 0], [1320, 0.09]].forEach(([f, d]) => {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.frequency.value = f;
      o.type = 'sine';
      g.gain.setValueAtTime(0.0001, t + d);
      g.gain.exponentialRampToValueAtTime(0.12, t + d + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.18);
      o.connect(g).connect(audioCtx.destination);
      o.start(t + d);
      o.stop(t + d + 0.2);
    });
  } catch { /* audio not available */ }
}
