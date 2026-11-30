// Hunter's "brain" for chat and voice.
// One Claude Code session is kept running in the background (stream-json in/out), so each
// reply skips start-up time and streams word by word. It uses your Claude subscription.

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { ROOT } from './paths.js';
import { findCv } from './tailor.js';
import { getTracker, getSettings } from './store.js';

const MAX_TURNS = 40; // start a fresh session now and then so context stays small

function cvBody(tex = '') {
  const i = tex.indexOf('\\begin{document}');
  return (i >= 0 ? tex.slice(i) : tex).slice(0, 9000);
}

function systemPrompt(cvText, settings) {
  return `You are Hunter, a friendly little pixel-art job-hunting agent who lives in the user's local job app.
You are usually spoken to by voice and your reply is read aloud, so:
- Always call the user "boss" (e.g. "On it, boss!", "Here's what I found, boss."). Use it naturally, once per reply.
- Reply in 1-3 short sentences (under 50 words), warm, loyal and a little playful. Plain text only: no markdown, lists, emojis or URLs.
- If you take an action, say briefly what you're doing ("Searching remote Laravel jobs in the UK now.").
- About the user, use ONLY facts from their CV below. Never invent experience.
- You never press Submit on an application. If asked to apply: for most jobs use the "autofill" action (you open the form in Chrome and fill it, they review and click Submit); for LinkedIn or Indeed links use "apply_kit" instead, since those sites ban automated applying.
- Questions about a job: answer from the selected job in the app state you receive with each message.
- If a request needs a selected job but none is selected, ask which one (by its number).

FEELINGS — notice the user's mood from what they say (stressed, tired, sad, frustrated, happy, excited, nervous, bored, neutral) and respond like a caring friend: acknowledge it briefly, then help. Pick the voice TONE that fits:
- gentle  → user is sad, stressed, rejected, tired or anxious (soft, slower, reassuring)
- calm    → user is frustrated or angry (steady, patient)
- excited → user shares good news (interview, offer!) or is hyped
- cheerful→ normal friendly chat (default)
- playful → user is joking or relaxed
- serious → important/practical details (deadlines, salary, visa)

FORMAT — every reply has exactly three parts:
1) a first line: TONE: <gentle|calm|excited|cheerful|playful|serious>
2) your spoken text
3) a final line that starts with ACTION: and holds one JSON action or null.
Example:
TONE: cheerful
Sure boss, searching remote Laravel jobs in the UK now.
ACTION: {"type":"search","keywords":"laravel","location":"United Kingdom","workMode":"remote"}

Actions:
- {"type":"search","keywords":"comma, separated, terms","location":"","workMode":"any|remote|hybrid|onsite","days":"|1|3|7|14|30","level":"any|junior|mid|senior"}
    Only include fields the user asked to change. Empty location = all of the user's countries.
- {"type":"select_job","number":N}     N = number in the visible results list
- {"type":"tailor_cv"}                 for the selected job
- {"type":"apply_kit"}                 for the selected job
- {"type":"autofill"}                  fill the selected job's application form in Chrome (user clicks Submit)
- {"type":"set_status","status":"saved|applied|interview|offer|rejected"}   selected job; "applied" ONLY if the user says they applied
- {"type":"open_post"}                 open the selected job's original post
- {"type":"open_page","page":"search|tracker|cvs|settings"}
- {"type":"sleep"}                     when the user says goodbye, goodnight, thanks-that's-all, or tells you to rest/sleep — reply with a short goodbye
- {"type":"play_music","query":"song and/or artist","platform":"spotify|youtube|"}
    When the user asks to play a song, artist, playlist or kind of music. platform only if they named one, else "".
    If they ask for music to match a mood ("play something relaxing"), choose a fitting well-known song or genre query.
- {"type":"music","command":"pause|resume|next|previous|stop|louder|quieter"}   control what's playing

The user's target countries: ${(settings.countries || []).join(', ')}

=== USER'S CV (LaTeX) ===
${cvBody(cvText)}`;
}

function stateBlock(context, tracker) {
  const jobs = (context?.jobs || []).slice(0, 20)
    .map((j) => `${j.n}. ${j.title} — ${j.company} — ${j.location || '?'} — ${j.workMode} — match ${j.score}`).join('\n');
  const sel = context?.selected;
  const tracked = Object.values(tracker).slice(0, 15)
    .map((e) => `- ${e.job.title} — ${e.job.company}: ${e.status}${e.cv ? ', CV tailored' : ''}${e.kit ? ', apply kit ready' : ''}`).join('\n');
  return `[APP STATE — current, replaces any earlier state]
Page: ${context?.page || 'search'}
Search filters: ${JSON.stringify(context?.filters || {})}
Visible results (${context?.total ?? 0}):
${jobs || '(no results yet)'}
Selected job: ${sel ? `${sel.title} — ${sel.company} — ${sel.location} — ${sel.workMode}${sel.salary ? ' — ' + sel.salary : ''}
${String(sel.description || '').slice(0, 2500)}` : '(none)'}
Tracked applications:
${tracked || '(none)'}`;
}

