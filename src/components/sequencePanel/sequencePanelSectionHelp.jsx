import React from 'react';

const SequencePanelSectionHelp = () => (
  <div>
    <p>
      The set of genome features contributed by each MOD is used by this section to obtain the sequence of the gene and
      a list of transcripts. Select a transcript and switch between sequence modes using the mode tabs:
    </p>
    <ul>
      <li>
        <strong>CDS</strong> - The coding sequence of the mRNA that is the result of in silico splicing.
      </li>
      <li>
        <strong>Protein</strong> - The amino acid sequence that results from in silico translation of the CDS.
      </li>
      <li>
        <strong>cDNA</strong> - The CDS with 5&apos; and 3&apos; UTRs added.
      </li>
      <li>
        <strong>Genomic</strong> - The genomic sequence from start to end with UTR, coding, and intron regions
        highlighted. When Genomic is selected, you can optionally include ±500 bp of up/downstream flanking sequence or
        collapse introns to 10 bp at each splice junction with ellipses.
      </li>
    </ul>
    <p>
      <strong>Base case convention:</strong> For coding transcripts, UPPERCASE bases indicate the coding region (CDS)
      and lowercase bases indicate UTRs, introns, and up/downstream flanking sequence. For noncoding transcripts,
      UPPERCASE bases indicate the mature transcript sequence (spliced exons when applicable) and lowercase bases
      indicate introns and flanking sequence.
    </p>
    <p>
      Use <strong>Copy FASTA</strong> to copy plain FASTA text for tools like BLAST, open the dropdown arrow next to it
      to copy color-highlighted HTML (for rich-text editors) or raw sequence without a header, or click{' '}
      <strong>Download .fa</strong> to save the FASTA file.
    </p>
    <p>
      For non-gene genome features without transcript models, curated feature sequences (and optional flanking
      sequences, when provided) are displayed directly from MOD feature notes.
    </p>
  </div>
);

export default SequencePanelSectionHelp;
