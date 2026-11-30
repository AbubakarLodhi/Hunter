import express from 'express';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, OUT_DIR } from './paths.js';
import { searchJobs } from './search.js';
import { SOURCES, jsearchUsage } from './sources.js';
import { getSettings, saveSettings, getTracker, updateTracker, removeFromTracker, STATUSES } from './store.js';
import { findCv, tailorCv, tools, listHistory } from './tailor.js';
import { buildApplyKit, writeCoverLetter } from './applykit.js';
import { chat, warmUp } from './chat.js';
import { speechWav, listVoices } from './tts.js';
import { playMusic, spotifyControl } from './music.js';
import { autofill } from './autofill.js';
import { suggestProfile } from './profile.js';

if (fs.existsSync(path.join(ROOT, '.env'))) process.loadEnvFile(path.join(ROOT, '.env'));

const PORT = Number(process.env.PORT) || 4747;
const app = express();
const jobCache = new Map();
let busy = false; // one Claude job at a time

app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(ROOT, 'public')));
app.use('/output', express.static(OUT_DIR));

const wrap = (fn) => (req, res) => fn(req, res).catch((err) => res.status(400).json({ error: err.message }));

app.get('/api/status', wrap(async (_req, res) => {
  const [cv, settings] = await Promise.all([findCv(), getSettings()]);
  res.json({
    cv: cv ? cv.file : null,
    countries: settings.countries,
    ...tools(),
    statuses: STATUSES,
    sources: SOURCES.map((s) => ({
      key: s.key, name: s.name, group: s.group, home: s.home, modes: s.modes, note: s.note || '',
      available: !s.enabled || s.enabled(settings), needsKey: Boolean(s.needsKey),
    })),
    jsearch: jsearchUsage,
  });
}));

// ---------- search (Server-Sent Events so Hunter can narrate progress) ----------
app.get('/api/search', async (req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  const send = (type, payload) => res.write(`event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`);
  const filters = { ...req.query, sources: req.query.sources ? String(req.query.sources).split(',') : [] };
  try {
    const jobs = await searchJobs(filters, await getSettings(), send);
    for (const j of jobs) jobCache.set(j.id, j);
    send('done', { jobs });
  } catch (err) {
    send('fail', { error: err.message });
  }
  res.end();
});

// ---------- CV tailoring (newline-delimited JSON stream) ----------
app.post('/api/tailor', async (req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-cache' });
  const send = (type, payload) => res.write(JSON.stringify({ type, ...payload }) + '\n');
  const id = req.body?.id;
  const job = jobCache.get(id) || (await getTracker())[id]?.job;
  if (!job) {
    send('fail', { error: 'Job not found. Run the search again.' });
    return res.end();
  }
  if (busy) {
    send('fail', { error: 'Hunter is busy with another job. Wait for it to finish.' });
    return res.end();
  }
  busy = true;
  try {
    const settings = await getSettings();
    const result = await tailorCv(job, { model: settings.model }, send);
    const entry = (await getTracker())[id];
    await updateTracker(id, { job, status: entry?.status || 'saved', cv: result });
    send('done', { result });
  } catch (err) {
    send('fail', { error: err.message });
  } finally {
    busy = false;
  }
  res.end();
});

// ---------- Apply kit (cover letter, answers, checklist, follow-up) ----------
app.post('/api/applykit', async (req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-cache' });
  const send = (type, payload) => res.write(JSON.stringify({ type, ...payload }) + '\n');
  const id = req.body?.id;
  const entry = (await getTracker())[id];
  const job = jobCache.get(id) || entry?.job;
  if (!job) {
    send('fail', { error: 'Job not found. Run the search again.' });
    return res.end();
  }
  if (busy) {
    send('fail', { error: 'Hunter is busy with another job. Wait for it to finish.' });
    return res.end();
  }
  busy = true;
  try {
    const settings = await getSettings();
    const kit = await buildApplyKit(job, entry, { model: settings.model }, send);
    await updateTracker(id, { job, status: entry?.status || 'saved', kit });
    send('done', { kit });
  } catch (err) {
    send('fail', { error: err.message });
  } finally {
    busy = false;
  }
  res.end();
});

