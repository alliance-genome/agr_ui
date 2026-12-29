import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@testing-library/jest-dom';
import PhenotypeTable from '../phenotypeTable.jsx';
import useDataTableQuery from '../../../hooks/useDataTableQuery';

jest.mock('../../../hooks/useDataTableQuery');

const orpha = (n) => ({
  referencedCurie: `ORPHA:${n}`,
  displayName: `ORPHA:${n}`,
  resourceDescriptorPage: { name: 'default', urlTemplate: 'https://orpha.example/[%s]' },
});

const mim = (n) => ({
  referencedCurie: `MIM:${n}`,
  displayName: `MIM:${n}`,
  resourceDescriptorPage: { name: 'disease', urlTemplate: 'https://omim.example/MIM:[%s]' },
});

const annotation = (id, crossReference) => ({
  id,
  type: 'GenePhenotypeAnnotation',
  crossReference,
  dataProvider: { abbreviation: 'RGD' },
  phenotypeAnnotationSubject: { primaryExternalId: 'HGNC:3603', geneSymbol: { displayText: 'FBN1' } },
});

const renderTable = (crossReferences, entityType = 'gene') => {
  useDataTableQuery.mockReturnValue({
    data: [
      { phenotypeStatement: 'Aortic aneurysm', primaryAnnotations: crossReferences.map((x, i) => annotation(i, x)) },
    ],
    pagination: { currentPage: 1, totalPages: 1, total: 1 },
    tableState: { page: 1, limit: 10, filters: {}, sort: null },
    setTableState: jest.fn(),
    total: 1,
  });
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <PhenotypeTable geneId="HGNC:3603" entityType={entityType} />
      </MemoryRouter>
    </QueryClientProvider>
  );
};

describe('PhenotypeTable Disease Context column', () => {
  it.each(['gene', 'allele'])('is shown on the %s page', (entityType) => {
    renderTable([orpha(558)], entityType);
    expect(screen.getByText('Disease Context')).toBeInTheDocument();
  });

  it('links each cross reference using its resource descriptor page', () => {
    renderTable([orpha(558), mim(154700)]);
    expect(screen.getByText('ORPHA:558').closest('a')).toHaveAttribute('href', 'https://orpha.example/558');
    expect(screen.getByText('MIM:154700').closest('a')).toHaveAttribute('href', 'https://omim.example/MIM:154700');
  });

  it('lists a cross reference shared by several annotations once', () => {
    renderTable([orpha(558), orpha(558)]);
    expect(screen.getAllByText('ORPHA:558')).toHaveLength(1);
  });

  it('collapses a long list', () => {
    renderTable([orpha(1), orpha(2), orpha(3)]);
    expect(screen.queryByText('ORPHA:3')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Show All 3'));
    expect(screen.getByText('ORPHA:3')).toBeInTheDocument();
  });

  it('is empty when no annotation has a cross reference', () => {
    renderTable([undefined, null]);
    expect(screen.getByText('Disease Context')).toBeInTheDocument();
    expect(screen.queryByText(/^(ORPHA|MIM):/)).not.toBeInTheDocument();
  });
});
