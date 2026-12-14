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
  faCircleInfo,
  faCopy,
  faDownload,
  faMagnifyingGlass,
  faXmark,
} from '@fortawesome/free-solid-svg-icons';

import NoData from '../noData.jsx';
import {
  MAX_HIGHLIGHTED_MATCHES,
  computeSequenceStats,
  copyHtmlWithFallback,
  copyTextToClipboard,
  findMatches,
  loadSequencePreferences,
  sanitizeFilenamePart,
  saveSequencePreferences,
  triggerFastaDownload,
  wrapFastaSequence,
} from './sequenceUtils';
import styles from './SequenceWorkbench.module.scss';

const UP_DOWN_BP = 500;
const INTRON_BP = 10;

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

function resolvePreferredModeForFeature(feature, preferredMode) {
  if (!preferredMode) {
    return getDefaultModeForFeature(feature);
  }
  const { hasCDS, hasExonOrCDS } = getFeatureCapabilities(feature);
  if (preferredMode === 'cds' || preferredMode === 'protein') {
    return hasCDS ? preferredMode : getDefaultModeForFeature(feature);
  }
  if (preferredMode === 'cdna') {
    return hasExonOrCDS ? 'cdna' : 'genomic';
  }
  if (preferredMode.startsWith('gene')) {
    if (hasExonOrCDS) return preferredMode;
    return preferredMode.includes('updownstream') ? 'genomic_sequence_updownstream' : 'genomic';
  }
  if (preferredMode === 'genomic' || preferredMode === 'genomic_sequence_updownstream') {
    if (!hasExonOrCDS) return preferredMode;
    return preferredMode === 'genomic_sequence_updownstream' ? 'gene_updownstream' : 'gene';
  }
  return getDefaultModeForFeature(feature);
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

function getUncollapsedMode(mode) {
  if (mode === 'gene_collapsed_intron') return 'gene';
  if (mode === 'gene_updownstream_collapsed_intron') return 'gene_updownstream';
  return mode;
}

async function fetchFastaBundle({ fastaurl, transcript, refseq, upDownBp }) {
  const indexedFasta = new BgzipIndexedFasta({
    fasta: new RemoteFile(fastaurl),
    fai: new RemoteFile(`${fastaurl}.fai`),
    gzi: new RemoteFile(`${fastaurl}.gzi`),
  });

  const start = transcript.get('start');
  const end = transcript.get('end');
  const expectedLength = end - start;
  const upstreamStart = Math.max(0, start - upDownBp);
  const downstreamEnd = end + upDownBp;

  const [seq, upstream, downstream] = await Promise.all([
    indexedFasta.getSequence(refseq, start, end),
    indexedFasta.getSequence(refseq, upstreamStart, start),
    indexedFasta.getSequence(refseq, end, downstreamEnd),
  ]);

  if (typeof seq !== 'string' || seq.length !== expectedLength) {
    throw new Error(
      `SequenceWorkbench: missing or truncated FASTA sequence for ${refseq}:${start}-${end} (got ${seq?.length ?? 0}, expected ${expectedLength})`
    );
  }

  return {
    feature: transcript.toJSON(),
    sequence: {
      seq,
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

const SequenceWorkbench = ({ refseq, start, end, gene, gffurl, fastaurl, fallbackContent = null }) => {
  const [initialPrefs] = useState(loadSequencePreferences);
  const preferredModeRef = useRef(initialPrefs.mode);

  const [transcripts, setTranscripts] = useState(null);
  const [transcriptError, setTranscriptError] = useState(null);
  const [selectedFeature, setSelectedFeature] = useState(null);
  const [mode, setMode] = useState(initialPrefs.mode || 'cds');
  const [showCoordinates, setShowCoordinates] = useState(Boolean(initialPrefs.showCoordinates));

  const [bundle, setBundle] = useState(null);
  const [bundleError, setBundleError] = useState(null);
  const [bundleLoading, setBundleLoading] = useState(false);

  const [splitMenuOpen, setSplitMenuOpen] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [extracted, setExtracted] = useState(EMPTY_EXTRACTED);
  const [uncollapsedExtracted, setUncollapsedExtracted] = useState(EMPTY_EXTRACTED);

  const seqPanelRef = useRef(null);
  const exportSeqPanelRef = useRef(null);
  const splitGroupRef = useRef(null);
  const splitCaretRef = useRef(null);
  const copyTimerRef = useRef(null);

  const { hasCDS, hasExonOrCDS } = useMemo(() => getFeatureCapabilities(selectedFeature), [selectedFeature]);
  const uncollapsedMode = getUncollapsedMode(mode);
  const isCollapsedIntron = uncollapsedMode !== mode;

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

  // Uncollapsed model used strictly for full-sequence exports, stats, and motif search when introns are collapsed
  const exportJbrowseModel = useMemo(
    () => ({
      mode: uncollapsedMode,
      showCoordinates: false,
      showCoordinatesSetting: 'none',
      upDownBp: UP_DOWN_BP,
      intronBp: INTRON_BP,
      upperCaseCDS: true,
      charactersPerRow: 100,
    }),
    [uncollapsedMode]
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
          const savedPrefs = loadSequencePreferences();
          const effectivePreferredMode = savedPrefs.mode ?? preferredModeRef.current;
          preferredModeRef.current = effectivePreferredMode;
          setMode(resolvePreferredModeForFeature(initialFeature, effectivePreferredMode));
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
      setUncollapsedExtracted(EMPTY_EXTRACTED);
      return;
    }
    const visibleData = extractRenderedSequence(seqPanelRef.current);
    setExtracted(visibleData);
    setUncollapsedExtracted(isCollapsedIntron ? extractRenderedSequence(exportSeqPanelRef.current) : visibleData);
  }, [isBundleCurrent, bundleLoading, bundleError, bundle, mode, isCollapsedIntron, showCoordinates, selectedFeature]);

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

  const exportData = isCollapsedIntron ? uncollapsedExtracted : extracted;

  const buildPlainFasta = useCallback(() => {
    if (!exportData.plainSeq) return '';
    const wrapped = wrapFastaSequence(exportData.plainSeq, 80);
    return exportData.defline ? `${exportData.defline}\n${wrapped}` : wrapped;
  }, [exportData.defline, exportData.plainSeq]);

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
    if (!exportData.plainSeq) return;
    try {
      await copyTextToClipboard(exportData.plainSeq);
      triggerCopyFeedback('Copied!');
    } catch (err) {
      console.error('SequenceWorkbench: failed to copy raw sequence', err);
    }
  }, [exportData.plainSeq, triggerCopyFeedback]);

  const handleCopyHighlighted = useCallback(async () => {
    setSplitMenuOpen(false);
    const panelEl = seqPanelRef.current;
    const plainFasta = buildPlainFasta();
    if (!panelEl || !plainFasta) return;
    try {
      await copyHtmlWithFallback(panelEl.innerHTML, plainFasta);
      triggerCopyFeedback('Copied!');
    } catch (err) {
      console.error('SequenceWorkbench: failed to copy highlighted FASTA', err);
    }
  }, [buildPlainFasta, triggerCopyFeedback]);

  const handleDownloadFasta = useCallback(() => {
    const fasta = buildPlainFasta();
    if (!fasta) return;
    const transcriptName = sanitizeFilenamePart(selectedFeature?.name || selectedFeature?.uniqueId || gene);
    const modePart = sanitizeFilenamePart(uncollapsedMode || 'sequence');
    triggerFastaDownload(fasta, `${transcriptName}_${modePart}.fa`);
  }, [buildPlainFasta, selectedFeature, gene, uncollapsedMode]);

  const modeParts = getModeParts(mode, hasExonOrCDS);
  const isProtein = mode === 'protein';
  const unit = isProtein ? 'aa' : 'bp';

  const stats = useMemo(() => computeSequenceStats(exportData.plainSeq, isProtein), [exportData.plainSeq, isProtein]);

  const trimmedQuery = searchQuery.trim();
  const deferredQuery = useDeferredValue(trimmedQuery);
  const matchResult = useMemo(
    () => findMatches(exportData.plainSeq, deferredQuery, MAX_HIGHLIGHTED_MATCHES),
    [exportData.plainSeq, deferredQuery]
  );
  const isSearching = deferredQuery.length >= 2 && exportData.segments.length > 0;
  const searchHighlightedNodes = useMemo(
    () => (isSearching ? renderSearchHighlightedSegments(exportData.segments, matchResult.intervals) : null),
    [isSearching, exportData.segments, matchResult.intervals]
  );

  if (transcriptError) {
    if (fallbackContent) {
      return fallbackContent;
    }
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
    return fallbackContent || <NoData />;
  }

  const selectAndPersistMode = (nextMode) => {
    preferredModeRef.current = nextMode;
    setMode(nextMode);
    saveSequencePreferences({ mode: nextMode });
  };

  const handleTranscriptChange = (event) => {
    const selected = transcripts.find((t) => t.id() === event.target.value);
    if (!selected) return;
    const nextFeature = selected.toJSON();
    setSelectedFeature(nextFeature);
    setMode(resolvePreferredModeForFeature(nextFeature, preferredModeRef.current));
  };

  const handleTabSelect = (tabKey) => {
    if (tabKey === 'genomic') {
      selectAndPersistMode(resolveGenomicMode(hasExonOrCDS, modeParts.flanks, modeParts.collapseIntrons));
    } else {
      selectAndPersistMode(tabKey);
    }
  };

  const handleFlanksToggle = (checked) => {
    selectAndPersistMode(resolveGenomicMode(hasExonOrCDS, checked, modeParts.collapseIntrons));
  };

  const handleCollapseIntronsToggle = (checked) => {
    selectAndPersistMode(resolveGenomicMode(hasExonOrCDS, modeParts.flanks, checked));
  };

  const handleCoordinatesToggle = (checked) => {
    setShowCoordinates(checked);
    saveSequencePreferences({ showCoordinates: checked });
  };

  const hasSequenceReady = Boolean(isBundleCurrent && !bundleLoading && !bundleError && exportData.plainSeq);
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
                  <span>
                    {isCollapsedIntron
                      ? 'Full uncollapsed sequence for BLAST and text editors'
                      : 'For BLAST, alignment tools, and plain-text editors'}
                  </span>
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
              onChange={(event) => handleCoordinatesToggle(event.target.checked)}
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
            {isCollapsedIntron && (
              <div className={styles.jbrowseHidden} aria-hidden="true">
                <JBrowseSequencePanel
                  ref={exportSeqPanelRef}
                  model={exportJbrowseModel}
                  sequence={bundle.sequence}
                  feature={bundle.feature}
                />
              </div>
            )}
            {isSearching && (
              <div className={styles.searchOverlay} data-testid="motif-search-view">
                {searchHighlightedNodes}
              </div>
            )}
          </>
        )}
      </div>

      {/* Bottom Status Bar: Active-aware Legend Pills */}
      <div className={`${styles.statusBar} ${styles.statusBarWithFooter}`}>
        <div className={styles.legendGroup} aria-label="Sequence highlight legend">
          {LEGEND_ITEMS.map((item) => {
            const isActive = extracted.activeTypes.has(item.key);
            const label = item.key === 'utr' && !hasCDS && hasExonOrCDS ? 'Exon' : item.label;
            return (
              <span
                key={item.key}
                className={`${styles.legendPill} ${isActive ? '' : styles.legendPillInactive}`}
                title={isActive ? 'Visible in current mode' : 'Not present in current mode'}
              >
                <span className={`${styles.legendSwatch} ${item.swatchClass}`} />
                <span>{label}</span>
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
      </div>

      {/* Always-visible GFF / NCBI RefSeq derivation note */}
      <div className={styles.footerNote} data-testid="refseq-note-body">
        <FontAwesomeIcon icon={faCircleInfo} className={styles.footerNoteIcon} aria-hidden="true" />
        <p>
          <strong>Important note:</strong> Transcript and protein sequences here are derived from GFF coordinate mapping
          to the reference assembly. It is possible that this sequence differs from the transcript or amino acid
          sequence reported in NCBI RefSeq when the transcript or protein has its own NCBI RefSeq entry that differs
          from the genome assembly.
        </p>
      </div>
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
  fallbackContent: PropTypes.node,
};

export default SequenceWorkbench;
