import React, { createElement as mockCreateElement, forwardRef as mockForwardRef } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import SequenceWorkbench from '../SequenceWorkbench.jsx';
import { fetchTranscriptsTabix } from 'generic-sequence-panel';

const mockGetSequence = jest.fn();

jest.mock('generic-sequence-panel', () => ({
  fetchTranscriptsTabix: jest.fn(),
}));

jest.mock('@gmod/indexedfasta', () => ({
  BgzipIndexedFasta: jest.fn().mockImplementation(() => ({
    getSequence: mockGetSequence,
  })),
}));

jest.mock('generic-filehandle2', () => ({
  RemoteFile: jest.fn(),
}));

jest.mock('@jbrowse/core/BaseFeatureWidget/SequenceFeatureDetails/SequencePanel', () => ({
  __esModule: true,
  default: mockForwardRef(function MockJBrowseSeqPanel({ model, feature }, ref) {
    const mode = model.mode || 'cds';
    const seqByMode = {
      cds: { bg: 'rgb(220, 220, 180)', text: 'ATGGATCATGCC' },
      protein: { bg: 'rgb(220, 160, 220)', text: 'MDHA*' },
      cdna: { bg: 'rgb(200, 240, 240)', text: 'agtATGGATCATGCC' },
      gene: { bg: 'rgb(220, 220, 180)', text: 'ATGGATgtatagCATGCC' },
      gene_updownstream: { bg: 'rgb(250, 200, 200)', text: 'cccATGGATgtatagCATGCCggg' },
      gene_collapsed_intron: { bg: 'rgb(220, 220, 180)', text: 'ATGGAT...CATGCC' },
      gene_updownstream_collapsed_intron: { bg: 'rgb(250, 200, 200)', text: 'cccATGGAT...CATGCCggg' },
      genomic: { bg: 'rgb(200, 255, 200)', text: 'ATGGATCATGCC' },
      genomic_sequence_updownstream: { bg: 'rgb(250, 200, 200)', text: 'cccATGGATCATGCCggg' },
    };
    const chosen = seqByMode[mode] || seqByMode.cds;
    const containerTag = model.showCoordinates ? 'pre' : 'div';
    return mockCreateElement(
      'div',
      { 'data-testid': 'sequence_panel', 'data-coords': String(Boolean(model.showCoordinates)), ref },
      mockCreateElement(
        containerTag,
        null,
        mockCreateElement('div', null, `>${feature.name}-${mode} X:100-200(-)`),
        model.showCoordinates ? '   0   ' : null,
        mockCreateElement('span', { style: { backgroundColor: chosen.bg } }, chosen.text)
      )
    );
  }),
}));

function makeTranscript(id, name, hasCDS = true, hasExon = true) {
  const subfeatures = [];
  if (hasCDS) {
    subfeatures.push({ uniqueId: `${id}-cds`, type: 'CDS', start: 100, end: 112 });
  }
  if (hasExon) {
    subfeatures.push({ uniqueId: `${id}-exon`, type: 'exon', start: 100, end: 112 });
  }
  const data = {
    uniqueId: id,
    name,
    refName: 'X',
    start: 100,
    end: 112,
    strand: -1,
    subfeatures,
  };
  return {
    id: () => id,
    get: (key) => data[key],
    toJSON: () => data,
  };
}

