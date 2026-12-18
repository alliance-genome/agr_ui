import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import GeneSummary from '../GeneSummary.jsx';
import CrossReferenceListCuration from '../../../components/CrossReferenceListCuration.jsx';

jest.mock('../../../components/CrossReferenceListCuration.jsx', () =>
  jest.fn(({ crossReferences }) => (
    <ul data-testid="cross-references">
      {crossReferences.map((ref) => (
        <li key={ref.referencedCurie}>{ref.displayName}</li>
      ))}
    </ul>
  ))
);

const gene = {
  taxon: { curie: 'NCBITaxon:559292', name: 'Saccharomyces cerevisiae' },
  dataProvider: { abbreviation: 'SGD' },
  geneSymbol: { displayText: 'MTL1' },
  relatedNotes: [],
};

const defaultPage = { name: 'default', urlTemplate: 'https://example.org/[%s]' };

const crossReference = (referencedCurie, displayName) => ({
  referencedCurie,
  displayName,
  resourceDescriptorPage: defaultPage,
});

const renderedCuries = () =>
  CrossReferenceListCuration.mock.calls.at(-1)[0].crossReferences.map((ref) => ref.referencedCurie);

describe('GeneSummary cross references', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('shows a cross reference whose curie prefix is a summary prefix even when its displayName prefix differs', () => {
    render(
      <GeneSummary
        gene={gene}
        crossReferenceMap={{ other: [crossReference('RefSeq:NM_001179032.1', 'NCBI:NM_001179032.1')] }}
      />
    );

    expect(renderedCuries()).toEqual(['RefSeq:NM_001179032.1']);
    expect(screen.getByText('NCBI:NM_001179032.1')).toBeInTheDocument();
  });

  it('hides a cross reference whose curie prefix is not a summary prefix even when its displayName prefix is', () => {
    render(
      <GeneSummary
        gene={gene}
        crossReferenceMap={{
          other: [
            crossReference('NCBI_Gene:856885', 'NCBI_Gene:856885'),
            crossReference('SGD:YER142C', 'RefSeq:YER142C'),
          ],
        }}
      />
    );

    expect(renderedCuries()).toEqual(['NCBI_Gene:856885']);
  });

  it('puts the GCRP cross reference first and appends the GeneCards cross reference', () => {
    const gcrpCrossReference = crossReference('UniProtKB:P12345', 'UniProtKB:P12345');
    const genecards = {
      referencedCurie: 'HGNC:1100',
      displayName: 'GeneCards',
      resourceDescriptorPage: { name: 'gene/genecards', urlTemplate: 'https://example.org/genecards/[%s]' },
    };

    render(
      <GeneSummary
        gene={gene}
        gcrpCrossReference={gcrpCrossReference}
        crossReferenceMap={{
          other: [crossReference('RefSeq:NM_001179032.1', 'NCBI:NM_001179032.1')],
          genecards,
        }}
      />
    );

    expect(renderedCuries()).toEqual(['UniProtKB:P12345', 'RefSeq:NM_001179032.1', 'HGNC:1100']);
  });
});
