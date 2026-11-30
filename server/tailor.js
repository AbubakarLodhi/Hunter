// Tailors the LaTeX CV in ./cv for one job, using the local `claude` CLI
// (Claude Code in headless mode), which signs in with your Claude subscription.

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { ROOT, CV_DIR, OUT_DIR } from './paths.js';

export { ROOT, CV_DIR, OUT_DIR };

const has = (cmd) => spawnSync('/bin/sh', ['-c', `command -v ${cmd}`]).status === 0;

export function tools() {
  const latex = ['tectonic', 'latexmk', 'xelatex', 'pdflatex'].find(has) || null;
  return { claude: has('claude'), latex };
}

export async function findCv() {
  let files;
  try { files = await fs.readdir(CV_DIR); } catch { return null; }
  const texFiles = files.filter((f) => f.endsWith('.tex'));
  const preferred = ['cv.tex', 'resume.tex', 'main.tex'];
  const ordered = [...preferred.filter((p) => texFiles.includes(p)), ...texFiles];
  for (const f of ordered) {
    const text = await fs.readFile(path.join(CV_DIR, f), 'utf8');
    if (text.includes('\\documentclass')) return { file: f, path: path.join(CV_DIR, f), text };
  }
  return null;
}

export const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

function buildPrompt(job, cvText) {
  return `You are Hunter, a careful CV editor. Tailor the LaTeX CV below for the job below.

STRICT RULES — honesty first:
- Never invent experience, employers, job titles, dates, degrees, certifications, metrics or skills that are not already in the CV.
- You MAY: rewrite the summary/objective for this role, reorder sections and bullet points so the most relevant come first, reword existing bullets to use the job's terminology when it describes the same thing, reorder or trim the skills list, and remove clearly irrelevant items to keep length.
- Keep the same LaTeX document class, packages, macros and layout. The result must compile exactly like the original. Escape special characters (&, %, $, #, _) properly.
- Keep it to the same number of pages as the original.

Reply in exactly this format and nothing else:
<match>a number 0-100: how well the candidate's real experience fits this job</match>
<changes>
- one short line per change you made
</changes>
<gaps>
- one short line per important job requirement the CV does not show (so the candidate knows; do NOT add these to the CV)
</gaps>
<latex>
the complete tailored .tex file
</latex>

=== JOB ===
Title: ${job.title}
Company: ${job.company}
Location: ${job.location} (${job.workMode})
Tags: ${job.tags.join(', ')}

${job.description.slice(0, 12000)}

=== CURRENT CV (LaTeX) ===
${cvText}
`;
}

export function runClaude(prompt, cwd, model) {
  return new Promise((resolve, reject) => {
    const args = ['-p', '--output-format', 'json', '--tools', '', '--no-session-persistence', '--strict-mcp-config'];
    if (model) args.push('--model', model);
    // Remove any API key so the CLI uses your Claude subscription login instead.
    const env = { ...process.env };
    delete env.ANTHROPIC_API_KEY;

    const child = spawn('claude', args, { cwd, env });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('Claude took longer than 6 minutes.')); }, 6 * 60 * 1000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(parsed.result || 'Claude returned an error.'));
        resolve(parsed.result);
      } catch {
        reject(new Error(`Claude CLI failed (exit ${code}). ${(err || out).slice(0, 400)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

const tag = (text, name) => text.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1]?.trim() ?? '';
const bullets = (s) => s.split('\n').map((l) => l.replace(/^\s*[-•*]\s*/, '').trim()).filter(Boolean);

export function compile(dir, file, latex) {
  const cmds = {
    tectonic: ['tectonic', ['--keep-logs', file]],
    latexmk: ['latexmk', ['-pdf', '-interaction=nonstopmode', file]],
    xelatex: ['xelatex', ['-interaction=nonstopmode', file]],
    pdflatex: ['pdflatex', ['-interaction=nonstopmode', file]],
  };
  const [cmd, args] = cmds[latex];
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd: dir });
    let log = '';
    child.stdout.on('data', (d) => (log += d));
    child.stderr.on('data', (d) => (log += d));
    child.on('close', (code) => resolve({ ok: code === 0, log: log.slice(-3000) }));
    child.on('error', (e) => resolve({ ok: false, log: e.message }));
  });
}

// output/<local date>_<time>_<company>_<title>
export function newJobFolder(job) {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}`;
  return path.join(OUT_DIR, `${date}_${slug(job.company)}_${slug(job.title)}`);
}

export async function tailorCv(job, { model = '' } = {}, onEvent = () => {}) {
  const t = tools();
  if (!t.claude) throw new Error('The `claude` command was not found. Install Claude Code and log in with your subscription.');
  const cv = await findCv();
  if (!cv) throw new Error('No CV found. Put your .tex CV (and any .cls/.sty files) in the cv/ folder.');

  const dir = newJobFolder(job);
  await fs.mkdir(OUT_DIR, { recursive: true });
  await fs.cp(CV_DIR, dir, { recursive: true });

  onEvent('status', { message: `Reading the ${job.company} job post…` });
  onEvent('status', { message: 'Rewriting your CV for this role…', phase: 'writing' });
  const reply = await runClaude(buildPrompt(job, cv.text), dir, model);

  const latexOut = tag(reply, 'latex');
  if (!latexOut.includes('\\documentclass') || !latexOut.includes('\\end{document}')) {
    throw new Error('Claude did not return a complete LaTeX file. Try again.');
  }
  await fs.writeFile(path.join(dir, cv.file), latexOut);

  const result = {
    createdAt: new Date().toISOString(),
    folder: path.relative(ROOT, dir),
    tex: `/${path.relative(ROOT, path.join(dir, cv.file))}`,
    pdf: null,
    match: Number(tag(reply, 'match')) || null,
    changes: bullets(tag(reply, 'changes')),
    gaps: bullets(tag(reply, 'gaps')),
    compileError: null,
  };

  if (t.latex) {
    onEvent('status', { message: `Compiling PDF with ${t.latex}…`, phase: 'compiling' });
    const c = await compile(dir, cv.file, t.latex);
    const pdfName = cv.file.replace(/\.tex$/, '.pdf');
    if (c.ok) result.pdf = `/${path.relative(ROOT, path.join(dir, pdfName))}`;
    else result.compileError = c.log;
  } else {
    result.compileError = 'No LaTeX compiler found. Install tectonic to get PDFs.';
  }
  await fs.writeFile(path.join(dir, 'job.json'), JSON.stringify({ job, result }, null, 2));
  return result;
}

// Every tailored CV lives in output/<folder>/ with a job.json describing it.
export async function listHistory() {
  let dirs;
  try { dirs = await fs.readdir(OUT_DIR, { withFileTypes: true }); } catch { return []; }
  const items = await Promise.all(dirs.filter((d) => d.isDirectory()).map(async (d) => {
    try {
      const data = JSON.parse(await fs.readFile(path.join(OUT_DIR, d.name, 'job.json'), 'utf8'));
      return { ...data.result, job: data.job };
    } catch { return null; }
  }));
  return items.filter(Boolean).sort((a, b) => (b.createdAt || b.folder).localeCompare(a.createdAt || a.folder));
}
