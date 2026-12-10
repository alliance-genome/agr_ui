import {
  AUTOCOMPLETE_MAX_LENGTH,
  AUTOCOMPLETE_MAX_WORDS,
  buildAutocompleteUrl,
  isAutocompleteQueryEligible,
} from '../autocompleteGuard.js';

describe('autocompleteGuard', () => {
  it('accepts normal gene, disease, and curie queries', () => {
    expect(isAutocompleteQueryEligible('TP53')).toBe(true);
    expect(isAutocompleteQueryEligible('DOID:10763', { minLength: 2, category: 'disease_search_result' })).toBe(true);
    expect(isAutocompleteQueryEligible('a'.repeat(AUTOCOMPLETE_MAX_LENGTH))).toBe(true);
  });

  it('rejects empty, whitespace-only, malformed surrogate, or below-minLength queries', () => {
    expect(isAutocompleteQueryEligible('')).toBe(false);
    expect(isAutocompleteQueryEligible('   ')).toBe(false);
    expect(isAutocompleteQueryEligible(null)).toBe(false);
    expect(isAutocompleteQueryEligible('bad\uD800surrogate')).toBe(false);
    expect(isAutocompleteQueryEligible('a', { minLength: 2 })).toBe(false);
  });

  it('rejects oversized character or word counts', () => {
    expect(isAutocompleteQueryEligible('a'.repeat(AUTOCOMPLETE_MAX_LENGTH + 1))).toBe(false);
    const elevenWords = Array.from({ length: AUTOCOMPLETE_MAX_WORDS + 1 }, (_, i) => `w${i}`).join(' ');
    expect(isAutocompleteQueryEligible(elevenWords)).toBe(false);
  });

  it('enforces the 128-byte decoded query-string ceiling including category and multi-byte UTF-8', () => {
    const longestCategory = 'htp_dataset_search_result';
    expect(isAutocompleteQueryEligible('a'.repeat(85), { category: longestCategory })).toBe(true);
    // 50 Greek alpha chars = 100 UTF-8 bytes; with '&category=htp_dataset_search_result' (35 bytes) + 'q=' (2) = 137 > 128
    expect(isAutocompleteQueryEligible('α'.repeat(50), { category: longestCategory })).toBe(false);
  });

  it('URL-encodes query and category parameters cleanly', () => {
    expect(buildAutocompleteUrl('/api/search_autocomplete', '  a&b=c#d  ')).toBe(
      '/api/search_autocomplete?q=a%26b%3Dc%23d'
    );
    expect(buildAutocompleteUrl('/api/search_autocomplete', 'TP53', 'gene_search_result')).toBe(
      '/api/search_autocomplete?q=TP53&category=gene_search_result'
    );
  });
});
