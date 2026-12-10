import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter, useLocation } from 'react-router-dom';
import SearchBarComponent from './index.jsx';
import fetchData from '../../../lib/fetchData';
import { AUTOCOMPLETE_DEBOUNCE_MS } from '../../../lib/autocompleteGuard.js';

jest.mock('../../../lib/fetchData', () => jest.fn());
jest.mock('../../../lib/analytics.js', () => ({
  autocompleteGoToPageEvent: jest.fn(),
  autocompleteSearchEvent: jest.fn(),
}));

const LocationDisplay = () => {
  const loc = useLocation();
  return <div data-testid="location">{`${loc.pathname}${loc.search}`}</div>;
};

const renderSearchBar = (initialEntry = '/') =>
  render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <SearchBarComponent />
      <LocationDisplay />
    </MemoryRouter>
  );

describe('SearchBarComponent autocomplete protections (KANBAN-2237)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    fetchData.mockReset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('debounces rapid keystrokes and sends only one encoded autocomplete request', async () => {
    fetchData.mockResolvedValue({
      results: [{ nameKey: 'TP53', name: 'TP53', category: 'gene', primaryKey: 'HGNC:11998' }],
    });

    renderSearchBar();
    const input = screen.getByRole('textbox');
    fireEvent.focus(input);

    // Simulate rapid typing / holding Backspace every 30ms
    fireEvent.change(input, { target: { value: 'T' } });
    act(() => jest.advanceTimersByTime(30));
    fireEvent.change(input, { target: { value: 'TP' } });
    act(() => jest.advanceTimersByTime(30));
    fireEvent.change(input, { target: { value: 'TP5' } });
    act(() => jest.advanceTimersByTime(30));
    fireEvent.change(input, { target: { value: 'TP53&x' } });

    expect(fetchData).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(AUTOCOMPLETE_DEBOUNCE_MS);
    });

    expect(fetchData).toHaveBeenCalledTimes(1);
    expect(fetchData).toHaveBeenCalledWith(
      '/api/search_autocomplete?q=TP53%26x',
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
  });

  it('skips autocomplete for pasted oversized text while still allowing full search submit', async () => {
    const pastedBio = Array.from({ length: 30 }, (_, i) => `researcherword${i}`).join(' ');
    expect(pastedBio.length).toBeGreaterThan(200);

    renderSearchBar();
    const input = screen.getByRole('textbox');
    fireEvent.focus(input);

    // Simulate paste + holding Backspace across 15 chars
    for (let i = 0; i < 15; i += 1) {
      fireEvent.change(input, { target: { value: pastedBio.slice(0, pastedBio.length - i) } });
      act(() => jest.advanceTimersByTime(30));
    }
    await act(async () => {
      jest.advanceTimersByTime(AUTOCOMPLETE_DEBOUNCE_MS * 2);
    });

    expect(fetchData).not.toHaveBeenCalled();

    // Pressing Enter / submitting the form still navigates to /search
    fireEvent.submit(input.closest('form'));
    expect(screen.getByTestId('location').textContent).toContain('/search?q=');
  });

  it('aborts an in-flight autocomplete request when superseded by a newer query', async () => {
    let firstSignal;
    let resolveFirst;
    fetchData
      .mockImplementationOnce((_url, { signal }) => {
        firstSignal = signal;
        return new Promise((resolve) => {
          resolveFirst = resolve;
        });
      })
      .mockResolvedValueOnce({
        results: [{ nameKey: 'BRCA2', name: 'BRCA2', category: 'gene', primaryKey: 'HGNC:1101' }],
      });

    renderSearchBar();
    const input = screen.getByRole('textbox');
    fireEvent.focus(input);

    fireEvent.change(input, { target: { value: 'BRCA1' } });
    await act(async () => {
      jest.advanceTimersByTime(AUTOCOMPLETE_DEBOUNCE_MS);
    });
    expect(fetchData).toHaveBeenCalledTimes(1);
    expect(firstSignal.aborted).toBe(false);

    // Next keystroke aborts the in-flight first request immediately
    fireEvent.change(input, { target: { value: 'BRCA2' } });
    expect(firstSignal.aborted).toBe(true);

    // Even if the first promise resolves late, it must not clobber state
    await act(async () => {
      resolveFirst({ results: [{ nameKey: 'STALE', name: 'STALE', category: 'gene', primaryKey: 'HGNC:1' }] });
      jest.advanceTimersByTime(AUTOCOMPLETE_DEBOUNCE_MS);
    });

    expect(fetchData).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('STALE')).not.toBeInTheDocument();
  });

  it('handles HTTP 400 / 429 failures gracefully and clears stale suggestions', async () => {
    fetchData
      .mockResolvedValueOnce({
        results: [{ nameKey: 'TP53', name: 'TP53', category: 'gene', primaryKey: 'HGNC:11998' }],
      })
      .mockRejectedValueOnce(new Error('400 Bad Request'));

    renderSearchBar();
    const input = screen.getByRole('textbox');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'TP53' } });

    await act(async () => {
      jest.advanceTimersByTime(AUTOCOMPLETE_DEBOUNCE_MS);
    });
    expect(screen.getByText('TP53')).toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'TP53X' } });
    await act(async () => {
      jest.advanceTimersByTime(AUTOCOMPLETE_DEBOUNCE_MS);
    });

    expect(fetchData).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('TP53')).not.toBeInTheDocument();
    expect(screen.queryAllByRole('option')).toHaveLength(0);
  });

  it('cancels a pending debounced fetch on form submit or unmount', async () => {
    const { unmount } = renderSearchBar();
    const input = screen.getByRole('textbox');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'TP53' } });
    fireEvent.submit(input.closest('form'));

    await act(async () => {
      jest.advanceTimersByTime(AUTOCOMPLETE_DEBOUNCE_MS * 2);
    });
    expect(fetchData).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: 'BRCA1' } });
    unmount();
    await act(async () => {
      jest.advanceTimersByTime(AUTOCOMPLETE_DEBOUNCE_MS * 2);
    });
    expect(fetchData).not.toHaveBeenCalled();
  });
});
