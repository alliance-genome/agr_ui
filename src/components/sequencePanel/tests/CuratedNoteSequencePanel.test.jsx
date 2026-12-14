import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import CuratedNoteSequencePanel from '../CuratedNoteSequencePanel.jsx';

describe('CuratedNoteSequencePanel', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.localStorage.clear();
    Object.assign(navigator, {
      clipboard: {
        writeText: jest.fn().mockResolvedValue(undefined),
        write: jest.fn().mockResolvedValue(undefined),
      },
    });
  });

  it('renders a single DNA_sequence note, toggles flanking_sequences, searches motifs, and copies FASTA', async () => {
    render(
      <CuratedNoteSequencePanel
        primaryId="WB:WBsf976143"
        gene="GLD-1 binding site"
        featureType="binding_site"
        dataProvider="WormBase"
        relatedNotes={[
          { noteType: { name: 'DNA_sequence' }, freeText: 'TTTTAAC' },
          { noteType: { name: 'flanking_sequences' }, freeText: 'gtacac|cagaaa' },
        ]}
      />
    );

    expect(screen.getByTestId('curated-sequence-defline')).toHaveTextContent(
      '>WB:WBsf976143 GLD-1 binding site [binding_site]'
    );
    expect(screen.getByTestId('curated-sequence-length-badge')).toHaveTextContent('7 bp');
    expect(screen.getByTestId('curated-sequence-body')).toHaveTextContent('TTTTAAC');
    expect(screen.getByText(/WormBase curated feature note/i)).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText(/Include flanking sequence/i));
    expect(screen.getByTestId('curated-sequence-defline')).toHaveTextContent(
      '>WB:WBsf976143-flanking GLD-1 binding site [binding_site]'
    );
    expect(screen.getByTestId('curated-sequence-length-badge')).toHaveTextContent('19 bp');
    expect(screen.getByTestId('curated-sequence-body')).toHaveTextContent('gtacacTTTTAACcagaaa');

    fireEvent.change(screen.getByLabelText(/Find motif in sequence/i), { target: { value: 'TTTT' } });
    expect(screen.getByTestId('curated-motif-hit-count')).toHaveTextContent('1 hit');

    fireEvent.click(screen.getByRole('button', { name: /Copy FASTA/i }));
    await waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
        '>WB:WBsf976143-flanking GLD-1 binding site [binding_site]\ngtacacTTTTAACcagaaa'
      );
    });
  });

  it('renders a Sequence selector for multiple DNA_sequence notes and handles RNA U bases', () => {
    render(
      <CuratedNoteSequencePanel
        primaryId="WB:WBsf019184"
        gene="miRNA binding site"
        featureType="binding_site"
        relatedNotes={[
          { noteType: { name: 'DNA_sequence' }, freeText: 'ucuaucucaggaa' },
          { noteType: { name: 'DNA_sequence' }, freeText: 'ATGGCC' },
        ]}
      />
    );

    const select = screen.getByLabelText(/^Sequence$/i);
    expect(select).toBeInTheDocument();
    expect(screen.getByTestId('curated-sequence-length-badge')).toHaveTextContent('13 nt');
    expect(screen.getByTestId('curated-sequence-defline')).toHaveTextContent('>WB:WBsf019184-seq1');
    expect(screen.queryByLabelText(/Include flanking sequence/i)).not.toBeInTheDocument();

    fireEvent.change(select, { target: { value: '1' } });
    expect(screen.getByTestId('curated-sequence-defline')).toHaveTextContent('>WB:WBsf019184-seq2');
    expect(screen.getByTestId('curated-sequence-length-badge')).toHaveTextContent('6 bp');
    expect(screen.getByTestId('curated-sequence-body')).toHaveTextContent('ATGGCC');
  });

  it('does not attach flanking sequences when multiple DNA_sequence notes exist (even with equal counts)', () => {
    render(
      <CuratedNoteSequencePanel
        primaryId="WB:WBsf999999"
        relatedNotes={[
          { noteType: { name: 'DNA_sequence' }, freeText: 'TTTTAAC' },
          { noteType: { name: 'DNA_sequence' }, freeText: 'GGGGCCC' },
          { noteType: { name: 'flanking_sequences' }, freeText: 'aaaa|tttt' },
          { noteType: { name: 'flanking_sequences' }, freeText: 'cccc|gggg' },
        ]}
      />
    );

    expect(screen.queryByLabelText(/Include flanking sequence/i)).not.toBeInTheDocument();
  });

  it('renders NoData when no DNA_sequence notes are present', () => {
    render(
      <CuratedNoteSequencePanel
        primaryId="WB:WBsf000000"
        relatedNotes={[{ noteType: { name: 'comment' }, freeText: 'just a comment' }]}
      />
    );

    expect(screen.queryByTestId('curated-note-sequence-panel')).not.toBeInTheDocument();
  });

  it('remembers Include flanking sequence preference across curated feature pages', () => {
    const { unmount } = render(
      <CuratedNoteSequencePanel
        primaryId="WB:WBsf976143"
        relatedNotes={[
          { noteType: { name: 'DNA_sequence' }, freeText: 'TTTTAAC' },
          { noteType: { name: 'flanking_sequences' }, freeText: 'gtacac|cagaaa' },
        ]}
      />
    );
    fireEvent.click(screen.getByLabelText(/Include flanking sequence/i));
    unmount();

    render(
      <CuratedNoteSequencePanel
        primaryId="WB:WBsf019184"
        relatedNotes={[
          { noteType: { name: 'DNA_sequence' }, freeText: 'ucuaucucaggaa' },
          { noteType: { name: 'flanking_sequences' }, freeText: 'aaa|ttt' },
        ]}
      />
    );
    expect(screen.getByLabelText(/Include flanking sequence/i)).toBeChecked();
    expect(screen.getByTestId('curated-sequence-body')).toHaveTextContent('aaaucuaucucaggaattt');
  });
});
