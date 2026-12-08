export const AUTOCOMPLETE_DEBOUNCE_MS = 250;
export const AUTOCOMPLETE_MAX_LENGTH = 85;
export const AUTOCOMPLETE_MAX_WORDS = 10;
export const AUTOCOMPLETE_MAX_QUERY_BYTES = 128;

const utf8ByteLength = (str) => {
  try {
    return encodeURIComponent(str).replace(/%[0-9A-F]{2}/gi, ' ').length;
  } catch {
    return Infinity;
  }
};

export const isAutocompleteQueryEligible = (
  query,
  { minLength = 1, maxLength = AUTOCOMPLETE_MAX_LENGTH, maxWords = AUTOCOMPLETE_MAX_WORDS, category } = {}
) => {
  if (typeof query !== 'string') return false;
  const trimmed = query.trim();
  if (trimmed.length < minLength || trimmed.length > maxLength) return false;
  if (trimmed.split(/\s+/).length > maxWords) return false;
  const catSegment = category ? `&category=${category}` : '';
  return utf8ByteLength(`q=${trimmed}${catSegment}`) <= AUTOCOMPLETE_MAX_QUERY_BYTES;
};

export const buildAutocompleteUrl = (baseUrl, query, category) => {
  const trimmed = typeof query === 'string' ? query.trim() : '';
  const catSegment = category ? `&category=${encodeURIComponent(category)}` : '';
  return `${baseUrl}?q=${encodeURIComponent(trimmed)}${catSegment}`;
};