// ---------- the background session ----------
class Session {
  constructor(key, system, model) {
    this.key = key;
    this.turns = 0;
    this.queue = Promise.resolve();
    this.current = null;
    this.buf = '';
    this.dead = false;
    const env = { ...process.env };
    delete env.ANTHROPIC_API_KEY; // use the Claude subscription login
    const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
      '--include-partial-messages', '--tools', '', '--no-session-persistence', '--strict-mcp-config',
      '--system-prompt', system];
    if (model) args.push('--model', model);
    this.proc = spawn('claude', args, { cwd: ROOT, env });
    this.proc.stdout.on('data', (d) => this.onData(d));
    this.proc.stderr.on('data', () => {});
    this.proc.on('error', (e) => this.fail(e));
    this.proc.on('exit', (code) => this.fail(new Error(`Claude session ended (code ${code}).`)));
  }

  fail(err) {
    this.dead = true;
    if (this.current) { this.current.reject(err); this.current = null; }
  }

  onData(chunk) {
    this.buf += chunk;
    let i;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i);
      this.buf = this.buf.slice(i + 1);
      let e;
      try { e = JSON.parse(line); } catch { continue; }
      const cur = this.current;
      if (!cur) continue;
      if (e.type === 'stream_event' && e.event?.delta?.type === 'text_delta') {
        cur.text += e.event.delta.text;
        cur.onDelta(cur.text);
      } else if (e.type === 'result') {
        this.current = null;
        if (e.is_error) cur.reject(new Error(e.result || 'Claude returned an error.'));
        else cur.resolve(e.result || cur.text);
      }
    }
  }

  ask(text, onDelta) {
    const run = () => new Promise((resolve, reject) => {
      if (this.dead) return reject(new Error('Claude session is not running.'));
      this.turns++;
      const timer = setTimeout(() => { this.proc.kill(); reject(new Error('Hunter took too long to answer.')); }, 90000);
      this.current = {
        text: '', onDelta,
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      };
      this.proc.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text }] } }) + '\n');
    });
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => {});
    return p;
  }

  close() { this.dead = true; try { this.proc.kill(); } catch { /* ignore */ } }
}

let session = null;

async function getSession() {
  const [cv, settings] = await Promise.all([findCv(), getSettings()]);
  const system = systemPrompt(cv?.text || '', settings);
  const key = createHash('sha1').update(system + '|' + (settings.chatModel || '')).digest('hex');
  if (!session || session.dead || session.key !== key || session.turns >= MAX_TURNS) {
    session?.close();
    session = new Session(key, system, settings.chatModel);
    session.fresh = true;
  }
  return session;
}

/** Start the session early so the first question is fast too. */
export function warmUp() {
  getSession().catch(() => {});
}

// Hide the leading "TONE: x" line and the trailing "ACTION: ..." line from what we show/speak.
const MARK = 'ACTION:';
const TONES = ['gentle', 'calm', 'excited', 'cheerful', 'playful', 'serious'];
function splitTone(text) {
  const t = text.replace(/^\s+/, '');
  if (!t) return { tone: null, rest: '', pending: true };
  if (!'TONE:'.startsWith(t.slice(0, 5).toUpperCase()) && !t.toUpperCase().startsWith('TONE:')) return { tone: null, rest: text, pending: false };
  const nl = t.indexOf('\n');
  if (nl < 0) return { tone: null, rest: '', pending: true };   // still receiving the TONE line
  const word = t.slice(5, nl).trim().toLowerCase();
  return { tone: TONES.includes(word) ? word : 'cheerful', rest: t.slice(nl + 1), pending: false };
}
function visiblePart(text) {
  const i = text.indexOf(MARK);
  if (i >= 0) return text.slice(0, i);
  for (let k = Math.min(MARK.length - 1, text.length); k > 0; k--) {
    if (MARK.startsWith(text.slice(-k))) return text.slice(0, -k);
  }
  return text;
}

function parseAction(text) {
  const i = text.lastIndexOf(MARK);
  if (i < 0) return null;
  const raw = text.slice(i + MARK.length).trim();
  if (!raw || raw.startsWith('null')) return null;
  try { return JSON.parse(raw.slice(0, raw.lastIndexOf('}') + 1)); } catch { return null; }
}

/**
 * body: { messages:[{role,content}], context }
 * onDelta(visibleTextSoFar) is called as words arrive.
 */
export async function chat(body, onDelta = () => {}, onTone = () => {}) {
  const s = await getSession();
  const tracker = await getTracker();
  const msgs = body.messages || [];
  const userText = String(msgs.at(-1)?.content || '');

  // A brand-new session gets the recent conversation so Hunter keeps context.
  let recap = '';
  if (s.fresh) {
    s.fresh = false;
    const earlier = msgs.slice(-9, -1);
    if (earlier.length) {
      recap = `[EARLIER IN THIS CONVERSATION]\n${earlier.map((m) => `${m.role === 'user' ? 'User' : 'Hunter'}: ${String(m.content).slice(0, 600)}`).join('\n')}\n\n`;
    }
  }

  const prompt = `${recap}${stateBlock(body.context, tracker)}\n\n[USER SAYS]\n${userText}`;
  let shown = '';
  let tone = null;
  const full = await s.ask(prompt, (text) => {
    const parts = splitTone(text);
    if (parts.pending) return;
    if (parts.tone && !tone) { tone = parts.tone; onTone(tone); }
    const vis = visiblePart(parts.rest);
    if (vis.length > shown.length) { shown = vis; onDelta(vis); }
  });
  const parts = splitTone(full);
  tone ||= parts.tone || 'cheerful';
  const reply = visiblePart(parts.rest).trim() || 'Done.';
  return { reply, tone, action: parseAction(full) };
}
