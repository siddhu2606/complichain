// Browser-side helpers used ONLY by the mock API to stand in for the server.
// In live mode the backend computes SHA-256 from the exact uploaded bytes
// (rulebook section 10) and the browser never hashes anything.

export async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

const SIGNATURES = [
  { type: 'PDF', bytes: [0x25, 0x50, 0x44, 0x46, 0x2d] },
  { type: 'PNG', bytes: [0x89, 0x50, 0x4e, 0x47] },
  { type: 'JPEG', bytes: [0xff, 0xd8, 0xff] },
  { type: 'DOCX', bytes: [0x50, 0x4b, 0x03, 0x04] },
];

export const ALLOWED_TYPES_LABEL = 'PDF, PNG, JPEG or DOCX';

/** Identify a file by its leading bytes rather than trusting the browser's MIME type. */
export function sniffFileType(bytes) {
  const head = new Uint8Array(bytes.slice(0, 8));
  const hit = SIGNATURES.find((s) => s.bytes.every((b, i) => head[i] === b));
  return hit ? hit.type : null;
}

/** A tiny, valid one-page PDF. Deterministic: same lines -> same bytes -> same hash. */
export function buildSamplePdf(lines) {
  const esc = (s) => String(s).replace(/[^\x20-\x7E]/g, '-').replace(/([\\()])/g, '\\$1');
  let content = `BT /F1 18 Tf 60 770 Td (${esc(lines[0])}) Tj ET\n`;
  lines.slice(1).forEach((l, i) => {
    content += `BT /F1 11 Tf 60 ${735 - i * 20} Td (${esc(l)}) Tj ET\n`;
  });
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}endstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [];
  objs.forEach((o, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}
