/** Empty Walmart diagnostic envelopes are present on complete public listings. */
export function walmartResponseHasErrors(value) {
  if (value === null || value === undefined) return false;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return true;
  const allowed = new Set(['correlationId', 'source', 'errorCodes', 'errors']);
  if (Object.keys(value).some(key => !allowed.has(key))) return true;
  for (const key of ['correlationId', 'source']) {
    if (value[key] !== undefined && value[key] !== null && typeof value[key] !== 'string') return true;
  }
  for (const key of ['errorCodes', 'errors']) {
    const entries = value[key];
    if (entries !== undefined && entries !== null && (!Array.isArray(entries) || entries.length !== 0)) return true;
  }
  return false;
}
