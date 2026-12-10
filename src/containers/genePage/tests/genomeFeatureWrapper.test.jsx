import React from 'react';
import { render, waitFor, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import GenomeFeatureWrapper from '../genomeFeatureWrapper';
import { fetchTabixVcfData, fetchTabixGffData, GenomeFeatureViewer } from 'genomefeatures';

// Mock the genomefeatures module
jest.mock('genomefeatures', () => ({
  GenomeFeatureViewer: jest.fn().mockImplementation(function () {
    this.generateLegend = () => '<div>Legend</div>';
    this.setSelectedAlleles = jest.fn();
    this.closeModal = jest.fn();
    return this;
  }),
  fetchTabixGffData: jest.fn(),
  fetchTabixVcfData: jest.fn(),
  parseLocString: jest.fn((str) => {
    const [chr, range] = str.split(':');
    const [start, end] = range.split('..');
    return { chromosome: chr, start: parseInt(start), end: parseInt(end) };
  }),
}));

// Mock getSpecies utility
jest.mock('../../../lib/utils', () => ({
  getSpecies: jest.fn(() => ({
    apolloName: 'mouse',
    jBrowseName: 'Mus musculus',
    jBrowseGffUrlTemplate: 'https://s3.amazonaws.com/agrjbrowse/docker/{release}/MGI/mouse/GFF_MGI.sorted.gff.gz',
    jBrowseVcfUrlTemplate: 'https://s3.amazonaws.com/agrjbrowse/VCF/{release}/MGI/mouse/',
    jBrowsetracks: ',All_Genes',
  })),
  getSingleGenomeLocation: jest.fn(() => ({
    chromosome: '1',
    start: 1000000,
    end: 2000000,
  })),
  makeId: jest.fn((str) => str.toLowerCase().replace(/[^A-Za-z0-9]/g, '-')),
}));

// Mock hooks - will be overridden per test as needed
const mockUseRelease = jest.fn(() => ({
  isLoading: false,
  isError: false,
  data: { releaseVersion: '8.2.0' },
}));

jest.mock('../../../hooks/ReleaseContextProvider', () => ({
  useRelease: () => mockUseRelease(),
}));

describe('GenomeFeatureWrapper VCF Error Handling', () => {
  const createDeferred = () => {
    let resolve;
    const promise = new Promise((res) => {
      resolve = res;
    });
    return { promise, resolve };
  };

  beforeEach(() => {
    // Reset all mocks before each test
    jest.clearAllMocks();
    mockUseRelease.mockReturnValue({
      isLoading: false,
      isError: false,
      data: { releaseVersion: '8.2.0' },
    });
  });

  const defaultProps = {
    id: 'test-viewer',
    primaryId: 'MGI:12345',
    geneSymbol: 'TestGene',
    species: 'NCBITaxon:10090',
    chromosome: '1',
    fmin: 1000000,
    fmax: 2000000,
    displayType: 'ISOFORM_AND_VARIANT',
    genomeLocationList: [
      {
        chromosome: '1',
        start: 1000000,
        end: 2000000,
        strand: '+',
      },
    ],
    assembly: 'GRCm39',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    // Default mock implementations
    fetchTabixGffData.mockResolvedValue([]);
    fetchTabixVcfData.mockResolvedValue([]);
  });

  test('should not show VCF error when VCF loads successfully', async () => {
    const { container } = render(<GenomeFeatureWrapper {...defaultProps} />);

    await waitFor(() => {
      expect(fetchTabixVcfData).toHaveBeenCalled();
    });

    // Should not find the error alert
    const errorAlert = container.querySelector('.alert.alert-warning');
    expect(errorAlert).not.toBeInTheDocument();
  });

  test('should show VCF error alert when VCF loading fails', async () => {
    // Mock VCF loading to fail
    fetchTabixVcfData.mockRejectedValue(new Error('404 Not Found'));

    const { container } = render(<GenomeFeatureWrapper {...defaultProps} />);

    await waitFor(() => {
      expect(fetchTabixVcfData).toHaveBeenCalled();
    });

    // Should find the error alert
    const errorAlert = container.querySelector('.alert.alert-warning');
    expect(errorAlert).toBeInTheDocument();
    expect(errorAlert).toHaveTextContent('Variant data could not be loaded');
    expect(errorAlert).toHaveTextContent('Please refresh the page to try again');
    expect(errorAlert).toHaveTextContent('help@alliancegenome.org');
  });

  test('should not show VCF error for ISOFORM display type', async () => {
    // Mock VCF loading to fail
    fetchTabixVcfData.mockRejectedValue(new Error('404 Not Found'));

    const isoformProps = {
      ...defaultProps,
      displayType: 'ISOFORM', // Not ISOFORM_AND_VARIANT
    };

    const { container } = render(<GenomeFeatureWrapper {...isoformProps} />);

    await waitFor(() => {
      expect(fetchTabixGffData).toHaveBeenCalled();
    });

    // Should not find the error alert for ISOFORM display type
    const errorAlert = container.querySelector('.alert.alert-warning');
    expect(errorAlert).not.toBeInTheDocument();
  });

  test('should not attempt to load VCF data for ISOFORM display type', async () => {
    const isoformProps = {
      ...defaultProps,
      displayType: 'ISOFORM',
    };

    render(<GenomeFeatureWrapper {...isoformProps} />);

    await waitFor(() => {
      expect(fetchTabixGffData).toHaveBeenCalled();
    });

    // VCF loading should not be attempted for ISOFORM display type
    expect(fetchTabixVcfData).not.toHaveBeenCalled();
  });

  test('should include help email link in error message', async () => {
    // Mock VCF loading to fail
    fetchTabixVcfData.mockRejectedValue(new Error('Network error'));

    render(<GenomeFeatureWrapper {...defaultProps} />);

    await waitFor(() => {
      expect(fetchTabixVcfData).toHaveBeenCalled();
    });

    // Check for the email link
    const emailLink = screen.getByRole('link', { name: 'help@alliancegenome.org' });
    expect(emailLink).toBeInTheDocument();
    expect(emailLink).toHaveAttribute('href', 'mailto:help@alliancegenome.org');
  });

  test('should handle VCF error with custom error message', async () => {
    // Mock VCF loading to fail with specific error
    const customError = new Error('CORS policy blocked request');
    fetchTabixVcfData.mockRejectedValue(customError);

    const { container } = render(<GenomeFeatureWrapper {...defaultProps} />);

    await waitFor(() => {
      expect(fetchTabixVcfData).toHaveBeenCalled();
    });

    // Should still show the generic user-friendly message
    const errorAlert = container.querySelector('.alert.alert-warning');
    expect(errorAlert).toBeInTheDocument();
    expect(errorAlert).toHaveTextContent('Variant data could not be loaded');
  });

  test('should wait to load genome feature data while release metadata is still loading', async () => {
    // Clear any environment variable that might override the release version
    const originalEnv = process.env.REACT_APP_JBROWSE_AGR_RELEASE;
    delete process.env.REACT_APP_JBROWSE_AGR_RELEASE;

    mockUseRelease.mockReturnValue({
      isLoading: true,
      isError: false,
      data: undefined,
    });

    render(<GenomeFeatureWrapper {...defaultProps} />);

    expect(fetchTabixGffData).not.toHaveBeenCalled();
    expect(fetchTabixVcfData).not.toHaveBeenCalled();

    // Should not show error alert
    const errorAlert = screen.queryByRole('alert');
    expect(errorAlert).not.toBeInTheDocument();

    // Restore environment variable
    if (originalEnv) {
      process.env.REACT_APP_JBROWSE_AGR_RELEASE = originalEnv;
    }
  });

  test('should fall back to the default release when release metadata fails to load', async () => {
    const originalEnv = process.env.REACT_APP_JBROWSE_AGR_RELEASE;
    delete process.env.REACT_APP_JBROWSE_AGR_RELEASE;

    mockUseRelease.mockReturnValue({
      isLoading: false,
      isError: true,
      data: undefined,
    });

    render(<GenomeFeatureWrapper {...defaultProps} />);

    await waitFor(() => {
      expect(fetchTabixGffData).toHaveBeenCalledTimes(1);
    });

    expect(fetchTabixGffData).toHaveBeenCalledWith(
      expect.objectContaining({
        url: expect.stringContaining('/8.2.0/'),
      })
    );

    await waitFor(() => {
      expect(GenomeFeatureViewer).toHaveBeenCalledTimes(1);
    });

    if (originalEnv) {
      process.env.REACT_APP_JBROWSE_AGR_RELEASE = originalEnv;
    }
  });

  test('should load genome feature data after release version changes from unknown to known', async () => {
    const originalEnv = process.env.REACT_APP_JBROWSE_AGR_RELEASE;
    delete process.env.REACT_APP_JBROWSE_AGR_RELEASE;

    mockUseRelease.mockReturnValue({
      isLoading: true,
      isError: false,
      data: undefined,
    });

    const { rerender } = render(<GenomeFeatureWrapper {...defaultProps} />);

    expect(fetchTabixGffData).not.toHaveBeenCalled();
    expect(GenomeFeatureViewer).not.toHaveBeenCalled();

    mockUseRelease.mockReturnValue({
      isLoading: false,
      isError: false,
      data: { releaseVersion: '8.2.0' },
    });

    rerender(<GenomeFeatureWrapper {...defaultProps} />);

    await waitFor(() => {
      expect(fetchTabixGffData).toHaveBeenCalledTimes(1);
    });

    await waitFor(() => {
      expect(GenomeFeatureViewer).toHaveBeenCalledTimes(1);
    });

    if (originalEnv) {
      process.env.REACT_APP_JBROWSE_AGR_RELEASE = originalEnv;
    }
  });

  test('should handle general loading error differently from VCF error', async () => {
    // Mock NCList loading to fail (general error)
    fetchTabixGffData.mockRejectedValue(new Error('General loading error'));

    const { container } = render(<GenomeFeatureWrapper {...defaultProps} />);

    await waitFor(() => {
      expect(fetchTabixGffData).toHaveBeenCalled();
    });

    await waitFor(() => {
      const generalError = screen.getByText('Unable to retrieve data');
      expect(generalError).toHaveClass('text-danger');
    });

    // Should not show the VCF-specific alert
    const vcfAlert = container.querySelector('.alert.alert-warning');
    expect(vcfAlert).not.toBeInTheDocument();
  });

  test('should reload the viewer when visibleVariants are cleared', async () => {
    const { rerender } = render(<GenomeFeatureWrapper {...defaultProps} visibleVariants={['MGI:allele-1']} />);

    await waitFor(() => {
      expect(GenomeFeatureViewer).toHaveBeenCalledTimes(1);
    });

    rerender(<GenomeFeatureWrapper {...defaultProps} visibleVariants={[]} />);

    await waitFor(() => {
      expect(GenomeFeatureViewer).toHaveBeenCalledTimes(2);
    });

    const latestConfig = GenomeFeatureViewer.mock.calls.at(-1)[0];
    expect(latestConfig.visibleVariants).toEqual([]);
    expect(latestConfig.tracks[0].type).toBe('ISOFORM_AND_VARIANT');
  });

  test('should reload the viewer when isoformFilter changes', async () => {
    const { rerender } = render(<GenomeFeatureWrapper {...defaultProps} isoformFilter={['MGI:transcript-1']} />);

    await waitFor(() => {
      expect(GenomeFeatureViewer).toHaveBeenCalledTimes(1);
    });

    rerender(<GenomeFeatureWrapper {...defaultProps} isoformFilter={['MGI:transcript-2']} />);

    await waitFor(() => {
      expect(GenomeFeatureViewer).toHaveBeenCalledTimes(2);
    });

    const latestConfig = GenomeFeatureViewer.mock.calls.at(-1)[0];
    expect(latestConfig.isoformFilter).toEqual(['MGI:transcript-2']);
    expect(latestConfig.tracks[0].type).toBe('ISOFORM_AND_VARIANT');
  });

  test('should ignore stale viewer loads during rapid visibleVariants changes', async () => {
    const firstLoad = createDeferred();
    const secondLoad = createDeferred();

    fetchTabixGffData.mockImplementationOnce(() => firstLoad.promise).mockImplementationOnce(() => secondLoad.promise);

    const { rerender } = render(<GenomeFeatureWrapper {...defaultProps} visibleVariants={['MGI:allele-1']} />);

    rerender(<GenomeFeatureWrapper {...defaultProps} visibleVariants={[]} />);

    secondLoad.resolve([]);
    await waitFor(() => {
      expect(GenomeFeatureViewer).toHaveBeenCalledTimes(1);
    });

    let latestConfig = GenomeFeatureViewer.mock.calls.at(-1)[0];
    expect(latestConfig.visibleVariants).toEqual([]);

    firstLoad.resolve([]);

    await waitFor(() => {
      expect(fetchTabixGffData).toHaveBeenCalledTimes(2);
    });

    expect(GenomeFeatureViewer).toHaveBeenCalledTimes(1);
    latestConfig = GenomeFeatureViewer.mock.calls.at(-1)[0];
    expect(latestConfig.visibleVariants).toEqual([]);
  });

  test('should update selected allele highlights without reloading the viewer when visibleVariants is unchanged', async () => {
    const visibleVariants = ['FB:FBal0002215', 'FB:FBal0383941'];
    const { rerender } = render(
      <GenomeFeatureWrapper {...defaultProps} allelesSelected={[]} visibleVariants={visibleVariants} />
    );

    await waitFor(() => {
      expect(GenomeFeatureViewer).toHaveBeenCalledTimes(1);
    });

    const viewerInstance = GenomeFeatureViewer.mock.results[0].value;
    expect(viewerInstance.setSelectedAlleles).not.toHaveBeenCalled();

    rerender(
      <GenomeFeatureWrapper
        {...defaultProps}
        allelesSelected={[{ id: 'FB:FBal0383941' }]}
        visibleVariants={[...visibleVariants]}
      />
    );

    await waitFor(() => {
      expect(viewerInstance.setSelectedAlleles).toHaveBeenCalledWith(['FB:FBal0383941'], '#test-viewer');
    });

    expect(GenomeFeatureViewer).toHaveBeenCalledTimes(1);
    expect(fetchTabixGffData).toHaveBeenCalledTimes(1);
    expect(fetchTabixVcfData).toHaveBeenCalledTimes(1);
  });

  test('should preserve a newer allele selection made while a visibleVariants reload is in flight', async () => {
    const reloadFetch = createDeferred();
    fetchTabixGffData.mockResolvedValueOnce([]).mockImplementationOnce(() => reloadFetch.promise);

    const { rerender } = render(
      <GenomeFeatureWrapper
        {...defaultProps}
        allelesSelected={[]}
        visibleVariants={['FB:FBal0002215', 'FB:FBal0383941', 'FB:FBal0383942']}
      />
    );

    await waitFor(() => {
      expect(GenomeFeatureViewer).toHaveBeenCalledTimes(1);
    });

    // Trigger a filter-driven reload whose fetch stays in flight
    rerender(
      <GenomeFeatureWrapper
        {...defaultProps}
        allelesSelected={[]}
        visibleVariants={['FB:FBal0002215', 'FB:FBal0383941']}
      />
    );

    await waitFor(() => {
      expect(fetchTabixGffData).toHaveBeenCalledTimes(2);
    });

    // User clicks a glyph while the filter reload is still in flight
    rerender(
      <GenomeFeatureWrapper
        {...defaultProps}
        allelesSelected={[{ id: 'FB:FBal0383941' }]}
        visibleVariants={['FB:FBal0002215', 'FB:FBal0383941']}
      />
    );

    reloadFetch.resolve([]);

    await waitFor(() => {
      expect(GenomeFeatureViewer).toHaveBeenCalledTimes(2);
    });

    const latestConfig = GenomeFeatureViewer.mock.calls.at(-1)[0];
    const latestViewer = GenomeFeatureViewer.mock.results.at(-1).value;
    expect(latestConfig.initialHighlight).toEqual(['FB:FBal0383941']);
    expect(latestViewer.setSelectedAlleles).toHaveBeenCalledWith(['FB:FBal0383941'], '#test-viewer');
  });
});
