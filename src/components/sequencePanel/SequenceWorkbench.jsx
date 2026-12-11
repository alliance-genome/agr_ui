import React, { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { fetchTranscriptsTabix } from 'generic-sequence-panel';
import { BgzipIndexedFasta } from '@gmod/indexedfasta';
import { RemoteFile } from 'generic-filehandle2';
import { SimpleFeature } from '@jbrowse/core/util';
import JBrowseSequencePanel from '@jbrowse/core/BaseFeatureWidget/SequenceFeatureDetails/SequencePanel';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import {
  faCheck,
  faChevronDown,
  faChevronUp,
  faCircleInfo,
  faCopy,
  faDownload,
  faMagnifyingGlass,
  faXmark,
} from '@fortawesome/free-solid-svg-icons';

import NoData from '../noData.jsx';
import styles from './SequenceWorkbench.module.scss';

const UP_DOWN_BP = 500;
const INTRON_BP = 10;
const MAX_HIGHLIGHTED_MATCHES = 1000;

const LEGEND_ITEMS = [
  { key: 'updown', label: 'Up/downstream', swatchClass: styles.swatchUpdown },
  { key: 'utr', label: 'UTR', swatchClass: styles.swatchUtr },
  { key: 'coding', label: 'Coding', swatchClass: styles.swatchCoding },
  { key: 'intron', label: 'Intron', swatchClass: styles.swatchIntron },
  { key: 'genomic', label: 'Genomic', swatchClass: styles.swatchGenomic },
  { key: 'protein', label: 'Amino acid', swatchClass: styles.swatchProtein },
];

const COLOR_TO_SEG_TYPE = {
  'rgb(250, 200, 200)': 'updown',
  'rgb(200, 240, 240)': 'utr',
  'rgb(220, 220, 180)': 'coding',
  'rgb(200, 255, 200)': 'genomic',
  'rgb(220, 160, 220)': 'protein',
};

const SEG_CLASS_MAP = {
  updown: styles.segUpdown,
  utr: styles.segUtr,
  coding: styles.segCoding,
  intron: styles.segIntron,
  genomic: styles.segGenomic,
  protein: styles.segProtein,
};

const EMPTY_EXTRACTED = {
  defline: '',
  plainSeq: '',
  segments: [],
  activeTypes: new Set(),
};

function getFeatureCapabilities(feature) {
  const subfeatures = feature?.subfeatures || [];
  const hasCDS = subfeatures.some((sub) => sub.type === 'CDS');
  const hasExon = subfeatures.some((sub) => sub.type === 'exon');
  return { hasCDS, hasExon, hasExonOrCDS: hasCDS || hasExon };
}

function getDefaultModeForFeature(feature) {
  const { hasCDS, hasExon } = getFeatureCapabilities(feature);
  if (hasCDS) return 'cds';
  if (hasExon) return 'cdna';
  return 'genomic';
}

function wrapFastaSequence(seq, width = 80) {
  if (!seq) return '';
  const lines = [];
  for (let i = 0; i < seq.length; i += width) {
    lines.push(seq.slice(i, i + width));
  }
  return lines.join('\n');
}

function getModeParts(mode, hasExonOrCDS) {
  if (!hasExonOrCDS) {
    return {
      tab: 'genomic',
      flanks: mode === 'genomic_sequence_updownstream',
      collapseIntrons: false,
    };
  }
  if (mode === 'cds' || mode === 'protein' || mode === 'cdna') {
    return { tab: mode, flanks: false, collapseIntrons: false };
  }
  return {
    tab: 'genomic',
    flanks: mode === 'gene_updownstream' || mode === 'gene_updownstream_collapsed_intron',
    collapseIntrons: mode === 'gene_collapsed_intron' || mode === 'gene_updownstream_collapsed_intron',
  };
}

function resolveGenomicMode(hasExonOrCDS, flanks, collapseIntrons) {
  if (!hasExonOrCDS) {
    return flanks ? 'genomic_sequence_updownstream' : 'genomic';
  }
  if (flanks && collapseIntrons) return 'gene_updownstream_collapsed_intron';
  if (flanks) return 'gene_updownstream';
  if (collapseIntrons) return 'gene_collapsed_intron';
  return 'gene';
}

function sanitizeFilenamePart(value) {
  return String(value || 'sequence').replace(/[^a-zA-Z0-9._-]+/g, '_');
}

async function fetchFastaBundle({ fastaurl, transcript, refseq, upDownBp }) {
  const indexedFasta = new BgzipIndexedFasta({
    fasta: new RemoteFile(fastaurl),
    fai: new RemoteFile(`${fastaurl}.fai`),
    gzi: new RemoteFile(`${fastaurl}.gzi`),
  });

  const start = transcript.get('start');
  const end = transcript.get('end');
  const upstreamStart = Math.max(0, start - upDownBp);
  const downstreamEnd = end + upDownBp;

  const [seq, upstream, downstream] = await Promise.all([
    indexedFasta.getSequence(refseq, start, end),
    indexedFasta.getSequence(refseq, upstreamStart, start),
    indexedFasta.getSequence(refseq, end, downstreamEnd),
  ]);

  return {
    feature: transcript.toJSON(),
    sequence: {
      seq: seq ?? '',
      upstream: upstream ?? '',
      downstream: downstream ?? '',
    },
  };
}

function extractRenderedSequence(rootEl) {
  if (!rootEl) {
    return EMPTY_EXTRACTED;
  }

  const innerContainer = rootEl.firstElementChild;
  const headerDiv = innerContainer?.firstElementChild;
  const defline = headerDiv?.tagName === 'DIV' ? headerDiv.textContent?.trim() || '' : '';

  const spans = rootEl.querySelectorAll('span');
  const segments = [];
  const activeTypes = new Set();

  spans.forEach((span) => {
    const rawText = (span.textContent || '').replace(/\s+/g, '');
    if (!rawText) return;
    const rawBg = span.style?.backgroundColor || span.style?.background || '';
    const segType = COLOR_TO_SEG_TYPE[rawBg] || 'intron';
    activeTypes.add(segType);
    const prev = segments[segments.length - 1];
    if (prev && prev.type === segType) {
      prev.text += rawText;
    } else {
      segments.push({ type: segType, text: rawText });
    }
  });

  const plainSeq = segments.map((s) => s.text).join('');
  return { defline, plainSeq, segments, activeTypes };
}

function findMatches(seq, query, maxIntervals = MAX_HIGHLIGHTED_MATCHES) {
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

function renderSearchHighlightedSegments(segments, intervals) {
  const nodes = [];
  let offset = 0;
  let intervalIdx = 0;

  segments.forEach((seg, segIdx) => {
    const segStart = offset;
    const segEnd = offset + seg.text.length;
    offset = segEnd;

    while (intervalIdx < intervals.length && intervals[intervalIdx][1] <= segStart) {
      intervalIdx += 1;
    }

    const parts = [];
    let cursor = segStart;
    let i = intervalIdx;

    while (i < intervals.length && intervals[i][0] < segEnd) {
      const [mStart, mEnd] = intervals[i];
      const clampedStart = Math.max(mStart, segStart);
      const clampedEnd = Math.min(mEnd, segEnd);

      if (clampedStart > cursor) {
        parts.push(seg.text.slice(cursor - segStart, clampedStart - segStart));
      }
      if (clampedEnd > clampedStart) {
        parts.push(
          <mark key={`${segIdx}-${clampedStart}`} className={styles.searchMatch}>
            {seg.text.slice(clampedStart - segStart, clampedEnd - segStart)}
          </mark>
        );
      }
      cursor = Math.max(cursor, clampedEnd);
      if (mEnd <= segEnd) {
        i += 1;
      } else {
        break;
      }
    }

    if (cursor < segEnd) {
      parts.push(seg.text.slice(cursor - segStart));
    }

    nodes.push(
      <span key={segIdx} className={SEG_CLASS_MAP[seg.type] || ''}>
        {parts}
      </span>
    );
  });

  return nodes;
}

async function copyTextToClipboard(text) {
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

const SequenceWorkbench = ({ refseq, start, end, gene, gffurl, fastaurl }) => {
  const [transcripts, setTranscripts] = useState(null);
  const [transcriptError, setTranscriptError] = useState(null);
  const [selectedFeature, setSelectedFeature] = useState(null);
  const [mode, setMode] = useState('cds');
  const [showCoordinates, setShowCoordinates] = useState(false);

  const [bundle, setBundle] = useState(null);
  const [bundleError, setBundleError] = useState(null);
  const [bundleLoading, setBundleLoading] = useState(false);

  const [splitMenuOpen, setSplitMenuOpen] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState(null);
  const [noteOpen, setNoteOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [extracted, setExtracted] = useState(EMPTY_EXTRACTED);

  const seqPanelRef = useRef(null);
  const splitGroupRef = useRef(null);
  const splitCaretRef = useRef(null);
  const copyTimerRef = useRef(null);

  const { hasCDS, hasExonOrCDS } = useMemo(() => getFeatureCapabilities(selectedFeature), [selectedFeature]);

  // Plain model object passed to JBrowseSequencePanel (avoids MST/localStorage side effects)
  const jbrowseModel = useMemo(
    () => ({
      mode,
      showCoordinates,
      showCoordinatesSetting: showCoordinates ? 'relative' : 'none',
      upDownBp: UP_DOWN_BP,
      intronBp: INTRON_BP,
      upperCaseCDS: true,
      charactersPerRow: 100,
    }),
    [mode, showCoordinates]
  );

  // Load transcripts from Tabix GFF3
  useEffect(() => {
    let cancelled = false;
    setTranscriptError(null);
    setTranscripts(null);
    setSelectedFeature(null);
    setBundle(null);
    setBundleError(null);
    setBundleLoading(false);
    setSearchQuery('');

    (async () => {
      try {
        const fetched = await fetchTranscriptsTabix({
          gffurl,
          refseq,
          start,
          end,
          gene,
        });
        if (cancelled) return;
        setTranscripts(fetched);
        const initialFeature = fetched[0]?.toJSON() || null;
        setSelectedFeature(initialFeature);
        if (initialFeature) {
          setMode(getDefaultModeForFeature(initialFeature));
        }
      } catch (err) {
        if (cancelled) return;
        console.error('SequenceWorkbench: failed to load transcripts', err);
        setTranscriptError(err);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [gffurl, refseq, start, end, gene]);

  // Load FASTA sequence bundle for the selected transcript
  useEffect(() => {
    if (!selectedFeature) {
      setBundle(null);
      setBundleError(null);
      setBundleLoading(false);
      return undefined;
    }

    let cancelled = false;
    setBundle(null);
    setBundleError(null);
    setBundleLoading(true);

    (async () => {
      try {
        const res = await fetchFastaBundle({
          fastaurl,
          transcript: new SimpleFeature(selectedFeature),
          upDownBp: UP_DOWN_BP,
          refseq,
        });
        if (cancelled) return;
        setBundle(res);
      } catch (err) {
        if (cancelled) return;
        console.error('SequenceWorkbench: failed to load FASTA sequence', err);
        setBundleError(err);
      } finally {
        if (!cancelled) {
          setBundleLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedFeature, fastaurl, refseq]);

  const isBundleCurrent = Boolean(bundle && selectedFeature && bundle.feature?.uniqueId === selectedFeature.uniqueId);

  // Extract rendered FASTA header, pure sequence, and active highlight types from JBrowse SequencePanel
  useLayoutEffect(() => {
    if (!isBundleCurrent || bundleLoading || bundleError) {
      setExtracted(EMPTY_EXTRACTED);
      return;
    }
    setExtracted(extractRenderedSequence(seqPanelRef.current));
  }, [isBundleCurrent, bundleLoading, bundleError, bundle, mode, showCoordinates, selectedFeature]);

  // Close split dropdown on outside click or Escape
  useEffect(() => {
    if (!splitMenuOpen) return undefined;

    const handleDocClick = (event) => {
      if (splitGroupRef.current && !splitGroupRef.current.contains(event.target)) {
        setSplitMenuOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setSplitMenuOpen(false);
        splitCaretRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handleDocClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleDocClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [splitMenuOpen]);

  useEffect(() => () => clearTimeout(copyTimerRef.current), []);

  const triggerCopyFeedback = useCallback((label) => {
    setCopyFeedback(label);
    clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => {
      setCopyFeedback(null);
    }, 1400);
  }, []);

  const buildPlainFasta = useCallback(() => {
    if (!extracted.plainSeq) return '';
    const wrapped = wrapFastaSequence(extracted.plainSeq, 80);
    return extracted.defline ? `${extracted.defline}\n${wrapped}` : wrapped;
  }, [extracted.defline, extracted.plainSeq]);

  const handleCopyPlain = useCallback(async () => {
    setSplitMenuOpen(false);
    const fasta = buildPlainFasta();
    if (!fasta) return;
    try {
      await copyTextToClipboard(fasta);
      triggerCopyFeedback('Copied!');
    } catch (err) {
      console.error('SequenceWorkbench: failed to copy plain FASTA', err);
    }
  }, [buildPlainFasta, triggerCopyFeedback]);

  const handleCopySequenceOnly = useCallback(async () => {
    setSplitMenuOpen(false);
    if (!extracted.plainSeq) return;
    try {
      await copyTextToClipboard(extracted.plainSeq);
      triggerCopyFeedback('Copied!');
    } catch (err) {
      console.error('SequenceWorkbench: failed to copy raw sequence', err);
    }
  }, [extracted.plainSeq, triggerCopyFeedback]);

  const handleCopyHighlighted = useCallback(async () => {
    setSplitMenuOpen(false);
    const panelEl = seqPanelRef.current;
    const plainFasta = buildPlainFasta();
    if (!panelEl || !plainFasta) return;
    try {
      if (typeof window.ClipboardItem !== 'undefined' && navigator.clipboard && navigator.clipboard.write) {
        try {
          const htmlBlob = new Blob([panelEl.innerHTML], { type: 'text/html' });
          const textBlob = new Blob([plainFasta], { type: 'text/plain' });
          await navigator.clipboard.write([
            new window.ClipboardItem({
              'text/html': htmlBlob,
              'text/plain': textBlob,
            }),
          ]);
          triggerCopyFeedback('Copied!');
          return;
        } catch {
          // Fall back to plain FASTA copy if rich clipboard write is rejected
        }
      }
      await copyTextToClipboard(plainFasta);
      triggerCopyFeedback('Copied!');
    } catch (err) {
      console.error('SequenceWorkbench: failed to copy highlighted FASTA', err);
    }
  }, [buildPlainFasta, triggerCopyFeedback]);

  const handleDownloadFasta = useCallback(() => {
    const fasta = buildPlainFasta();
    if (!fasta) return;
    const transcriptName = sanitizeFilenamePart(selectedFeature?.name || selectedFeature?.uniqueId || gene);
    const modePart = sanitizeFilenamePart(mode || 'sequence');
    const filename = `${transcriptName}_${modePart}.fa`;

    const blob = new Blob([`${fasta}\n`], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [buildPlainFasta, selectedFeature, gene, mode]);

  const modeParts = getModeParts(mode, hasExonOrCDS);
  const isProtein = mode === 'protein';
  const unit = isProtein ? 'aa' : 'bp';

  const stats = useMemo(() => {
    const raw = extracted.plainSeq || '';
    const baseCount = raw.replace(/\./g, '').length;
    if (!baseCount) return { length: 0, gc: null };
    if (isProtein) return { length: baseCount, gc: null };
    const acgt = raw.replace(/[^ACGTacgt]/g, '');
    const gcCount = (acgt.match(/[GCgc]/g) || []).length;
    return {
      length: baseCount,
      gc: acgt.length > 0 ? `${((gcCount / acgt.length) * 100).toFixed(1)}%` : null,
    };
  }, [extracted.plainSeq, isProtein]);

  const trimmedQuery = searchQuery.trim();
  const deferredQuery = useDeferredValue(trimmedQuery);
  const matchResult = useMemo(
    () => findMatches(extracted.plainSeq, deferredQuery, MAX_HIGHLIGHTED_MATCHES),
    [extracted.plainSeq, deferredQuery]
  );
  const isSearching = deferredQuery.length >= 2 && extracted.segments.length > 0;
  const searchHighlightedNodes = useMemo(
    () => (isSearching ? renderSearchHighlightedSegments(extracted.segments, matchResult.intervals) : null),
    [isSearching, extracted.segments, matchResult.intervals]
  );

  if (transcriptError) {
    return (
      <div className={styles.errorBox} role="alert">
        Unable to load transcript sequence details for this gene.
      </div>
    );
  }

  if (transcripts === null) {
    return (
      <div className={styles.workbenchCard}>
        <div className={styles.loadingBox}>
          <span className="spinner-border spinner-border-sm text-primary" role="status" aria-hidden="true" />
          <span>Loading transcripts…</span>
        </div>
      </div>
    );
  }

  if (transcripts.length === 0) {
    return <NoData />;
  }

  const handleTranscriptChange = (event) => {
    const selected = transcripts.find((t) => t.id() === event.target.value);
    if (!selected) return;
    const nextFeature = selected.toJSON();
    setSelectedFeature(nextFeature);
    const nextCaps = getFeatureCapabilities(nextFeature);
    // Keep current mode if valid for the new transcript, otherwise fall back to its default mode
    if (
      (mode === 'cds' || mode === 'protein') && !nextCaps.hasCDS
        ? true
        : mode === 'cdna' && !nextCaps.hasExonOrCDS
          ? true
          : !nextCaps.hasExonOrCDS && mode.startsWith('gene')
    ) {
      setMode(getDefaultModeForFeature(nextFeature));
    }
  };

  const handleTabSelect = (tabKey) => {
    if (tabKey === 'genomic') {
      setMode(resolveGenomicMode(hasExonOrCDS, modeParts.flanks, modeParts.collapseIntrons));
    } else {
      setMode(tabKey);
    }
  };

  const handleFlanksToggle = (checked) => {
    setMode(resolveGenomicMode(hasExonOrCDS, checked, modeParts.collapseIntrons));
  };

  const handleCollapseIntronsToggle = (checked) => {
    setMode(resolveGenomicMode(hasExonOrCDS, modeParts.flanks, checked));
  };

  const hasSequenceReady = Boolean(isBundleCurrent && !bundleLoading && !bundleError && extracted.plainSeq);
  const caseLegendText =
    modeParts.tab === 'cdna' && hasCDS
      ? 'UPPER = CDS · lower = UTR'
      : modeParts.tab === 'genomic' && hasExonOrCDS
        ? hasCDS
          ? 'UPPER = CDS · lower = UTR / intron / flank'
          : 'UPPER = exons · lower = intron / flank'
        : null;
  const hitSummary =
    matchResult.total > MAX_HIGHLIGHTED_MATCHES
      ? `${matchResult.total.toLocaleString()} hits (first ${MAX_HIGHLIGHTED_MATCHES.toLocaleString()} shown)`
      : `${matchResult.total.toLocaleString()} ${matchResult.total === 1 ? 'hit' : 'hits'}`;

  return (
    <div className={styles.workbenchCard} data-testid="sequence-workbench">
      {/* Top Toolbar: Transcript selector + Segmented Mode Pills + Export Actions */}
      <div className={styles.headerBar}>
        <div className={styles.controlsLeft}>
          <div className={styles.transcriptField}>
            <label className={styles.fieldLabel} htmlFor="agr-seq-transcript-select">
              Transcript
            </label>
            <select
              id="agr-seq-transcript-select"
              className={`custom-select custom-select-sm ${styles.transcriptSelect}`}
              value={selectedFeature?.uniqueId || ''}
              onChange={handleTranscriptChange}
            >
              {transcripts.map((t) => (
                <option key={t.id()} value={t.id()}>
                  {t.get('name') || t.id()}
                </option>
              ))}
            </select>
          </div>

          <div className={styles.segmentedControl} role="group" aria-label="Sequence mode">
            {hasCDS && (
              <>
                <button
                  type="button"
                  aria-pressed={modeParts.tab === 'cds'}
                  className={`${styles.segButton} ${modeParts.tab === 'cds' ? styles.segButtonActive : ''}`}
                  onClick={() => handleTabSelect('cds')}
                >
                  CDS
                </button>
                <button
                  type="button"
                  aria-pressed={modeParts.tab === 'protein'}
                  className={`${styles.segButton} ${modeParts.tab === 'protein' ? styles.segButtonActive : ''}`}
                  onClick={() => handleTabSelect('protein')}
                >
                  Protein
                </button>
              </>
            )}
            {hasExonOrCDS && (
              <button
                type="button"
                aria-pressed={modeParts.tab === 'cdna'}
                className={`${styles.segButton} ${modeParts.tab === 'cdna' ? styles.segButtonActive : ''}`}
                onClick={() => handleTabSelect('cdna')}
              >
                cDNA
              </button>
            )}
            <button
              type="button"
              aria-pressed={modeParts.tab === 'genomic'}
              className={`${styles.segButton} ${modeParts.tab === 'genomic' ? styles.segButtonActive : ''}`}
              onClick={() => handleTabSelect('genomic')}
            >
              {hasExonOrCDS ? 'Genomic' : 'Genomic (Unprocessed)'}
            </button>
          </div>

          {modeParts.tab === 'genomic' && (
            <div className={styles.genomicInline} aria-label="Genomic options">
              <label className={styles.checkLabel} title={`Include ±${UP_DOWN_BP} bp up/downstream flanking sequence`}>
                <input
                  type="checkbox"
                  checked={modeParts.flanks}
                  onChange={(event) => handleFlanksToggle(event.target.checked)}
                />
                <span>±{UP_DOWN_BP} bp flanks</span>
              </label>
              {hasExonOrCDS && (
                <label
                  className={styles.checkLabel}
                  title={`Collapse introns to ${INTRON_BP} bp at each splice junction`}
                >
                  <input
                    type="checkbox"
                    checked={modeParts.collapseIntrons}
                    onChange={(event) => handleCollapseIntronsToggle(event.target.checked)}
                  />
                  <span>Collapse introns</span>
                </label>
              )}
            </div>
          )}
        </div>

        <div className={styles.actionsRight}>
          <div className={styles.splitGroup} ref={splitGroupRef}>
            <button
              type="button"
              className={`${styles.actionBtn} ${copyFeedback ? styles.successBtn : styles.primaryBtn} ${styles.splitMain}`}
              disabled={!hasSequenceReady}
              onClick={handleCopyPlain}
            >
              <FontAwesomeIcon icon={copyFeedback ? faCheck : faCopy} />
              <span>{copyFeedback || 'Copy FASTA'}</span>
            </button>
            <button
              ref={splitCaretRef}
              type="button"
              className={`${styles.actionBtn} ${copyFeedback ? styles.successBtn : styles.primaryBtn} ${styles.splitCaret}`}
              disabled={!hasSequenceReady}
              aria-label="More copy options"
              aria-expanded={splitMenuOpen}
              aria-haspopup="menu"
              onClick={() => setSplitMenuOpen((open) => !open)}
            >
              <FontAwesomeIcon icon={faChevronDown} />
            </button>
            {splitMenuOpen && (
              <div className={styles.splitMenu} role="menu">
                <button type="button" role="menuitem" className={styles.splitMenuItem} onClick={handleCopyPlain}>
                  <strong>Copy Plain FASTA</strong>
                  <span>For BLAST, alignment tools, and plain-text editors</span>
                </button>
                <button type="button" role="menuitem" className={styles.splitMenuItem} onClick={handleCopyHighlighted}>
                  <strong>Copy Highlighted (HTML)</strong>
                  <span>Retains color highlights for Word &amp; Google Docs</span>
                </button>
                <button type="button" role="menuitem" className={styles.splitMenuItem} onClick={handleCopySequenceOnly}>
                  <strong>Copy Sequence Only (no header)</strong>
                  <span>Plain bases/residues without the &gt;FASTA defline</span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            className={`${styles.actionBtn} ${styles.outlineBtn}`}
            disabled={!hasSequenceReady}
            onClick={handleDownloadFasta}
            title="Download sequence as a FASTA (.fa) file"
          >
            <FontAwesomeIcon icon={faDownload} />
            <span>Download .fa</span>
          </button>
        </div>
      </div>

      {/* Sequence Viewport Header Bar */}
      <div className={styles.viewportBar}>
        <span className={styles.defline} data-testid="sequence-defline">
          {extracted.defline || (bundleLoading ? 'Fetching sequence…' : '')}
        </span>
        <div className={styles.viewportMeta}>
          <div className={styles.searchBox} title="Find a motif or subsequence (2+ characters)">
            <FontAwesomeIcon icon={faMagnifyingGlass} className={styles.searchIcon} />
            <input
              type="text"
              className={styles.searchInput}
              placeholder="Find motif…"
              aria-label="Find motif in sequence"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
            />
            {deferredQuery.length >= 2 && (
              <span className={styles.searchCount} data-testid="motif-hit-count">
                {hitSummary}
              </span>
            )}
            {searchQuery && (
              <button
                type="button"
                className={styles.searchClear}
                aria-label="Clear motif search"
                onClick={() => setSearchQuery('')}
              >
                <FontAwesomeIcon icon={faXmark} />
              </button>
            )}
          </div>

          {stats.length > 0 && (
            <span className={styles.metaBadge} data-testid="sequence-length-badge">
              {stats.length.toLocaleString()} {unit}
            </span>
          )}
          {stats.gc && <span className={`${styles.metaBadge} ${styles.metaBadgeMuted}`}>GC {stats.gc}</span>}

          <label
            className={`${styles.coordToggle} ${isSearching ? styles.coordToggleDisabled : ''}`}
            title={
              isSearching ? 'Clear motif search to toggle relative coordinates' : 'Toggle relative sequence coordinates'
            }
          >
            <input
              type="checkbox"
              checked={showCoordinates}
              disabled={isSearching}
              onChange={(event) => setShowCoordinates(event.target.checked)}
            />
            <span>Coords</span>
          </label>
        </div>
      </div>

      {/* Main Sequence Display Area */}
      <div className={styles.sequenceViewport}>
        {bundleError ? (
          <div className={styles.errorBox} role="alert">
            Unable to load FASTA sequence for this transcript.
          </div>
        ) : bundleLoading || !isBundleCurrent ? (
          <div className={styles.loadingBox}>
            <span className="spinner-border spinner-border-sm text-primary" role="status" aria-hidden="true" />
            <span>Loading sequence…</span>
          </div>
        ) : (
          <>
            <div
              className={`${styles.jbrowseHost} ${isSearching ? styles.jbrowseHidden : ''}`}
              aria-hidden={isSearching}
            >
              <JBrowseSequencePanel
                ref={seqPanelRef}
                model={jbrowseModel}
                sequence={bundle.sequence}
                feature={bundle.feature}
              />
            </div>
            {isSearching && (
              <div className={styles.searchOverlay} data-testid="motif-search-view">
                {searchHighlightedNodes}
              </div>
            )}
          </>
        )}
      </div>

      {/* Bottom Status Bar: Active-aware Legend Pills + Collapsible RefSeq Note */}
      <div className={`${styles.statusBar} ${noteOpen ? styles.statusBarExpanded : ''}`}>
        <div className={styles.legendGroup} aria-label="Sequence highlight legend">
          {LEGEND_ITEMS.map((item) => {
            const isActive = extracted.activeTypes.has(item.key);
            return (
              <span
                key={item.key}
                className={`${styles.legendPill} ${isActive ? '' : styles.legendPillInactive}`}
                title={isActive ? 'Visible in current mode' : 'Not present in current mode'}
              >
                <span className={`${styles.legendSwatch} ${item.swatchClass}`} />
                <span>{item.label}</span>
              </span>
            );
          })}
          {caseLegendText && (
            <span className={styles.caseLegendPill} title="Base case convention" data-testid="case-legend-pill">
              <span className={styles.caseSwatch} aria-hidden="true">
                Aa
              </span>
              <span>{caseLegendText}</span>
            </span>
          )}
        </div>

        <button
          type="button"
          className={styles.disclosureTrigger}
          aria-expanded={noteOpen}
          onClick={() => setNoteOpen((open) => !open)}
        >
          <FontAwesomeIcon icon={faCircleInfo} />
          <span>GFF / RefSeq note &amp; case guide</span>
          <FontAwesomeIcon icon={noteOpen ? faChevronUp : faChevronDown} />
        </button>
      </div>

      {noteOpen && (
        <div className={styles.disclosureBody} data-testid="refseq-note-body">
          <p>
            <strong>Reference assembly note:</strong> Transcript and protein sequences here are derived from GFF
            coordinate mapping to the reference assembly. It is possible that this sequence differs from the transcript
            or amino acid sequence reported in NCBI RefSeq when the transcript or protein has its own NCBI RefSeq entry
            that differs from the genome assembly.
          </p>
          <p>
            <strong>Case convention:</strong> Upper case bases for noncoding transcripts indicate mature transcript
            sequence (i.e., spliced exons when applicable) and for coding transcripts indicate the mature
            transcript&apos;s coding region (i.e., CDS).
          </p>
        </div>
      )}
    </div>
  );
};

SequenceWorkbench.propTypes = {
  refseq: PropTypes.string.isRequired,
  start: PropTypes.number.isRequired,
  end: PropTypes.number.isRequired,
  gene: PropTypes.string.isRequired,
  gffurl: PropTypes.string.isRequired,
  fastaurl: PropTypes.string.isRequired,
};

export default SequenceWorkbench;
