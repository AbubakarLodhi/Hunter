// Hunter's voice: macOS `say` renders speech to a WAV file the browser plays.
// Works in any browser (no Web Speech needed) and uses the Mac's built-in voices.

import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const run = (cmd, args) => new Promise((resolve, reject) =>
  execFile(cmd, args, { timeout: 15000 }, (err, stdout) => (err ? reject(err) : resolve(stdout))));

let voices = null;
export async function listVoices() {
  if (voices) return voices;
  if (process.platform !== 'darwin') return (voices = []);
  const out = await run('say', ['-v', '?']);
  voices = out.split('\n').map((l) => l.match(/^(.+?)\s{2,}([a-z]{2}_[A-Z]{2})/)).filter(Boolean)
    .filter((m) => m[2].startsWith('en_')).map((m) => ({ name: m[1].trim(), lang: m[2] }));
  return voices;
}

export async function speechWav(text, voice = 'Daniel', rate = 188) {
  const clean = String(text).replace(/\s+/g, ' ').trim().slice(0, 600);
  if (!clean) throw new Error('Nothing to say.');
  if (process.platform !== 'darwin') throw new Error('Server speech needs macOS.');
  const names = (await listVoices()).map((v) => v.name);
  const args = names.includes(voice) ? ['-v', voice] : [];
  const file = path.join(os.tmpdir(), `hunter-${randomUUID()}.wav`);
  try {
    await run('say', [...args, '-r', String(Math.max(120, Math.min(260, Math.round(rate)))), '--file-format=WAVE', '--data-format=LEI16@22050', '-o', file, clean]);
    return await fs.readFile(file);
  } finally {
    fs.rm(file, { force: true }).catch(() => {});
  }
}
