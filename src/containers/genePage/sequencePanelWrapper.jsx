import React from 'react';
import PropTypes from 'prop-types';

import SequenceWorkbench from '../../components/sequencePanel/SequenceWorkbench.jsx';
import { getSpecies } from '../../lib/utils';
import { Buffer } from 'buffer';

import { useRelease } from '../../hooks/ReleaseContextProvider.jsx';

import NoData from '../../components/noData.jsx';

window.Buffer = Buffer;

const SequencePanel = ({ species, gene, refseq, start, end }) => {
  const useGetReleaseVersion = () => {
    const release = useRelease();

    if (!release.isLoading && !release.isError) {
      return release.data.releaseVersion;
    } else {
      return 'unknown';
    }
  };

  const contextReleaseVersion = useGetReleaseVersion();
  const releaseVersion = process.env.REACT_APP_JBROWSE_AGR_RELEASE || contextReleaseVersion;
  // Debug logging removed for production

  const jBrowseGffUrlTemplate = getSpecies(species).jBrowseGffUrlTemplate;
  const jBrowsefastaurl = getSpecies(species).jBrowsefastaurl;

  if (!refseq) {
    console.warn('SequencePanel: refseq is undefined, skipping sequence panel rendering');
    return <NoData />;
  }

  if (!jBrowseGffUrlTemplate) {
    console.warn(`SequencePanel: no jBrowseGffUrlTemplate for species ${species}, skipping sequence panel rendering`);
    return <NoData />;
  }

  const jBrowseGffUrl = jBrowseGffUrlTemplate.replace('{release}', releaseVersion);

  if (species === 'NCBITaxon:559292' && !refseq.startsWith('chr') && !refseq.toLowerCase().startsWith('scaffold')) {
    refseq = 'chr' + refseq;
  }
  if (
    (species === 'NCBITaxon:8355' || species === 'NCBITaxon:8364') &&
    !refseq.startsWith('Chr') &&
    !refseq.toLowerCase().startsWith('sca')
  ) {
    refseq = 'Chr' + refseq;
  }
  return (
    <SequenceWorkbench
      refseq={refseq}
      start={start}
      end={end}
      gene={gene}
      gffurl={jBrowseGffUrl}
      fastaurl={jBrowsefastaurl}
    />
  );
};

SequencePanel.propTypes = {
  species: PropTypes.string,
  refseq: PropTypes.string,
  start: PropTypes.number,
  end: PropTypes.number,
  gene: PropTypes.string,
  jBrowseGffUrl: PropTypes.string,
  jBrowsefastaurl: PropTypes.string,
};

export default SequencePanel;
