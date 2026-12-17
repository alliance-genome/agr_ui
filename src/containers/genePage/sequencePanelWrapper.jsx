import React from 'react';
import PropTypes from 'prop-types';

import SequenceWorkbench from '../../components/sequencePanel/SequenceWorkbench.jsx';
import CuratedNoteSequencePanel from '../../components/sequencePanel/CuratedNoteSequencePanel.jsx';
import { extractCuratedSequenceNotes } from '../../components/sequencePanel/sequenceUtils';
import { getSpecies } from '../../lib/utils';
import { Buffer } from 'buffer';

import { useRelease } from '../../hooks/ReleaseContextProvider.jsx';

import NoData from '../../components/noData.jsx';

window.Buffer = Buffer;

const SequencePanel = ({ species, gene, primaryId, featureType, dataProvider, relatedNotes, refseq, start, end }) => {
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

  const { dnaSequences } = extractCuratedSequenceNotes(relatedNotes);
  const curatedFallback =
    dnaSequences.length > 0 ? (
      <CuratedNoteSequencePanel
        primaryId={primaryId}
        gene={gene}
        featureType={featureType}
        dataProvider={dataProvider}
        relatedNotes={relatedNotes}
      />
    ) : null;

  const speciesConfig = getSpecies(species);
  const jBrowseGffUrlTemplate = speciesConfig?.jBrowseGffUrlTemplate;
  const jBrowsefastaurl = speciesConfig?.jBrowsefastaurl;

  if (!refseq || start == null || end == null) {
    if (curatedFallback) {
      return curatedFallback;
    }
    console.warn('SequencePanel: genomic coordinates are incomplete, skipping sequence panel rendering');
    return <NoData />;
  }

  if (!jBrowseGffUrlTemplate || !jBrowsefastaurl) {
    if (curatedFallback) {
      return curatedFallback;
    }
    console.warn(`SequencePanel: incomplete JBrowse config for species ${species}, skipping sequence panel rendering`);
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
      fallbackContent={curatedFallback}
    />
  );
};

SequencePanel.propTypes = {
  species: PropTypes.string,
  refseq: PropTypes.string,
  start: PropTypes.number,
  end: PropTypes.number,
  gene: PropTypes.string,
  primaryId: PropTypes.string,
  featureType: PropTypes.string,
  dataProvider: PropTypes.string,
  relatedNotes: PropTypes.arrayOf(PropTypes.object),
  jBrowseGffUrl: PropTypes.string,
  jBrowsefastaurl: PropTypes.string,
};

export default SequencePanel;
