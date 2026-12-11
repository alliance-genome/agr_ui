import React from 'react';
import { render } from '@testing-library/react';
import '@testing-library/jest-dom';
import SequencePanel from '../sequencePanelWrapper.jsx';
import SequenceWorkbench from '../../../components/sequencePanel/SequenceWorkbench.jsx';
import { getSpecies } from '../../../lib/utils';

jest.mock('../../../components/sequencePanel/SequenceWorkbench.jsx', () =>
  jest.fn(() => <div data-testid="sequence-workbench" />)
);

jest.mock('../../../lib/utils', () => ({
  getSpecies: jest.fn(() => ({
    apolloName: 'mouse',
    jBrowseName: 'Mus musculus',
    jBrowseGffUrlTemplate: 'https://s3.amazonaws.com/agrjbrowse/docker/{release}/MGI/mouse/GFF_MGI.sorted.gff.gz',
    jBrowsefastaurl: 'https://s3.amazonaws.com/agrjbrowse/fasta/GCF_000001635.27_GRCm39_genomic.fna.gz',
  })),
  stripHtml: (str) => (str ? str.replace(/<\/?([a-z][a-z0-9]*)\b[^>]*>?/gi, '').trim() : ''),
}));

const mockUseRelease = jest.fn(() => ({
  isLoading: false,
  isError: false,
  data: { releaseVersion: '8.2.0' },
}));

jest.mock('../../../hooks/ReleaseContextProvider.jsx', () => ({
  useRelease: () => mockUseRelease(),
}));

describe('SequencePanel', () => {
  const defaultProps = {
    species: 'NCBITaxon:10090',
    gene: 'MGI:12345',
    refseq: '1',
    start: 1000,
    end: 2000,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockUseRelease.mockReturnValue({
      isLoading: false,
      isError: false,
      data: { releaseVersion: '8.2.0' },
    });
  });

  it('renders SequenceWorkbench with a resolved gffurl instead of nclistbaseurl/urltemplate', () => {
    render(<SequencePanel {...defaultProps} />);

    const call = SequenceWorkbench.mock.calls.at(-1)[0];
    expect(call).toEqual(
      expect.objectContaining({
        gffurl: 'https://s3.amazonaws.com/agrjbrowse/docker/8.2.0/MGI/mouse/GFF_MGI.sorted.gff.gz',
        fastaurl: 'https://s3.amazonaws.com/agrjbrowse/fasta/GCF_000001635.27_GRCm39_genomic.fna.gz',
      })
    );
    expect(call).not.toHaveProperty('nclistbaseurl');
    expect(call).not.toHaveProperty('urltemplate');
  });

  it('renders NoData without calling SequenceWorkbench when refseq is missing and no DNA_sequence note exists', () => {
    render(<SequencePanel {...defaultProps} refseq={undefined} />);

    expect(SequenceWorkbench).not.toHaveBeenCalled();
  });

  it('renders CuratedNoteSequencePanel when refseq is missing but DNA_sequence note exists', () => {
    const { getByTestId } = render(
      <SequencePanel
        {...defaultProps}
        refseq={undefined}
        primaryId="WB:WBsf976143"
        gene="GLD-1 binding site"
        featureType="binding_site"
        dataProvider="WormBase"
        relatedNotes={[{ noteType: { name: 'DNA_sequence' }, freeText: 'TTTTAAC' }]}
      />
    );

    expect(SequenceWorkbench).not.toHaveBeenCalled();
    expect(getByTestId('curated-note-sequence-panel')).toBeInTheDocument();
  });

  it('falls back to CuratedNoteSequencePanel when start/end coordinates are missing', () => {
    const { getByTestId } = render(
      <SequencePanel
        {...defaultProps}
        start={undefined}
        end={undefined}
        primaryId="WB:WBsf976143"
        relatedNotes={[{ noteType: { name: 'DNA_sequence' }, freeText: 'TTTTAAC' }]}
      />
    );

    expect(SequenceWorkbench).not.toHaveBeenCalled();
    expect(getByTestId('curated-note-sequence-panel')).toBeInTheDocument();
  });

  it('passes curated fallbackContent to SequenceWorkbench when both refseq and DNA_sequence note exist', () => {
    render(
      <SequencePanel
        {...defaultProps}
        primaryId="WB:WBsf976143"
        relatedNotes={[{ noteType: { name: 'DNA_sequence' }, freeText: 'TTTTAAC' }]}
      />
    );

    const call = SequenceWorkbench.mock.calls.at(-1)[0];
    expect(call.fallbackContent).toBeTruthy();
  });

  it('renders NoData without calling SequenceWorkbench when the species has no jBrowseGffUrlTemplate', () => {
    getSpecies.mockReturnValueOnce({
      apolloName: 'SARS-CoV-2',
      jBrowseName: 'SARS-CoV-2',
      jBrowsefastaurl: 'https://s3.amazonaws.com/agrjbrowse/fasta/GCF_000001405.40_GRCh38.p14_genomic.fna.gz',
    });

    render(<SequencePanel {...defaultProps} species="NCBITaxon:2697049" />);

    expect(SequenceWorkbench).not.toHaveBeenCalled();
  });
});
