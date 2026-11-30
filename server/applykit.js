// Apply kit: everything needed to apply in ~2 minutes — a cover letter (text + PDF),
// drafted answers to common application questions, a checklist from the job post,
// and a follow-up email. Written by Claude from the CV's real content only.

import fs from 'node:fs/promises';
import path from 'node:path';
import { ROOT, OUT_DIR } from './paths.js';
import { findCv, runClaude, compile, tools, newJobFolder } from './tailor.js';

function buildPrompt(job, cvText) {
  return `You are Hunter, helping a candidate apply for a job. Use ONLY facts that appear in the candidate's CV below.

STRICT RULES:
- Never invent experience, employers, numbers, skills, degrees or achievements. If the CV does not show something, do not claim it.
- Write in clear, natural, confident English. No clichés like "I am writing to express my interest", no buzzword stuffing, no exaggeration.
- Mention the company and role specifically and connect them to concrete things from the CV (projects, technologies, responsibilities).
- Never answer personal questions you cannot know (salary expectations, notice period, visa/work permit, start date, relocation). Leave those to the candidate.

Return ONLY a JSON object (no markdown fences, no comments) with exactly these keys:
{
  "contact": { "name": "", "email": "", "phone": "", "location": "", "links": ["..."] },
  "coverLetter": "Full cover letter as plain text. Start with 'Dear Hiring Team at <Company>,' (or the hiring manager's name if the post gives it). 3-4 short paragraphs, under 300 words total. End with 'Kind regards,' and a new line with the candidate's name.",
  "answers": [
    { "question": "Why do you want to work at <Company>?", "answer": "..." },
    { "question": "Why are you a good fit for this role?", "answer": "..." },
    { "question": "Tell us about a project you are proud of.", "answer": "..." },
    { "question": "<any other question the job post explicitly asks applicants to answer>", "answer": "..." }
  ],
  "checklist": ["things the job post explicitly asks applicants to include or do, e.g. 'Include your GitHub link', 'Mention the word Rocket in your application'. Empty array if none."],
  "talkingPoints": ["3-5 short points from the CV to bring up in an interview for this role"],
  "followUp": { "subject": "...", "body": "A short, polite follow-up email to send about one week after applying, signed with the candidate's name." }
}
Each answer: 60-120 words, first person.

=== JOB ===
Title: ${job.title}
Company: ${job.company}
Location: ${job.location} (${job.workMode})

${job.description.slice(0, 12000)}

=== CANDIDATE CV (LaTeX source) ===
${cvText}
`;
}

function parseJson(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('Claude did not return the apply kit. Try again.');
  return JSON.parse(text.slice(start, end + 1));
}

// ---------- cover letter PDF ----------

const TEX_SPECIAL = {
  '\\': '\\textbackslash{}', '&': '\\&', '%': '\\%', $: '\\$', '#': '\\#', _: '\\_',
  '{': '\\{', '}': '\\}', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}',
};

function texEscape(s = '') {
  return String(s)
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/—/g, '---').replace(/–/g, '--').replace(/…/g, '...')
    .replace(/[\\&%$#_{}~^]/g, (ch) => TEX_SPECIAL[ch])
    .replace(/"([^"]*)"/g, "``$1''");
}

function coverLetterTex(kit, job) {
  const c = kit.contact || {};
  const shortLink = (u) => String(u).replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/$/, '');
  const contact = [c.location, c.email, c.phone, ...(c.links || []).slice(0, 2).map(shortLink)]
    .filter(Boolean).map((x) => `\\mbox{${texEscape(x)}}`).join(' \\textbar{} ');
  const paragraphs = kit.coverLetter.trim().split(/\n\s*\n/).map((p) => texEscape(p.trim()).replace(/\n/g, '\\\\\n')).join('\n\n');
  const date = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  return `\\documentclass[11pt, letterpaper]{article}
\\usepackage[top=2.2cm, bottom=2.2cm, left=2.4cm, right=2.4cm]{geometry}
\\usepackage[T1]{fontenc}
\\usepackage{charter}
\\usepackage[hidelinks]{hyperref}
\\setlength{\\parindent}{0pt}
\\setlength{\\parskip}{10pt}
\\pagestyle{empty}
\\frenchspacing
\\begin{document}
{\\fontsize{22pt}{24pt}\\selectfont ${texEscape(c.name || '')}}\\\\[4pt]
{\\small\\raggedright ${contact}\\par}

\\vspace{4pt}\\hrule\\vspace{14pt}

${texEscape(date)}

${texEscape(job.company)}\\\\
${texEscape(job.title)}

\\vspace{4pt}
${paragraphs}
\\end{document}
`;
}

async function kitFolder(job, entry) {
  if (entry?.cv?.folder) return path.join(ROOT, entry.cv.folder);
  if (entry?.kit?.folder) return path.join(ROOT, entry.kit.folder);
  const dir = newJobFolder(job);
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

export async function writeCoverLetter(dir, kit, job) {
  await fs.writeFile(path.join(dir, 'cover-letter.txt'), kit.coverLetter);
  const t = tools();
  if (!t.latex) return { pdf: null, error: 'No LaTeX compiler found.' };
  await fs.writeFile(path.join(dir, 'cover-letter.tex'), coverLetterTex(kit, job));
  const c = await compile(dir, 'cover-letter.tex', t.latex);
  return c.ok
    ? { pdf: `/${path.relative(ROOT, path.join(dir, 'cover-letter.pdf'))}?v=${Date.now()}`, error: null }
    : { pdf: null, error: c.log };
}

export async function buildApplyKit(job, entry, { model = '' } = {}, onEvent = () => {}) {
  if (!tools().claude) throw new Error('The `claude` command was not found.');
  // Prefer the CV already tailored for this job, so the kit matches what you send.
  let cvText = null;
  if (entry?.cv?.tex) {
    cvText = await fs.readFile(path.join(ROOT, entry.cv.tex.split('?')[0]), 'utf8').catch(() => null);
  }
  if (!cvText) {
    const cv = await findCv();
    if (!cv) throw new Error('No CV found. Put your .tex CV in the cv/ folder.');
    cvText = cv.text;
  }

  onEvent('status', { message: `Reading the ${job.company} job post…` });
  onEvent('status', { message: 'Writing your cover letter and answers…', phase: 'writing' });
  const dir = await kitFolder(job, entry);
  const raw = parseJson(await runClaude(buildPrompt(job, cvText), dir, model));

  const kit = {
    createdAt: new Date().toISOString(),
    folder: path.relative(ROOT, dir),
    contact: raw.contact || {},
    coverLetter: String(raw.coverLetter || '').trim(),
    answers: (raw.answers || []).filter((a) => a?.question && a?.answer),
    checklist: (raw.checklist || []).filter(Boolean),
    talkingPoints: (raw.talkingPoints || []).filter(Boolean),
    followUp: raw.followUp || { subject: '', body: '' },
  };
  if (!kit.coverLetter) throw new Error('Claude returned an empty cover letter. Try again.');

  onEvent('status', { message: 'Making the cover letter PDF…', phase: 'compiling' });
  const cl = await writeCoverLetter(dir, kit, job);
  kit.coverPdf = cl.pdf;
  kit.coverError = cl.error;
  await fs.writeFile(path.join(dir, 'apply-kit.json'), JSON.stringify({ job, kit }, null, 2));
  return kit;
}

export function isInsideOutput(p) {
  const abs = path.resolve(ROOT, p);
  return abs.startsWith(OUT_DIR + path.sep);
}
