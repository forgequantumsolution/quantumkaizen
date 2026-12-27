/**
 * Print or download a document through the server's print control
 * (POST /dms/documents/:id/print). The server records the print, then answers
 * with either a stamped PDF (PDF and image files), or the stamp and the editor
 * content for the browser to print with the stamp on every page. A file that
 * cannot be stamped (Word, Excel, …) is only ever downloaded as the original,
 * and is recorded as "not stamped".
 */
import { api } from '@/lib/api';
import type { HtmlPrint } from './api';

export interface PrintRequest {
  documentId: string;
  action: 'PRINT' | 'DOWNLOAD';
  versionId?: string;
  copyId?: string;
  /** Name for a downloaded file when the browser cannot read the one the server sent. */
  fallbackName: string;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** How a stored version can be handed out; mirrors printFormatFor on the server. */
export const printFormatOf = (v: { content_type: string; file_mime: string | null; file_name: string | null }): 'PDF' | 'IMAGE' | 'HTML' | 'ORIGINAL' => {
  if (v.content_type !== 'FILE') return 'HTML';
  const mime = (v.file_mime ?? '').toLowerCase();
  const name = (v.file_name ?? '').toLowerCase();
  if (mime === 'application/pdf' || name.endsWith('.pdf')) return 'PDF';
  if (mime === 'image/png' || mime === 'image/jpeg' || /\.(png|jpe?g)$/.test(name)) return 'IMAGE';
  return 'ORIGINAL';
};

const stampColour = (p: HtmlPrint) => (p.stamp.controlled ? '#1a4ea6' : p.stamp.diagonal === 'UNCONTROLLED WHEN PRINTED' ? '#595959' : '#c71a1a');

/** The page the browser prints for editor content: stamp header and footer on every page, and the mark across it. */
const htmlPage = (p: HtmlPrint) => `<!DOCTYPE html><html><head><meta charset="utf-8" />
<title>${esc(p.document.doc_number)} - ${esc(p.document.title)}</title>
<style>
  @page { size: A4; margin: 10mm 14mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #1f2937; font-size: 12px; line-height: 1.6; }
  .stamp-head, .stamp-foot { position: fixed; left: 0; right: 0; font-size: 8.5px; line-height: 1.3; }
  .stamp-head { top: 0; color: #595959; border-bottom: 1px solid #d1d5db; padding-bottom: 3px; }
  .stamp-foot { bottom: 0; color: ${stampColour(p)}; font-weight: 700; border-top: 1px solid #d1d5db; padding-top: 3px; }
  .stamp-mark { position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%) rotate(-45deg); font-size: 54px; font-weight: 800; white-space: nowrap; color: ${stampColour(p)}; opacity: .14; z-index: 10; pointer-events: none; }
  /* The table repeats its header and footer rows on every printed page, which keeps the content clear of the fixed stamp lines. */
  table.sheet { width: 100%; border-collapse: collapse; }
  table.sheet > thead > tr > td, table.sheet > tfoot > tr > td { height: 11mm; padding: 0; border: 0; }
  table.sheet > tbody > tr > td { padding: 0; border: 0; }
  .doc-title { border-bottom: 2px solid #111827; padding-bottom: 8px; margin-bottom: 14px; }
  .doc-title .num { font-family: monospace; font-size: 12px; color: #4b5563; }
  .doc-title h1 { font-size: 20px; margin: 4px 0 6px; }
  .doc-title .meta { display: flex; gap: 20px; flex-wrap: wrap; font-size: 11px; color: #4b5563; }
  .doc-body h1 { font-size: 18px; margin: 16px 0 6px; } .doc-body h2 { font-size: 15px; margin: 14px 0 6px; } .doc-body h3 { font-size: 13px; margin: 12px 0 4px; }
  .doc-body p { margin: 6px 0; } .doc-body ul { padding-left: 20px; list-style: disc; } .doc-body ol { padding-left: 20px; list-style: decimal; }
  .doc-body blockquote { border-left: 3px solid #d1d5db; padding-left: 12px; color: #4b5563; font-style: italic; }
  .doc-body table { border-collapse: collapse; width: 100%; margin: 10px 0; }
  .doc-body td, .doc-body th { border: 1px solid #9ca3af; padding: 5px 8px; vertical-align: top; }
  .doc-body th { background: #f3f4f6; text-align: left; } .doc-body img { max-width: 100%; }
</style></head>
<body>
  <div class="stamp-head">${esc(p.stamp.header)}</div>
  <div class="stamp-foot">${esc(p.stamp.footer)}</div>
  <div class="stamp-mark">${esc(p.stamp.diagonal)}</div>
  <table class="sheet"><thead><tr><td></td></tr></thead><tfoot><tr><td></td></tr></tfoot><tbody><tr><td>
    <div class="doc-title">
      <div class="num">${esc(p.document.doc_number)}</div>
      <h1>${esc(p.document.title)}</h1>
      <div class="meta"><span>Version <b>${esc(p.document.version_label)}</b></span><span>Status <b>${esc(p.document.status)}</b></span><span>Effective <b>${esc(p.document.effective_date ?? 'not effective')}</b></span></div>
    </div>
    <div class="doc-body">${p.html}</div>
  </td></tr></tbody></table>
</body></html>`;

/** With a blob response the server's refusal arrives as a blob too: read it so the caller sees the real message. */
const readRefusal = async (e: unknown): Promise<never> => {
  const res = (e as { response?: { data?: unknown } })?.response;
  if (res?.data instanceof Blob) {
    try { res.data = JSON.parse(await res.data.text()); } catch { /* not JSON: leave it */ }
  }
  throw e;
};

/**
 * Run a print or download. Resolves with what was handed over; rejects with the
 * server's refusal (use errorText on it). For a print, the window is opened
 * before the request so the browser does not treat it as a pop-up.
 */
export async function printStamped(req: PrintRequest): Promise<{ stamped: boolean; viaBrowserPrint: boolean }> {
  const win = req.action === 'PRINT' ? window.open('', '_blank', 'width=920,height=1040') : null;
  if (req.action === 'PRINT' && !win) throw new Error('The browser blocked the print window. Allow pop-ups for this site and try again.');
  win?.document.write('<p style="font-family: Arial, sans-serif; padding: 24px; color: #4b5563;">Preparing the stamped copy…</p>');
  try {
    const res = await api
      .post(`/dms/documents/${req.documentId}/print`, { action: req.action, version_id: req.versionId, copy_id: req.copyId }, { responseType: 'blob' })
      .catch(readRefusal);
    const blob = res.data as Blob;
    if ((blob.type || '').includes('application/json')) {
      // Editor content: the browser prints it, with the stamp the server composed.
      const page = JSON.parse(await blob.text()) as HtmlPrint;
      const target = win ?? window.open('', '_blank', 'width=920,height=1040');
      if (!target) throw new Error('The browser blocked the print window. Allow pop-ups for this site and try again.');
      target.document.open();
      target.document.write(htmlPage(page));
      target.document.close();
      target.focus();
      setTimeout(() => target.print(), 350);
      return { stamped: true, viaBrowserPrint: true };
    }
    const url = URL.createObjectURL(blob);
    const stamped = blob.type === 'application/pdf';
    if (win) {
      win.location.href = url;
    } else {
      const a = document.createElement('a');
      a.href = url;
      a.download = stamped ? `${req.fallbackName}.pdf` : req.fallbackName;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return { stamped, viaBrowserPrint: false };
  } catch (e) {
    win?.close();
    throw e;
  }
}
