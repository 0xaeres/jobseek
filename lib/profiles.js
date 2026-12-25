// Limits and names of search profiles, shared with the interface.
// The longest About me note.
export const ABOUT_MAX = 2000;
export const MOST = 8;

export function named([first = 'My search', second]) {
  const both = second ? `${first} and ${second}` : first;
  const name = (both.length <= 40 ? both : first).slice(0, 40).trim();
  return name[0].toUpperCase() + name.slice(1);
}

// A name no other profile has. Empty without a kind.
export function suggestName(kinds, taken = []) {
  if (!kinds.length) return '';
  const name = named(kinds), used = new Set(taken.map(s => s.toLowerCase()));
  let next = name;
  for (let n = 2; used.has(next.toLowerCase()); n++) next = name.slice(0, 40 - ` ${n}`.length) + ` ${n}`;
  return next;
}
