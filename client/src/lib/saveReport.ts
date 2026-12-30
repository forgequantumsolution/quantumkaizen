// Every report that is downloaded or printed is also kept in DMS, on the record
// it is about. Keeping the copy never stops the person getting their report.
import toast from 'react-hot-toast';
import { api } from '@/lib/api';
import { apiError, apiStatus, fileToBase64 } from '@/components/record/recordApi';

export interface ReportOf { type: string; id: string; /** Name in the library, e.g. "OOS-2026-0004 report". */ name: string }

export async function saveReportToDms(of: ReportOf, blob: Blob): Promise<void> {
  const mime = blob.type.startsWith('text/html') ? 'text/html' : 'application/pdf';
  try {
    await api.post('/dms/records/reports', { entity_type: of.type, entity_id: of.id, name: of.name, mime_type: mime, content_base64: await fileToBase64(blob as File) });
    toast.success('A copy is saved in DMS, under Records');
  } catch (e) {
    // DMS switched off or not licensed: there is nowhere to keep it, and nothing for this person to do.
    if (apiStatus(e) === 403) return;
    toast.error(`The report was not saved in DMS. ${apiError(e, 'The server did not answer.')}`);
  }
}

/** Hand a finished PDF to the person and keep a copy. */
export function deliverReport(blob: Blob, fileName: string, of: ReportOf) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  void saveReportToDms(of, blob);
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

/** The style rules that apply to `root`, so the copy looks the same without the app. */
const stylesFor = (root: HTMLElement): string => {
  const used = (rule: CSSRule): string => {
    if (rule instanceof CSSStyleRule) {
      if (/(^|,)\s*(:root|html|body|\*)/.test(rule.selectorText)) return rule.cssText;
      try {
        const plain = rule.selectorText.replace(/::?(before|after|marker|placeholder|first-line|first-letter|hover|focus|active|focus-visible|focus-within|visited)\b/g, '');
        return root.matches(plain) || root.querySelector(plain) ? rule.cssText : '';
      } catch { return ''; }
    }
    if (rule instanceof CSSMediaRule) {
      const inner = Array.from(rule.cssRules).map(used).join('\n');
      return inner.trim() ? `@media ${rule.conditionText} {\n${inner}\n}` : '';
    }
    return rule instanceof CSSPageRule ? rule.cssText : '';
  };
  return Array.from(document.styleSheets).flatMap((sheet) => {
    try { return Array.from(sheet.cssRules).map(used); } catch { return []; }
  }).filter(Boolean).join('\n');
};

/** A picture's bytes, so the copy still shows it when the app is gone. */
const inlineImages = (root: HTMLElement) => Promise.all(Array.from(root.querySelectorAll('img')).map(async (img) => {
  if (!img.src || img.src.startsWith('data:')) return;
  try { img.src = await fileToBase64(await (await fetch(img.src)).blob() as File); } catch { img.removeAttribute('src'); }
}));

/**
 * Keep a printed page. The browser does not hand the printed PDF back, so the
 * copy is the same page as one self-contained file that opens and prints alike.
 * `node` is copied at once: call it before the print dialog opens.
 */
export function savePrintedReport(of: ReportOf, node: HTMLElement | null): void {
  if (!node) return;
  const css = stylesFor(node);
  const copy = node.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('script, style, link, iframe, object, embed').forEach((x) => x.remove());
  copy.querySelectorAll('*').forEach((el) => Array.from(el.attributes).forEach((a) => { if (/^on/i.test(a.name) || /^\s*javascript:/i.test(a.value)) el.removeAttribute(a.name); }));
  copy.removeAttribute('id');
  void inlineImages(copy).then(() => {
    const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(of.name)}</title><style>${css.replace(/<\//g, '<\\/')}
html,body{background:#fff;height:auto;overflow:visible}body{margin:0 auto;max-width:210mm;padding:12mm;box-sizing:border-box}@media print{body{padding:0}}</style></head><body>${copy.outerHTML}</body></html>`;
    return saveReportToDms(of, new Blob([html], { type: 'text/html' }));
  });
}