// Save an edited cover letter and rebuild its PDF.
app.put('/api/applykit/:id/cover', wrap(async (req, res) => {
  const entry = (await getTracker())[req.params.id];
  if (!entry?.kit) throw new Error('No apply kit for this job yet.');
  const text = String(req.body?.text || '').trim();
  if (!text) throw new Error('The cover letter is empty.');
  const kit = { ...entry.kit, coverLetter: text.slice(0, 8000) };
  const cl = await writeCoverLetter(path.join(ROOT, kit.folder), kit, entry.job);
  kit.coverPdf = cl.pdf;
  kit.coverError = cl.error;
  res.json(await updateTracker(req.params.id, { job: entry.job, kit }));
}));

// ---------- chat / voice ----------
// Streams newline-delimited JSON: {type:'delta', text} as words arrive, then {type:'done', reply, action}.
app.post('/api/chat', async (req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-cache' });
  const send = (o) => res.write(JSON.stringify(o) + '\n');
  try {
    const text = String(req.body?.messages?.at(-1)?.content || '').trim();
    if (!text) throw new Error('Say or type something first.');
    const out = await chat(req.body, (visible) => send({ type: 'delta', text: visible }), (tone) => send({ type: 'tone', tone }));
    send({ type: 'done', ...out });
  } catch (err) {
    send({ type: 'fail', error: err.message });
  }
  res.end();
});

// Hunter's voice: macOS text-to-speech rendered to a WAV the browser can play.
app.get('/api/tts', async (req, res) => {
  try {
    const settings = await getSettings();
    const wav = await speechWav(String(req.query.text || ''), settings.voice, Number(req.query.rate) || 188);
    res.set({ 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store' }).send(wav);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
// ---------- auto-fill an application (stops before Submit) ----------
app.post('/api/autofill', async (req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-cache' });
  const send = (type, payload) => res.write(JSON.stringify({ type, ...payload }) + '\n');
  const id = req.body?.id;
  const job = jobCache.get(id) || (await getTracker())[id]?.job;
  if (!job) {
    send('fail', { error: 'Job not found. Run the search again.' });
    return res.end();
  }
  try {
    const result = await autofill(job, send);
    const entry = (await getTracker())[id];
    if (!entry) await updateTracker(id, { job, status: 'saved' });
    send('done', { result });
  } catch (err) {
    send('fail', { error: err.message });
  }
  res.end();
});
app.get('/api/profile/suggest', wrap(async (_req, res) => res.json(await suggestProfile())));

// ---------- music ----------
app.post('/api/music/play', wrap(async (req, res) => res.json(await playMusic(req.body || {}, await getSettings()))));
app.post('/api/music/spotify', wrap(async (req, res) => res.json(await spotifyControl(String(req.body?.command || ''), req.body?.value))));

app.get('/api/voices', wrap(async (_req, res) => res.json(await listVoices())));

app.get('/api/history', wrap(async (_req, res) => res.json(await listHistory())));

app.post('/api/reveal', wrap(async (req, res) => {
  const target = path.resolve(ROOT, String(req.body?.folder || ''));
  if (!target.startsWith(OUT_DIR + path.sep) || !fs.existsSync(target)) throw new Error('Folder not found.');
  spawn('open', [target], { stdio: 'ignore', detached: true }).unref();
  res.json({ ok: true });
}));

// ---------- tracker ----------
app.get('/api/tracker', wrap(async (_req, res) => res.json(await getTracker())));

app.put('/api/tracker/:id', wrap(async (req, res) => {
  const id = req.params.id;
  const existing = (await getTracker())[id];
  const job = existing?.job || jobCache.get(id) || req.body.job;
  const patch = { job };
  if (req.body.status) patch.status = req.body.status;
  if (typeof req.body.notes === 'string') patch.notes = req.body.notes.slice(0, 5000);
  if (req.body.followedUp === true) patch.followedUpAt = new Date().toISOString();
  if (req.body.followedUp === false) patch.followedUpAt = null;
  res.json(await updateTracker(id, patch));
}));

app.delete('/api/tracker/:id', wrap(async (req, res) => {
  await removeFromTracker(req.params.id);
  res.json({ ok: true });
}));

// ---------- settings ----------
app.get('/api/settings', wrap(async (_req, res) => res.json(await getSettings())));
app.put('/api/settings', wrap(async (req, res) => res.json(await saveSettings(req.body || {}))));

app.listen(PORT, '127.0.0.1', () => {
  const url = `http://localhost:${PORT}`;
  console.log(`\n  Hunter is ready → ${url}\n`);
  warmUp();
  if (!process.env.NO_OPEN && process.platform === 'darwin') spawn('open', [url], { stdio: 'ignore', detached: true }).unref();
});