describe('SequenceWorkbench', () => {
  const defaultProps = {
    refseq: 'X',
    start: 100,
    end: 200,
    gene: 'Adcy1',
    gffurl: 'https://example.org/test.gff.gz',
    fastaurl: 'https://example.org/test.fa.gz',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    window.localStorage.clear();
    fetchTranscriptsTabix.mockResolvedValue([
      makeTranscript('tx-1', 'Adcy1-RD', true),
      makeTranscript('tx-2', 'Adcy1-nc1', false),
    ]);
    mockGetSequence.mockResolvedValue('ATGGATCATGCC');
    Object.assign(navigator, {
      clipboard: {
        writeText: jest.fn().mockResolvedValue(undefined),
        write: jest.fn().mockResolvedValue(undefined),
      },
    });
  });

  it('loads transcripts, displays defline and length badge, and switches mode buttons and genomic options', async () => {
    render(<SequenceWorkbench {...defaultProps} />);

    await waitFor(() => {
      expect(screen.getByTestId('sequence-defline')).toHaveTextContent('>Adcy1-RD-cds X:100-200(-)');
    });
    expect(screen.getByTestId('sequence-length-badge')).toHaveTextContent('12 bp');

    fireEvent.click(screen.getByRole('button', { name: 'Protein' }));
    await waitFor(() => {
      expect(screen.getByTestId('sequence-defline')).toHaveTextContent('>Adcy1-RD-protein X:100-200(-)');
    });
    expect(screen.getByTestId('sequence-length-badge')).toHaveTextContent('4 aa');

    fireEvent.click(screen.getByRole('button', { name: 'cDNA' }));
    await waitFor(() => {
      expect(screen.getByTestId('sequence-defline')).toHaveTextContent('>Adcy1-RD-cdna X:100-200(-)');
    });
    expect(screen.getByTestId('case-legend-pill')).toHaveTextContent('UPPER = CDS · lower = UTR');

    fireEvent.click(screen.getByRole('button', { name: 'Genomic' }));
    await waitFor(() => {
      expect(screen.getByTestId('sequence-defline')).toHaveTextContent('>Adcy1-RD-gene X:100-200(-)');
    });
    expect(screen.getByTestId('case-legend-pill')).toHaveTextContent('UPPER = CDS · lower = UTR / intron / flank');

    fireEvent.click(screen.getByLabelText(/±500 bp flanks/i));
    await waitFor(() => {
      expect(screen.getByTestId('sequence-defline')).toHaveTextContent('>Adcy1-RD-gene_updownstream X:100-200(-)');
    });

    fireEvent.click(screen.getByLabelText(/Collapse introns/i));
    await waitFor(() => {
      expect(screen.getByTestId('sequence-defline')).toHaveTextContent(
        '>Adcy1-RD-gene_updownstream_collapsed_intron X:100-200(-)'
      );
    });
    // Collapse introns is presentation-only: stats and plain FASTA export use the uncollapsed sequence (24 bp)
    expect(screen.getByTestId('sequence-length-badge')).toHaveTextContent('24 bp');
    fireEvent.click(screen.getByRole('button', { name: /Copy FASTA/i }));
    await waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
        '>Adcy1-RD-gene_updownstream X:100-200(-)\ncccATGGATgtatagCATGCCggg'
      );
    });
  });

  it('copies plain FASTA and raw sequence via split menu, toggles Coords, searches motifs, and shows RefSeq note', async () => {
    render(<SequenceWorkbench {...defaultProps} />);

    await waitFor(() => {
      expect(screen.getByTestId('sequence-defline')).toHaveTextContent('>Adcy1-RD-cds X:100-200(-)');
    });

    const coordsCheckbox = screen.getByLabelText(/Coords/i);
    fireEvent.click(coordsCheckbox);
    expect(screen.getByTestId('sequence_panel')).toHaveAttribute('data-coords', 'true');

    // Copying plain FASTA still excludes coordinate prefixes
    fireEvent.click(screen.getByRole('button', { name: /Copy FASTA/i }));
    await waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith('>Adcy1-RD-cds X:100-200(-)\nATGGATCATGCC');
    });

    fireEvent.click(screen.getByRole('button', { name: /More copy options/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Copy Sequence Only/i }));
    await waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith('ATGGATCATGCC');
    });

    fireEvent.change(screen.getByLabelText(/Find motif in sequence/i), { target: { value: 'ATG' } });
    expect(screen.getByTestId('motif-hit-count')).toHaveTextContent('2 hits');
    expect(screen.getByTestId('motif-search-view')).toBeInTheDocument();
    expect(coordsCheckbox).toBeDisabled();

    expect(screen.getByTestId('refseq-note-body')).toHaveTextContent(
      /GFF coordinate mapping to the reference assembly/i
    );
  });

  it('adapts modes for non-coding transcripts and clears stale state if FASTA fails on transcript switch', async () => {
    render(<SequenceWorkbench {...defaultProps} />);

    await waitFor(() => {
      expect(screen.getByTestId('sequence-defline')).toHaveTextContent('>Adcy1-RD-cds X:100-200(-)');
    });

    // Switch to non-coding transcript — CDS/Protein buttons hide, mode falls back to cDNA, legend says Exon
    fireEvent.change(screen.getByLabelText(/Transcript/i), { target: { value: 'tx-2' } });
    await waitFor(() => {
      expect(screen.getByTestId('sequence-defline')).toHaveTextContent('>Adcy1-nc1-cdna X:100-200(-)');
    });
    expect(screen.queryByRole('button', { name: 'CDS' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Protein' })).not.toBeInTheDocument();
    expect(screen.getByText('Exon')).toBeInTheDocument();

    // Switching back to coding transcript without a saved preference restores CDS (not stuck in cDNA)
    fireEvent.change(screen.getByLabelText(/Transcript/i), { target: { value: 'tx-1' } });
    await waitFor(() => {
      expect(screen.getByTestId('sequence-defline')).toHaveTextContent('>Adcy1-RD-cds X:100-200(-)');
    });

    // Switch to tx-2 with a truncated FASTA response — must report error and disable exports
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockGetSequence.mockResolvedValueOnce('ATG');
    fireEvent.change(screen.getByLabelText(/Transcript/i), { target: { value: 'tx-2' } });

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Unable to load FASTA sequence/i);
    });
    expect(screen.getByTestId('sequence-defline')).toHaveTextContent('');
    expect(screen.getByRole('button', { name: /Copy FASTA/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Download \.fa/i })).toBeDisabled();
    errorSpy.mockRestore();
  });

  it('renders NoData when no transcripts are returned and an alert on fetch failure', async () => {
    fetchTranscriptsTabix.mockResolvedValueOnce([]);
    const { unmount } = render(<SequenceWorkbench {...defaultProps} />);
    await waitFor(() => {
      expect(screen.queryByTestId('sequence-workbench')).not.toBeInTheDocument();
    });
    unmount();

    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    fetchTranscriptsTabix.mockRejectedValueOnce(new Error('network down'));
    render(<SequenceWorkbench {...defaultProps} />);
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Unable to load transcript sequence details/i);
    });
    errorSpy.mockRestore();
  });

  it('renders fallbackContent when JBrowse returns no transcripts or fails', async () => {
    fetchTranscriptsTabix.mockResolvedValueOnce([]);
    const { unmount } = render(
      <SequenceWorkbench {...defaultProps} fallbackContent={<div data-testid="curated-fallback">Fallback</div>} />
    );
    await waitFor(() => {
      expect(screen.getByTestId('curated-fallback')).toBeInTheDocument();
    });
    unmount();

    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    fetchTranscriptsTabix.mockRejectedValueOnce(new Error('tabix error'));
    render(
      <SequenceWorkbench {...defaultProps} fallbackContent={<div data-testid="curated-fallback">Fallback</div>} />
    );
    await waitFor(() => {
      expect(screen.getByTestId('curated-fallback')).toBeInTheDocument();
    });
    errorSpy.mockRestore();
  });

  it('remembers selected mode and Coords across gene pages without clobbering preference on non-coding genes', async () => {
    // Visit gene 1 (coding), select Protein + enable Coords
    const { unmount } = render(<SequenceWorkbench {...defaultProps} />);
    await waitFor(() => {
      expect(screen.getByTestId('sequence-defline')).toHaveTextContent('>Adcy1-RD-cds X:100-200(-)');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Protein' }));
    fireEvent.click(screen.getByLabelText(/Coords/i));
    unmount();

    // Visit gene 2 (non-coding only): gracefully falls back to cDNA without overwriting Protein preference
    fetchTranscriptsTabix.mockResolvedValueOnce([makeTranscript('nc-1', 'Lnc1-RA', false)]);
    const { unmount: unmountNc } = render(<SequenceWorkbench {...defaultProps} gene="Lnc1" />);
    await waitFor(() => {
      expect(screen.getByTestId('sequence-defline')).toHaveTextContent('>Lnc1-RA-cdna X:100-200(-)');
    });
    expect(screen.getByLabelText(/Coords/i)).toBeChecked();
    unmountNc();

    // Visit gene 3 (coding): restores saved Protein + Coords preference
    fetchTranscriptsTabix.mockResolvedValueOnce([makeTranscript('tx-3', 'Gene3-RA', true)]);
    render(<SequenceWorkbench {...defaultProps} gene="Gene3" />);
    await waitFor(() => {
      expect(screen.getByTestId('sequence-defline')).toHaveTextContent('>Gene3-RA-protein X:100-200(-)');
    });
    expect(screen.getByLabelText(/Coords/i)).toBeChecked();
  });

  it('handles very long motif search queries without crashing', async () => {
    render(<SequenceWorkbench {...defaultProps} />);
    await waitFor(() => {
      expect(screen.getByTestId('sequence-defline')).toHaveTextContent('>Adcy1-RD-cds X:100-200(-)');
    });
    fireEvent.change(screen.getByLabelText(/Find motif in sequence/i), { target: { value: 'A'.repeat(50000) } });
    expect(screen.getByTestId('motif-hit-count')).toHaveTextContent('0 hits');
  });
});
