export const MAX_HIGHLIGHTED_MATCHES = 1000;

export function wrapFastaSequence(seq, width = 80) {
  if (!seq) return '';
  const lines = [];
  for (let i = 0; i < seq.length; i += width) {
    lines.push(seq.slice(i, i + width));
  }
  return lines.join('\n');
}

export function sanitizeFilenamePart(value) {
  return String(value || 'sequence').replace(/[^a-zA-Z0-9._-]+/g, '_');
}

export function findMatches(seq, query, maxIntervals = MAX_HIGHLIGHTED_MATCHES) {
  if (!seq || !query || query.length < 2) {
    return { total: 0, intervals: [] };
  }
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(escaped, 'gi');
  const intervals = [];
  let total = 0;
  let match = regex.exec(seq);
  while (match !== null) {
    total += 1;
    if (intervals.length < maxIntervals) {
      intervals.push([match.index, match.index + match[0].length]);
    }
    if (match.index === regex.lastIndex) {
      regex.lastIndex += 1;
    }
    match = regex.exec(seq);
  }
  return { total, intervals };
}

export function computeSequenceStats(seq, isProtein = false) {
  const raw = seq || '';
  const baseCount = raw.replace(/\./g, '').length;
  if (!baseCount) return { length: 0, gc: null, isRna: false };
  if (isProtein) return { length: baseCount, gc: null, isRna: false };
  const nucs = raw.replace(/[^ACGTUacgtu]/g, '');
  const gcCount = (nucs.match(/[GCgc]/g) || []).length;
  const isRna = /[Uu]/.test(nucs) && !/[Tt]/.test(nucs);
  return {
    length: baseCount,
    gc: nucs.length > 0 ? `${((gcCount / nucs.length) * 100).toFixed(1)}%` : null,
    isRna,
  };
}

export async function copyTextToClipboard(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fall through to legacy textarea copy
    }
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  const ok = document.execCommand('copy');
  document.body.removeChild(textarea);
  if (!ok) {
    throw new Error('Clipboard copy failed');
  }
}

export async function copyHtmlWithFallback(html, plainText) {
  if (typeof window.ClipboardItem !== 'undefined' && navigator.clipboard && navigator.clipboard.write) {
    try {
      const htmlBlob = new Blob([html], { type: 'text/html' });
      const textBlob = new Blob([plainText], { type: 'text/plain' });
      await navigator.clipboard.write([
        new window.ClipboardItem({
          'text/html': htmlBlob,
          'text/plain': textBlob,
        }),
      ]);
      return;
    } catch {
      // Fall back to plain text copy if rich clipboard write is rejected
    }
  }
  await copyTextToClipboard(plainText);
}

export function triggerFastaDownload(fastaText, filename) {
  const blob = new Blob([`${fastaText}\n`], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function extractCuratedSequenceNotes(relatedNotes) {
  if (!Array.isArray(relatedNotes) || relatedNotes.length === 0) {
    return { dnaSequences: [], flankingSequences: [] };
  }

  const dnaSequences = relatedNotes
    .filter((note) => note?.noteType?.name === 'DNA_sequence' && typeof note.freeText === 'string')
    .map((note) => note.freeText.replace(/\s+/g, ''))
    .filter(Boolean);

  const flankingSequences = relatedNotes
    .filter((note) => note?.noteType?.name === 'flanking_sequences' && typeof note.freeText === 'string')
    .map((note) => {
      const cleaned = note.freeText.replace(/\s+/g, '');
      const parts = cleaned.split('|');
      if (parts.length !== 2) return null;
      const [left, right] = parts;
      if (!left && !right) return null;
      return { left, right };
    })
    .filter(Boolean);

  return { dnaSequences, flankingSequences };
}
