// Release names: <Color><Fruit><index>, e.g. BlueMango6. A color+fruit pair is never reused.

export const COLORS: Record<string, string> = {
  Red: '#e5484d',
  Orange: '#f76b15',
  Amber: '#ffb224',
  Gold: '#d4a017',
  Yellow: '#f5d90a',
  Lime: '#99d52a',
  Green: '#30a46c',
  Mint: '#3dd9b4',
  Teal: '#14b8a6',
  Cyan: '#05a2c2',
  Sky: '#68ddfd',
  Blue: '#0090ff',
  Indigo: '#3e63dd',
  Violet: '#6e56cf',
  Purple: '#8e4ec6',
  Plum: '#ab4aba',
  Pink: '#d6409f',
  Rose: '#e93d82',
  Coral: '#ff7f50',
  Copper: '#b87333',
  Bronze: '#a18072',
  Olive: '#868e5b',
  Jade: '#29a383',
  Ruby: '#e54666',
};

export const FRUITS = [
  'Mango', 'Kiwi', 'Plum', 'Fig', 'Lime', 'Pear', 'Melon', 'Berry', 'Peach', 'Grape',
  'Papaya', 'Cherry', 'Quince', 'Lychee', 'Guava', 'Apple', 'Lemon', 'Apricot', 'Date',
  'Banana', 'Coconut', 'Pomelo', 'Durian', 'Damson', 'Medlar', 'Persimmon', 'Tangerine',
  'Nectarine', 'Rambutan', 'Kumquat', 'Loquat', 'Yuzu',
] as const;

export interface Release {
  index: number;
  name: string;
  color: string;
  fruit: string;
  semver: string | null;
  date: string | null;
  summary?: string;
}

export interface VersionsFile {
  history: Release[];
}

/** Picks the next unused color+fruit pair; `rand` returns [0, 1). */
export function nextName(file: VersionsFile, rand: () => number = Math.random): Release {
  const used = new Set(file.history.map((r) => `${r.color}|${r.fruit}`));
  const colors = Object.keys(COLORS);
  const free: [string, string][] = [];
  for (const c of colors) for (const f of FRUITS) if (!used.has(`${c}|${f}`)) free.push([c, f]);
  if (!free.length) throw new Error('names.ts: every color+fruit pair is used — add more colors or fruits');
  const last = file.history[file.history.length - 1];
  // avoid repeating the previous color or fruit when possible, so builds are easy to tell apart
  const fresh = free.filter(([c, f]) => c !== last?.color && f !== last?.fruit);
  const pool = fresh.length ? fresh : free;
  const [color, fruit] = pool[Math.floor(rand() * pool.length)]!;
  const index = (last?.index ?? 0) + 1;
  return { index, name: `${color}${fruit}${index}`, color, fruit, semver: null, date: null };
}

export function bumpPatch(semver: string): string {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(semver);
  if (!m) throw new Error(`not a semver: ${semver}`);
  return `${m[1]}.${m[2]}.${Number(m[3]) + 1}`;
}
