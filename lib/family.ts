// Personal family planner at /f. All state lives in one Supabase table
// (family_board) as two JSON rows: 'items' (the library) and 'week' (the
// current week's sheet). Old weeks are not kept.

export type Kind = 'task' | 'md' | 'pranz' | 'cina' | 'alt';

export type Item = {
  id: string;
  k: Kind;
  n: string; // name
  c?: string; // short code, e.g. AP
  w?: string; // who, e.g. ED, AL, AL/ED
};

// A thing placed in a day/time slot. Copied from the item when added, so
// editing or deleting the library entry later doesn't change past slots.
export type Entry = { t: string; k: Kind; c?: string; w?: string; d?: 1 };

export type Meal = 'md' | 'pranz' | 'cina';

export type Week = {
  start: string; // Monday, YYYY-MM-DD
  days: Record<string, Entry[]>[]; // 7 days, Monday first; key = slot
  meals?: Partial<Record<Meal, Entry[]>>[]; // 7 days, separate meal calendar (no hours)
};

export const MEALS_COLS: { k: Meal; label: string }[] = [
  { k: 'md', label: 'Mic dejun' },
  { k: 'pranz', label: 'Prânz' },
  { k: 'cina', label: 'Cină' },
];

export const KINDS: { k: Kind; label: string }[] = [
  { k: 'task', label: 'Sarcini' },
  { k: 'md', label: 'Mic dejun' },
  { k: 'pranz', label: 'Prânz' },
  { k: 'cina', label: 'Cină' },
  { k: 'alt', label: 'Altele' },
];

export const DAYS = ['Luni', 'Marți', 'Miercuri', 'Joi', 'Vineri', 'Sâmbătă', 'Duminică'];

export const SLOTS = [
  '07:00', '08:00', '09:00', '10:00', '11:00', '11:30', '12:00', '13:00', '14:00',
  '15:00', '16:00', '17:00', '18:00', '19:00', '20:00', '21:00', '22:00', '23:00',
];

export function mondayOf(date = new Date()): string {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function emptyWeek(start = mondayOf()): Week {
  return { start, days: Array.from({ length: 7 }, () => ({})), meals: Array.from({ length: 7 }, () => ({})) };
}

const TASKS: [string, string, string][] = [
  ['AP', 'Aspirator', 'ED'],
  ['MD', 'Mic dejun', 'AL/ED'],
  ['SP', 'Sters praf', 'ED'],
  ['CB', 'Curatat baie', 'AL'],
  ['CM', 'Cumparaturi', 'ED'],
  ['G', 'Gatit', 'AL'],
  ['OS', 'Ordine seara', 'AL'],
  ['SH', 'Spalat haine', 'AL'],
  ['CH', 'Calcat haine', 'AL'],
  ['SL', 'Schimbat lenjerie', 'AL'],
  ['CG', 'Curatat geamuri', 'ED'],
  ['SMB', 'Sters mobila bucatarie', 'AL'],
  ['MB', 'Mop bucatarie/baie', 'AL'],
];

const MEALS: Record<'md' | 'pranz' | 'cina', string[]> = {
  md: [
    'Chiftelute din dovlecel cu patrunjel si usturoi',
    'Sandwich cu branza si unt + cascaval, ceai/kefir',
    'Hummus + masline cu paine',
    'Placinta de cartof cu branza si ou',
    'Omleta cu salata de rosii',
    'Porridge',
    'Gris cu lapte',
    'Oua ochi/posate cu ardei, broccoli, rosii, avocado si branza',
    'Budinca de chia cu peanut butter si fructe',
    'Bruschete cu rosii, usturoi si oregano',
    'Pate de pui',
    'French toast cu fructe si creme fraiche',
  ],
  pranz: [
    'Ciorba de pui cu galuste',
    'Ciorba de perisoare',
    'Ciorba de vacuta',
    'Legume trase la tigaie cu vita/pui',
    'Supa crema de rosii',
    'Supa crema de ciuperci',
    'Cartofi cu branza la cuptor',
  ],
  cina: [
    'Varza tocata cu porc',
    'Chiftelute cu piure',
    'Ostropel cu piure',
    'Tocanita cu porc sau vita',
    'Pilaf cu ciuperci si pui',
    'Pilaf',
    'Musaca',
    'Mazare',
    'Ficatei cu mamaliga',
    'Peste cu orez',
    'Risotto cu mazare si panceta',
    'Paste',
    'Fasole pastai',
    'Pui la cuptor cu legume',
  ],
};

const OTHER = [
  'Trezire', 'Gustare', 'Pranz', 'Cina', 'Colectie cumparaturi', 'Comanda cumparaturi',
  'Curatat legume', 'Plan mancare', 'Protectie pat', 'Curatat balustrada balcon', 'MP',
];

let n = 0;
const id = () => `s${++n}`;

export const SEED_ITEMS: Item[] = [
  ...TASKS.map(([c, name, w]) => ({ id: id(), k: 'task' as Kind, n: name, c, w })),
  ...(Object.keys(MEALS) as ('md' | 'pranz' | 'cina')[]).flatMap((k) =>
    MEALS[k].map((name) => ({ id: id(), k, n: name })),
  ),
  ...OTHER.map((name) => ({ id: id(), k: 'alt' as Kind, n: name })),
];

export function entryFrom(item: Item, suffix = ''): Entry {
  const e: Entry = { t: item.n + suffix, k: item.k };
  if (item.c) e.c = item.c;
  if (item.w) e.w = item.w;
  return e;
}

// The recurring responsibilities sheet, as given in the original spreadsheet.
export function seedWeek(): Week {
  const task = (c: string, suffix = '') => entryFrom(SEED_ITEMS.find((i) => i.c === c)!, suffix);
  const alt = (t: string): Entry => ({ t, k: 'alt' });
  const base = (): Record<string, Entry[]> => ({
    '07:00': [alt('Trezire')],
    '08:00': [task('MD')],
    '11:00': [alt('Gustare')],
    '11:30': [alt('Pranz')],
    '15:00': [alt('Gustare')],
    '17:00': [alt('Cina')],
    '21:00': [task('OS')],
  });
  const w = emptyWeek();
  w.days = Array.from({ length: 7 }, base);
  const add = (day: number, slot: string, ...es: Entry[]) => {
    w.days[day][slot] = [...(w.days[day][slot] ?? []), ...es];
  };
  add(0, '09:00', task('SL', ' copii'), alt('Colectie cumparaturi'));
  add(0, '12:00', task('SL', ' parinti'), task('SH'));
  add(0, '13:00', alt('MP'), alt('Curatat legume'));
  add(1, '12:00', task('AP'), task('G'));
  add(2, '12:00', task('SH'));
  add(2, '21:00', alt('Plan mancare'));
  add(3, '09:00', task('SL', ' copii'), alt('Colectie cumparaturi'));
  add(3, '10:00', task('AP'), task('SP'));
  add(3, '12:00', task('SL', ' parinti'), alt('Protectie pat'), alt('Curatat balustrada balcon'));
  add(3, '13:00', task('SMB'));
  add(4, '09:00', task('G'));
  add(4, '12:00', task('CB'), task('SH'));
  add(4, '13:00', task('CB'));
  add(4, '14:00', task('CB'));
  add(4, '21:00', alt('MP'));
  add(5, '09:00', task('AP'), alt('Comanda cumparaturi'));
  add(5, '21:00', task('CH'));
  return w;
}
