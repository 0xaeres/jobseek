// Documents stay in this browser. Only reviewed text is submitted for structuring.
async function pdfText(bytes) {
  const pdf = await import('/pdf.mjs');
  pdf.GlobalWorkerOptions.workerSrc = '/pdf.worker.mjs';
  const task = pdf.getDocument({ data: bytes, disableFontFace: true, useSystemFonts: false });
  try {
    const doc = await task.promise;
    if (doc.numPages > 20) throw new Error('Choose a PDF with at most 20 pages.');
    const pages = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const { items } = await page.getTextContent();
      const text = items.map(item => (item.str || '') + (item.hasEOL ? '\n' : '')).join('');
      const links = (await page.getAnnotations()).map(a => a.url).filter(url => /^https?:\/\//i.test(url));
      pages.push(text, ...new Set(links));
      page.cleanup();
    }
    return pages.join('\n');
  } catch (err) {
    if (err.name === 'PasswordException') throw new Error('Choose an unlocked PDF.');
    if (err.name === 'InvalidPDFException') throw new Error('This PDF is damaged. Export it again and retry.');
    throw err;
  } finally { await task.destroy(); }
}

async function wordText(bytes) {
  const { unzipSync } = await import('/fflate.js');
  let remaining = 5000000;
  let files;
  try {
    files = unzipSync(bytes, { filter: entry => {
      if (!/^word\/(document\.xml|(?:header|footer)\d+\.xml|_rels\/document\.xml\.rels)$/.test(entry.name)) return false;
      remaining -= entry.originalSize;
      if (remaining < 0) throw new Error();
      return true;
    } });
    if (!files['word/document.xml']) throw new Error();
  } catch { throw new Error('Choose an unlocked DOCX file with readable text.'); }
  const paragraphs = [];
  for (const [path, data] of Object.entries(files)) {
    const xml = new TextDecoder().decode(data);
    if (/<!DOCTYPE/i.test(xml)) throw new Error('Unsupported Word document. Export it as PDF.');
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    if (doc.querySelector('parsererror')) throw new Error('Invalid Word document.');
    if (path.endsWith('.rels')) {
      for (const link of doc.getElementsByTagNameNS('*','Relationship')) {
        const url = link.getAttribute('Target');
        if (link.getAttribute('Type')?.endsWith('/hyperlink') && /^https?:\/\//i.test(url)) paragraphs.push(url);
      }
    } else {
      for (const p of doc.getElementsByTagNameNS('*','p')) {
        paragraphs.push(Array.from(p.getElementsByTagNameNS('*','t'), t => t.textContent).join(''));
      }
    }
  }
  return paragraphs.join('\n');
}

export async function extractCV(file) {
  if (file.size > 10 * 1024 * 1024) throw new Error('Choose a file under 10 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text;
  if (/\.pdf$/i.test(file.name) && new TextDecoder().decode(bytes.slice(0, 5)) === '%PDF-') text = await pdfText(bytes);
  else if (/\.docx$/i.test(file.name) && bytes[0] === 80 && bytes[1] === 75) text = await wordText(bytes);
  else throw new Error('Choose a PDF or Word document (.docx).');
  if (!text.trim()) throw new Error('No readable text found. For a scan, run text recognition first or use a DOCX file.');
  if (new TextEncoder().encode(text).length > 100000) throw new Error('The extracted text exceeds 100 KB. Choose a shorter CV.');
  return text.trim();
}
