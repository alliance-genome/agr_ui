import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import {
  faCheck,
  faChevronDown,
  faCopy,
  faDownload,
  faMagnifyingGlass,
  faXmark,
} from '@fortawesome/free-solid-svg-icons';

import NoData from '../noData.jsx';
import { stripHtml } from '../../lib/utils';
import {
  MAX_HIGHLIGHTED_MATCHES,
  computeSequenceStats,
  copyHtmlWithFallback,
  copyTextToClipboard,
  extractCuratedSequenceNotes,
  findMatches,
  loadSequencePreferences,
  sanitizeFilenamePart,
  saveSequencePreferences,
  triggerFastaDownload,
  wrapFastaSequence,
} from './sequenceUtils';
import styles from './SequenceWorkbench.module.scss';

const SEG_CLASS_MAP = {
  updown: styles.segUpdown,
  genomic: styles.segGenomic,
};

const SEG_INLINE_BG_MAP = {
  updown: '#fde8e8',
  genomic: '#dff5e3',
};

function renderHighlightedSegments(segments, intervals) {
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

function escapeHtml(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const CuratedNoteSequencePanel = ({ primaryId, gene, featureType, dataProvider, relatedNotes }) => {
  const { dnaSequences, flankingSequences } = useMemo(() => extractCuratedSequenceNotes(relatedNotes), [relatedNotes]);

  const [selectedIndex, setSelectedIndex] = useState(0);
  const [includeFlanks, setIncludeFlanks] = useState(() => Boolean(loadSequencePreferences().includeFlanks));
  const [splitMenuOpen, setSplitMenuOpen] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');

  const splitGroupRef = useRef(null);
  const splitCaretRef = useRef(null);
  const copyTimerRef = useRef(null);

  const notesKey = useMemo(
    () =>
      `${primaryId || ''}|${dnaSequences.join(',')}|${flankingSequences.map((f) => `${f.left}:${f.right}`).join(',')}`,
    [primaryId, dnaSequences, flankingSequences]
  );

  // Reset local selection when entity or extracted sequence notes change
  useEffect(() => {
    setSelectedIndex(0);
    setIncludeFlanks(Boolean(loadSequencePreferences().includeFlanks));
    setSearchQuery('');
    setSplitMenuOpen(false);
    clearTimeout(copyTimerRef.current);
    setCopyFeedback(null);
  }, [notesKey]);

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

  const safeIndex = selectedIndex < dnaSequences.length ? selectedIndex : 0;
  const activeSequence = dnaSequences[safeIndex] || '';

  // Pair flanking sequence only when strictly unambiguous (single DNA note + single flanking note)
  const activeFlanking = useMemo(() => {
    if (dnaSequences.length === 1 && flankingSequences.length === 1) {
      return flankingSequences[0];
    }
    return null;
  }, [dnaSequences.length, flankingSequences]);

  const hasFlanking = Boolean(activeFlanking);
  const showFlanks = hasFlanking && includeFlanks;

  const segments = useMemo(() => {
    if (!activeSequence) return [];
    const list = [];
    if (showFlanks && activeFlanking?.left) {
      list.push({ type: 'updown', text: activeFlanking.left });
    }
    list.push({ type: 'genomic', text: activeSequence });
    if (showFlanks && activeFlanking?.right) {
      list.push({ type: 'updown', text: activeFlanking.right });
    }
    return list;
  }, [activeSequence, activeFlanking, showFlanks]);

  const plainSeq = useMemo(() => segments.map((s) => s.text).join(''), [segments]);

  const defline = useMemo(() => {
    const cleanGene = stripHtml(gene || '');
    const idBase = (primaryId || cleanGene || 'feature').replace(/\s+/g, '_');
    const suffixParts = [];
    if (dnaSequences.length > 1) {
      suffixParts.push(`seq${safeIndex + 1}`);
    }
    if (showFlanks) {
      suffixParts.push('flanking');
    }
    const headerId = suffixParts.length ? `${idBase}-${suffixParts.join('-')}` : idBase;
    const descParts = [];
    if (cleanGene && cleanGene !== primaryId) descParts.push(cleanGene);
    if (featureType) descParts.push(`[${featureType}]`);
    return `>${headerId}${descParts.length ? ` ${descParts.join(' ')}` : ''}`;
  }, [primaryId, gene, featureType, dnaSequences.length, safeIndex, showFlanks]);

  const stats = useMemo(() => computeSequenceStats(plainSeq, false), [plainSeq]);
  const unit = stats.isRna ? 'nt' : 'bp';

  const trimmedQuery = searchQuery.trim();
  const deferredQuery = useDeferredValue(trimmedQuery);
  const matchResult = useMemo(
    () => findMatches(plainSeq, deferredQuery, MAX_HIGHLIGHTED_MATCHES),
    [plainSeq, deferredQuery]
  );

  const renderedNodes = useMemo(
    () => renderHighlightedSegments(segments, deferredQuery.length >= 2 ? matchResult.intervals : []),
    [segments, deferredQuery, matchResult.intervals]
  );

  const triggerCopyFeedback = useCallback((label) => {
    setCopyFeedback(label);
    clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => {
      setCopyFeedback(null);
    }, 1400);
  }, []);

  const buildPlainFasta = useCallback(() => {
    if (!plainSeq) return '';
    return `${defline}\n${wrapFastaSequence(plainSeq, 80)}`;
  }, [defline, plainSeq]);

  const handleCopyPlain = useCallback(async () => {
    setSplitMenuOpen(false);
    const fasta = buildPlainFasta();
    if (!fasta) return;
    try {
      await copyTextToClipboard(fasta);
      triggerCopyFeedback('Copied!');
    } catch (err) {
      console.error('CuratedNoteSequencePanel: failed to copy plain FASTA', err);
    }
  }, [buildPlainFasta, triggerCopyFeedback]);

  const handleCopySequenceOnly = useCallback(async () => {
    setSplitMenuOpen(false);
    if (!plainSeq) return;
    try {
      await copyTextToClipboard(plainSeq);
      triggerCopyFeedback('Copied!');
    } catch (err) {
      console.error('CuratedNoteSequencePanel: failed to copy raw sequence', err);
    }
  }, [plainSeq, triggerCopyFeedback]);

  const handleCopyHighlighted = useCallback(async () => {
    setSplitMenuOpen(false);
    const fasta = buildPlainFasta();
    if (!fasta) return;
    const spansHtml = segments
      .map(
        (seg) =>
          `<span style="background-color:${SEG_INLINE_BG_MAP[seg.type] || 'transparent'}">${escapeHtml(seg.text)}</span>`
      )
      .join('');
    const html = `<div style="font-family:monospace;white-space:pre-wrap;word-break:break-all;"><div>${escapeHtml(defline)}</div><div>${spansHtml}</div></div>`;
    try {
      await copyHtmlWithFallback(html, fasta);
      triggerCopyFeedback('Copied!');
    } catch (err) {
      console.error('CuratedNoteSequencePanel: failed to copy highlighted FASTA', err);
    }
  }, [buildPlainFasta, defline, segments, triggerCopyFeedback]);

  const handleDownloadFasta = useCallback(() => {
    const fasta = buildPlainFasta();
    if (!fasta) return;
    const basePart = sanitizeFilenamePart(primaryId || gene || 'feature');
    const seqPart = dnaSequences.length > 1 ? `_seq${safeIndex + 1}` : '';
    const flankPart = showFlanks ? '_flanking' : '';
    triggerFastaDownload(fasta, `${basePart}${seqPart}${flankPart}.fa`);
  }, [buildPlainFasta, primaryId, gene, dnaSequences.length, safeIndex, showFlanks]);

  if (dnaSequences.length === 0) {
    return <NoData />;
  }

  const formattedFeatureType = featureType ? featureType.replace(/_/g, ' ') : 'Feature sequence';
  const hitSummary =
    matchResult.total > MAX_HIGHLIGHTED_MATCHES
      ? `${matchResult.total.toLocaleString()} hits (first ${MAX_HIGHLIGHTED_MATCHES.toLocaleString()} shown)`
      : `${matchResult.total.toLocaleString()} ${matchResult.total === 1 ? 'hit' : 'hits'}`;

  return (
    <div className={styles.workbenchCard} data-testid="curated-note-sequence-panel">
      {/* Top Toolbar */}
      <div className={styles.headerBar}>
        <div className={styles.controlsLeft}>
          {dnaSequences.length > 1 ? (
            <div className={styles.transcriptField}>
              <label className={styles.fieldLabel} htmlFor="agr-seq-note-select">
                Sequence
              </label>
              <select
                id="agr-seq-note-select"
                className={`custom-select custom-select-sm ${styles.transcriptSelect}`}
                value={safeIndex}
                onChange={(event) => setSelectedIndex(Number(event.target.value))}
              >
                {dnaSequences.map((seq, idx) => (
                  <option key={`${idx}-${seq.length}`} value={idx}>
                    Sequence {idx + 1} ({seq.length.toLocaleString()}{' '}
                    {/[Uu]/.test(seq) && !/[Tt]/.test(seq) ? 'nt' : 'bp'})
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className={styles.featureMetaGroup}>
              <span className={styles.fieldLabel}>Curated Feature</span>
              <span className={styles.featureBadge}>{formattedFeatureType}</span>
            </div>
          )}

          {hasFlanking && (
            <div className={styles.genomicInline} role="group" aria-label="Flanking sequence options">
              <label
                className={styles.checkLabel}
                title="Include curated upstream and downstream flanking sequences around this feature"
              >
                <input
                  type="checkbox"
                  checked={includeFlanks}
                  onChange={(event) => {
                    const checked = event.target.checked;
                    setIncludeFlanks(checked);
                    saveSequencePreferences({ includeFlanks: checked });
                  }}
                />
                <span>Include flanking sequence</span>
              </label>
            </div>
          )}
        </div>

        <div className={styles.actionsRight}>
          <div className={styles.splitGroup} ref={splitGroupRef}>
            <button
              type="button"
              className={`${styles.actionBtn} ${copyFeedback ? styles.successBtn : styles.primaryBtn} ${styles.splitMain}`}
              onClick={handleCopyPlain}
            >
              <FontAwesomeIcon icon={copyFeedback ? faCheck : faCopy} />
              <span>{copyFeedback || 'Copy FASTA'}</span>
            </button>
            <button
              ref={splitCaretRef}
              type="button"
              className={`${styles.actionBtn} ${copyFeedback ? styles.successBtn : styles.primaryBtn} ${styles.splitCaret}`}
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
                  <span>Plain bases without the &gt;FASTA defline</span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            className={`${styles.actionBtn} ${styles.outlineBtn}`}
            onClick={handleDownloadFasta}
            title="Download sequence as a FASTA (.fa) file"
          >
            <FontAwesomeIcon icon={faDownload} />
            <span>Download .fa</span>
          </button>
        </div>
      </div>

      {/* Viewport Header Bar */}
      <div className={styles.viewportBar}>
        <span className={styles.defline} data-testid="curated-sequence-defline">
          {defline}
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
              <span className={styles.searchCount} data-testid="curated-motif-hit-count">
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
            <span className={styles.metaBadge} data-testid="curated-sequence-length-badge">
              {stats.length.toLocaleString()} {unit}
            </span>
          )}
          {stats.gc && <span className={`${styles.metaBadge} ${styles.metaBadgeMuted}`}>GC {stats.gc}</span>}
        </div>
      </div>

      {/* Sequence Display */}
      <div className={styles.sequenceViewport}>
        <div className={styles.curatedSequenceBody} data-testid="curated-sequence-body">
          {renderedNodes}
        </div>
      </div>

      {/* Bottom Status Bar */}
      <div className={styles.statusBar}>
        <div className={styles.legendGroup} aria-label="Sequence highlight legend">
          <span className={styles.legendPill}>
            <span className={`${styles.legendSwatch} ${styles.swatchGenomic}`} />
            <span>Feature sequence</span>
          </span>
          {hasFlanking && (
            <span
              className={`${styles.legendPill} ${showFlanks ? '' : styles.legendPillInactive}`}
              title={showFlanks ? 'Visible in current view' : 'Enable flanking sequence toggle to display'}
            >
              <span className={`${styles.legendSwatch} ${styles.swatchUpdown}`} />
              <span>Flanking (up/downstream)</span>
            </span>
          )}
        </div>

        <span className={styles.sourceNote}>
          Source: {dataProvider ? `${dataProvider} curated feature note` : 'MOD curated feature note'}
        </span>
      </div>
    </div>
  );
};

CuratedNoteSequencePanel.propTypes = {
  primaryId: PropTypes.string,
  gene: PropTypes.string,
  featureType: PropTypes.string,
  dataProvider: PropTypes.string,
  relatedNotes: PropTypes.arrayOf(
    PropTypes.shape({
      freeText: PropTypes.string,
      noteType: PropTypes.shape({
        name: PropTypes.string,
      }),
    })
  ),
};

export default CuratedNoteSequencePanel;
