// Pull your contact details out of the LaTeX CV so "Your application details" starts pre-filled.
import { findCv } from './tailor.js';

const strip = (s = '') => s.replace(/\\[a-zA-Z]+\*?(\[[^\]]*\])?/g, ' ').replace(/[{}]/g, ' ').replace(/\s+/g, ' ').trim();

export async function suggestProfile() {
  const cv = await findCv();
  if (!cv) return {};
  const tex = cv.text;
  const body = tex.slice(tex.indexOf('\\begin{document}'));
  const header = body.slice(0, (body.indexOf('\\section') + 1 || 2000) - 1);

  const out = {};
  const nameMatch = header.match(/\\selectfont\s+([^\n\\}]+)/) || header.match(/\\(?:name|author)\{([^}]+)\}/);
  if (nameMatch) {
    const parts = strip(nameMatch[1]).split(' ').filter(Boolean);
    out.firstName = parts.slice(0, -1).join(' ') || parts[0] || '';
    out.lastName = parts.length > 1 ? parts.at(-1) : '';
  }
  out.email = (tex.match(/[\w.+-]+@[\w-]+\.[\w.]+/) || [''])[0];
  out.phone = ((header.match(/\+?\d[\d\s()-]{8,}\d/) || [''])[0]).replace(/\s+/g, ' ').trim();
  const url = (re) => { const m = tex.match(re); return m ? (m[0].startsWith('http') ? m[0] : `https://${m[0]}`) : ''; };
  out.linkedin = url(/(https?:\/\/)?(www\.)?linkedin\.com\/in\/[\w-]+/i);
  out.github = url(/(https?:\/\/)?github\.com\/[\w-]+/i);
  const site = tex.match(/https?:\/\/[\w.-]+\.(?:vercel\.app|netlify\.app|github\.io|dev|me|io|com)(?:\/[\w./-]*)?/gi) || [];
  out.portfolio = site.find((u) => !/linkedin|github\.com|greenhouse|lever|mailto/i.test(u)) || '';
  const loc = strip(header).match(/\b(Lahore|Karachi|Islamabad|Rawalpindi|Faisalabad|Multan|Peshawar)\b/i);
  if (loc) { out.city = loc[1]; out.country = 'Pakistan'; }
  return out;
}
