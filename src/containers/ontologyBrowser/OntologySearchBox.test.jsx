import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import OntologySearchBox from './OntologySearchBox.jsx';
import fetchData from '../../lib/fetchData';
import { AUTOCOMPLETE_DEBOUNCE_MS } from '../../lib/autocompleteGuard.js';

jest.mock('../../lib/fetchData', () => jest.fn());

describe('OntologySearchBox autocomplete protections (KANBAN-2237)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    fetchData.mockReset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('debounces rapid typing and sends only one request after the debounce window', async () => {
    fetchData.mockResolvedValue({
      results: [{ curie: 'DOID:14330', name: "Parkinson's disease" }],
    });

    render(<OntologySearchBox onSelect={jest.fn()} category="disease_search_result" curiePrefix="DOID" />);
    const input = screen.getByRole('textbox');
    fireEvent.focus(input);

    fireEvent.change(input, { target: { value: 'pa' } });
    act(() => jest.advanceTimersByTime(40));
    fireEvent.change(input, { target: { value: 'par' } });
    act(() => jest.advanceTimersByTime(40));
    fireEvent.change(input, { target: { value: 'park' } });

    expect(fetchData).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(AUTOCOMPLETE_DEBOUNCE_MS);
    });

    expect(fetchData).toHaveBeenCalledTimes(1);
    expect(fetchData).toHaveBeenCalledWith(
      '/api/search_autocomplete?q=park&category=disease_search_result',
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
  });

  it('skips backend autocomplete for oversized pasted queries', async () => {
    const longQuery = Array.from({ length: 20 }, (_, i) => `symptom${i}`).join(' ');

    render(<OntologySearchBox onSelect={jest.fn()} category="disease_search_result" curiePrefix="DOID" />);
    const input = screen.getByRole('textbox');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: longQuery } });

    await act(async () => {
      jest.advanceTimersByTime(AUTOCOMPLETE_DEBOUNCE_MS * 2);
    });

    expect(fetchData).not.toHaveBeenCalled();
  });

  it('shows instant curie jump immediately while debouncing backend autocomplete', async () => {
    fetchData.mockResolvedValue({ results: [] });

    render(<OntologySearchBox onSelect={jest.fn()} category="disease_search_result" curiePrefix="DOID" />);
    const input = screen.getByRole('textbox');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'doid:10763' } });

    expect(screen.getByText('Jump to')).toBeInTheDocument();
    expect(screen.getByText('DOID:10763')).toBeInTheDocument();
    expect(fetchData).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(AUTOCOMPLETE_DEBOUNCE_MS);
    });

    expect(fetchData).toHaveBeenCalledTimes(1);
    expect(fetchData).toHaveBeenCalledWith(
      '/api/search_autocomplete?q=DOID%3A10763&category=disease_search_result',
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
  });

  it('aborts in-flight fetch on unmount', async () => {
    let capturedSignal;
    fetchData.mockImplementationOnce((_url, { signal }) => {
      capturedSignal = signal;
      return new Promise(() => {});
    });

    const { unmount } = render(
      <OntologySearchBox onSelect={jest.fn()} category="disease_search_result" curiePrefix="DOID" />
    );
    const input = screen.getByRole('textbox');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'asthma' } });

    await act(async () => {
      jest.advanceTimersByTime(AUTOCOMPLETE_DEBOUNCE_MS);
    });

    expect(capturedSignal.aborted).toBe(false);
    unmount();
    expect(capturedSignal.aborted).toBe(true);
  });
});
