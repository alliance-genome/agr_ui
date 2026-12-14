export const MAX_HIGHLIGHTED_MATCHES = 1000;
export const SEQUENCE_PREFS_STORAGE_KEY = 'agr.sequenceDetails.preferences';

const VALID_SEQUENCE_MODES = new Set([
  'cds',
  'protein',
  'cdna',
  'gene',
  'gene_updownstream',
  'gene_collapsed_intron',
  'gene_updownstream_collapsed_intron',
  'genomic',
  'genomic_sequence_updownstream',
]);

export function loadSequencePreferences() {
  try {
    const raw = window.localStorage?.getItem(SEQUENCE_PREFS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return {
      mode: VALID_SEQUENCE_MODES.has(parsed.mode) ? parsed.mode : undefined,
      showCoordinates: typeof parsed.showCoordinates === 'boolean' ? parsed.showCoordinates : undefined,
      includeFlanks: typeof parsed.includeFlanks === 'boolean' ? parsed.includeFlanks : undefined,
    };
  } catch {
    return {};
  }
}

export function saveSequencePreferences(patch) {
  try {
    if (!window.localStorage) return;
    const current = loadSequencePreferences();
    window.localStorage.setItem(SEQUENCE_PREFS_STORAGE_KEY, JSON.stringify({ ...current, ...patch }));
  } catch {
    // Ignore storage errors (private mode / quota / disabled storage)
  }
}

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
  const haystack = seq.toLowerCase();
  const needle = query.toLowerCase();
  const needleLen = needle.length;
  const intervals = [];
  let total = 0;
  let idx = haystack.indexOf(needle, 0);
  while (idx !== -1) {
    total += 1;
    if (intervals.length < maxIntervals) {
      intervals.push([idx, idx + needleLen]);
    }
    idx = haystack.indexOf(needle, idx + needleLen);
  }
  return { total, intervals };
}

export function computeSequenceStats(seq, isProtein = false) {
  const raw = seq || '';
  if (!raw) return { length: 0, gc: null, isRna: false };
  if (isProtein) {
    // Exclude terminal stop codon '*' from amino-acid count while preserving rendered translation
    const aaCount = raw.replace(/\*+$/, '').length;
    return { length: aaCount, gc: null, isRna: false };
  }
  const baseCount = raw.replace(/\./g, '').length;
  if (!baseCount) return { length: 0, gc: null, isRna: false };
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
