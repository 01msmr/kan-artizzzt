/** Parameter im URL-Fragment: `#m4?restore=abc` → { restore: 'abc' }. */
export function hashParams(): URLSearchParams {
  const q = location.hash.split('?')[1] ?? '';
  return new URLSearchParams(q);
}

export function hashRoute(): string {
  return location.hash.slice(1).split('?')[0];
}
