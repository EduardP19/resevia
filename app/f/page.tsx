'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DAYS, KINDS, MEALS_COLS, SLOTS, emptyWeek, entryFrom, mondayOf, seedWeek,
  type Entry, type Item, type Kind, type Meal, type Week,
} from '@/lib/family';

type Tab = 'zi' | 'sapt' | 'mancare' | 'lista';
type Cell = { mode: 'slot'; day: number; slot: string } | { mode: 'meal'; day: number; meal: Meal };

const PIN_KEY = 'f_pin';
// Plain system font everywhere: clear and easy to read, no styling fonts.
const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif';
const todayIdx = () => (new Date().getDay() + 6) % 7;

function nowSlot() {
  const d = new Date();
  const m = d.getHours() * 60 + d.getMinutes();
  let cur = '';
  for (const s of SLOTS) {
    const [h, mm] = s.split(':').map(Number);
    if (h * 60 + mm <= m) cur = s;
  }
  return cur;
}

function dateOf(start: string, day: number) {
  const [y, m, d] = start.split('-').map(Number);
  return new Date(y, m - 1, d + day);
}

function weekLabel(start: string) {
  const f = (d: Date) => d.toLocaleDateString('ro-RO', { day: 'numeric', month: 'short' });
  return `${f(dateOf(start, 0))} – ${f(dateOf(start, 6))}`;
}

function chipColor(e: { k: Kind; w?: string }) {
  if (e.k === 'task') {
    if (e.w === 'ED') return 'bg-blue-100 text-blue-900 border-blue-200';
    if (e.w === 'AL') return 'bg-pink-100 text-pink-900 border-pink-200';
    return 'bg-violet-100 text-violet-900 border-violet-200';
  }
  if (e.k === 'md') return 'bg-amber-100 text-amber-900 border-amber-200';
  if (e.k === 'pranz') return 'bg-orange-100 text-orange-900 border-orange-200';
  if (e.k === 'cina') return 'bg-emerald-100 text-emerald-900 border-emerald-200';
  return 'bg-slate-100 text-slate-800 border-slate-200';
}

const mealsOf = (w: Week, d: number) => w.meals?.[d] ?? {};
const uid = () => Math.random().toString(36).slice(2, 9);

export default function FamilyPage() {
  const [pin, setPin] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [week, setWeek] = useState<Week | null>(null);
  const [tab, setTab] = useState<Tab>('zi');
  const [day, setDay] = useState(todayIdx());
  const [cell, setCell] = useState<Cell | null>(null);
  const [newWeekOpen, setNewWeekOpen] = useState(false);
  const [status, setStatus] = useState<'' | 'saving' | 'error'>('');

  const pending = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const weekRef = useRef<Week | null>(null);
  const itemsRef = useRef<Item[]>([]);

  const load = useCallback(async (p: string) => {
    const res = await fetch('/api/f', { headers: { 'x-pin': p }, cache: 'no-store' });
    if (res.status === 401) return false;
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Eroare');
    const data = await res.json();
    itemsRef.current = data.items;
    weekRef.current = data.week;
    setItems(data.items);
    setWeek(data.week);
    return true;
  }, []);

  useEffect(() => {
    // Saved PIN in localStorage, or the server's cookie (sent automatically).
    const p = localStorage.getItem(PIN_KEY) || '';
    load(p)
      .then((ok) => {
        if (ok) setPin(p || 'cookie');
        else localStorage.removeItem(PIN_KEY);
      })
      .catch(() => p && setPin(p))
      .finally(() => setReady(true));
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/f-sw.js', { scope: '/f' }).catch(() => {});
    }
  }, [load]);

  // Pick up changes made on the other phone when the app comes back to front.
  useEffect(() => {
    if (!pin) return;
    const onVis = () => {
      if (document.visibilityState === 'visible' && !Object.keys(pending.current).length) {
        load(pin).catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [pin, load]);

  const queueSave = useCallback(
    (id: 'items' | 'week', data: unknown) => {
      if (!pin) return;
      clearTimeout(pending.current[id]);
      setStatus('saving');
      pending.current[id] = setTimeout(async () => {
        try {
          const res = await fetch('/api/f', {
            method: 'PUT',
            headers: { 'content-type': 'application/json', 'x-pin': pin },
            body: JSON.stringify({ id, data }),
          });
          if (!res.ok) throw new Error();
          delete pending.current[id];
          if (!Object.keys(pending.current).length) setStatus('');
        } catch {
          delete pending.current[id];
          setStatus('error');
        }
      }, 400);
    },
    [pin],
  );

  const commitWeek = (next: Week) => {
    weekRef.current = next;
    setWeek(next);
    queueSave('week', next);
  };
  const commitItems = (next: Item[]) => {
    itemsRef.current = next;
    setItems(next);
    queueSave('items', next);
  };

  // Change the entries of one cell (an hour slot or a day's meal).
  const editCell = (c: Cell, fn: (list: Entry[]) => Entry[]) => {
    const w = weekRef.current;
    if (!w) return;
    if (c.mode === 'slot') {
      const days = w.days.map((x, i) => {
        if (i !== c.day) return x;
        const list = fn([...(x[c.slot] ?? [])]);
        const copy = { ...x };
        if (list.length) copy[c.slot] = list;
        else delete copy[c.slot];
        return copy;
      });
      commitWeek({ ...w, days });
    } else {
      const meals = Array.from({ length: 7 }, (_, i) => {
        const x = { ...mealsOf(w, i) };
        if (i === c.day) {
          const list = fn([...(x[c.meal] ?? [])]);
          if (list.length) x[c.meal] = list;
          else delete x[c.meal];
        }
        return x;
      });
      commitWeek({ ...w, meals });
    }
  };

  const listOf = (c: Cell): Entry[] =>
    !week ? [] : c.mode === 'slot' ? week.days[c.day][c.slot] ?? [] : mealsOf(week, c.day)[c.meal] ?? [];

  const addEntry = (c: Cell, e: Entry) => editCell(c, (l) => [...l, e]);
  const removeEntry = (c: Cell, i: number) => editCell(c, (l) => l.filter((_, j) => j !== i));
  const toggleEntry = (c: Cell, i: number) =>
    editCell(c, (l) =>
      l.map((e, j) => {
        if (j !== i) return e;
        const { d: done, ...rest } = e;
        return done ? rest : { ...rest, d: 1 };
      }),
    );

  const startNewWeek = (mode: 'keep' | 'seed' | 'empty') => {
    const start = mondayOf();
    let next: Week;
    if (mode === 'seed') next = { ...seedWeek(), start };
    else if (mode === 'empty') next = emptyWeek(start);
    else {
      next = {
        ...emptyWeek(start),
        days: (weekRef.current ?? emptyWeek()).days.map((x) => {
          const out: Record<string, Entry[]> = {};
          for (const [slot, list] of Object.entries(x)) {
            const kept = list
              .filter((e) => e.k === 'task' || e.k === 'alt')
              .map(({ d: _done, ...rest }) => rest);
            if (kept.length) out[slot] = kept;
          }
          return out;
        }),
      };
    }
    commitWeek(next);
    setNewWeekOpen(false);
    setDay(todayIdx());
  };

  const shell = (child: React.ReactNode) => (
    <div style={{ fontFamily: FONT }} className="min-h-dvh bg-white text-base text-black">
      {child}
    </div>
  );

  if (!ready) return shell(null);
  if (!pin) {
    return shell(
      <PinScreen
        onSubmit={async (p) => {
          const ok = await load(p).catch(() => false);
          if (ok) {
            localStorage.setItem(PIN_KEY, p);
            setPin(p);
          }
          return ok;
        }}
      />,
    );
  }
  if (!week) {
    return shell(
      <div className="grid min-h-dvh place-items-center p-6 text-center">
        <div>
          Nu am putut încărca datele.
          <button className="mx-auto mt-3 block rounded-lg bg-violet-700 px-4 py-2 text-white" onClick={() => load(pin)}>
            Reîncearcă
          </button>
        </div>
      </div>,
    );
  }

  const stale = week.start !== mondayOf();
  const today = stale ? -1 : todayIdx();

  return shell(
    <div className="pb-[calc(4.5rem+env(safe-area-inset-bottom))]">
      <header className="sticky top-0 z-20 border-b border-slate-300 bg-white pt-[env(safe-area-inset-top)]">
        <div className="flex items-center justify-between px-4 py-3">
          <div>
            <div className="text-lg font-bold">Plan Familie</div>
            <div className="text-sm text-slate-600">Săptămâna {weekLabel(week.start)}</div>
          </div>
          <div className="flex items-center gap-2">
            {status === 'saving' && <span className="text-sm text-slate-600">Se salvează…</span>}
            {status === 'error' && (
              <button className="text-sm text-red-700" onClick={() => queueSave('week', weekRef.current)}>
                Eroare, reîncearcă
              </button>
            )}
            <button
              onClick={() => setNewWeekOpen(true)}
              className="rounded-lg border border-violet-700 px-3 py-2 text-sm font-semibold text-violet-700"
            >
              Săptămână nouă
            </button>
          </div>
        </div>
        {stale && (
          <button
            onClick={() => setNewWeekOpen(true)}
            className="block w-full bg-amber-100 px-4 py-2 text-left text-sm text-amber-900"
          >
            Sheet-ul e din altă săptămână. Atinge ca să pornești săptămâna curentă.
          </button>
        )}
        {tab === 'zi' && (
          <div className="grid grid-cols-7 gap-1 px-2 pb-2">
            {DAYS.map((name, i) => (
              <button
                key={name}
                onClick={() => setDay(i)}
                className={`rounded-lg py-1.5 text-center text-sm ${
                  i === day ? 'bg-violet-700 text-white' : i === today ? 'bg-violet-100 text-violet-800' : 'text-slate-700'
                }`}
              >
                <div className="font-semibold">{name.slice(0, 2)}</div>
                <div>{dateOf(week.start, i).getDate()}</div>
              </button>
            ))}
          </div>
        )}
      </header>

      {tab === 'zi' && (
        <DayView
          week={week}
          day={day}
          live={day === today}
          onOpen={(c) => setCell(c)}
          onToggle={toggleEntry}
          onRemove={removeEntry}
        />
      )}
      {tab === 'sapt' && <WeekView week={week} today={today} onOpen={(d, slot) => setCell({ mode: 'slot', day: d, slot })} />}
      {tab === 'mancare' && <MealView week={week} today={today} onOpen={(d, meal) => setCell({ mode: 'meal', day: d, meal })} />}
      {tab === 'lista' && <Library items={items} onChange={commitItems} />}

      <nav className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-4 border-t border-slate-300 bg-white pb-[env(safe-area-inset-bottom)]">
        {([
          ['zi', 'Zi'],
          ['sapt', 'Săptămână'],
          ['mancare', 'Mâncare'],
          ['lista', 'Listă'],
        ] as [Tab, string][]).map(([t, label]) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`py-3.5 text-[15px] font-semibold ${tab === t ? 'text-violet-700 underline underline-offset-4' : 'text-slate-600'}`}
          >
            {label}
          </button>
        ))}
      </nav>

      {cell && (
        <CellSheet
          cell={cell}
          entries={listOf(cell)}
          items={items}
          onAdd={(e) => addEntry(cell, e)}
          onRemove={(i) => removeEntry(cell, i)}
          onToggle={(i) => toggleEntry(cell, i)}
          onClose={() => setCell(null)}
        />
      )}

      {newWeekOpen && (
        <Modal onClose={() => setNewWeekOpen(false)}>
          <h2 className="text-lg font-bold">Săptămână nouă</h2>
          <p className="mt-1 text-slate-700">
            Pornește săptămâna {weekLabel(mondayOf())}. Sheet-ul curent se înlocuiește.
          </p>
          <div className="mt-4 grid gap-2">
            <button onClick={() => startNewWeek('keep')} className="rounded-xl bg-violet-700 px-4 py-3 text-left text-white">
              <div className="font-semibold">Păstrează sarcinile</div>
              <div className="text-sm">Golește mâncarea și bifele</div>
            </button>
            <button onClick={() => startNewWeek('seed')} className="rounded-xl border border-slate-300 px-4 py-3 text-left">
              <div className="font-semibold">Planul inițial</div>
              <div className="text-sm text-slate-600">Responsabilitățile din spreadsheet</div>
            </button>
            <button onClick={() => startNewWeek('empty')} className="rounded-xl border border-slate-300 px-4 py-3 text-left">
              <div className="font-semibold">Gol complet</div>
              <div className="text-sm text-slate-600">Fără nimic</div>
            </button>
          </div>
        </Modal>
      )}
    </div>,
  );
}

function PinScreen({ onSubmit }: { onSubmit: (p: string) => Promise<boolean> }) {
  const [val, setVal] = useState('');
  const [err, setErr] = useState(false);
  const [busy, setBusy] = useState(false);

  const press = async (k: string) => {
    if (busy) return;
    if (k === '⌫') return setVal((v) => v.slice(0, -1));
    const next = (val + k).slice(0, 4);
    setVal(next);
    setErr(false);
    if (next.length === 4) {
      setBusy(true);
      const ok = await onSubmit(next);
      setBusy(false);
      if (!ok) {
        setErr(true);
        setVal('');
      }
    }
  };

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-8 p-6">
      <div className="text-center">
        <div className="text-2xl font-bold">Plan Familie</div>
        <div className={`mt-1 ${err ? 'text-red-700' : 'text-slate-600'}`}>
          {err ? 'PIN greșit' : busy ? 'Se verifică…' : 'Introdu PIN-ul'}
        </div>
      </div>
      <div className="flex gap-3">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={`h-4 w-4 rounded-full ${i < val.length ? 'bg-violet-700' : 'bg-slate-300'}`} />
        ))}
      </div>
      <div className="grid grid-cols-3 gap-3">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map((k, i) =>
          k ? (
            <button
              key={i}
              onClick={() => press(k)}
              className="h-16 w-16 rounded-full border border-slate-300 text-2xl font-semibold active:bg-violet-100"
            >
              {k}
            </button>
          ) : (
            <span key={i} />
          ),
        )}
      </div>
    </div>
  );
}

function Chip({
  e, onToggle, onRemove, small, wrap,
}: { e: Entry; onToggle?: () => void; onRemove?: () => void; small?: boolean; wrap?: boolean }) {
  return (
    <span
      className={`inline-flex max-w-full items-center rounded-lg border ${chipColor(e)} ${
        small ? 'px-1.5 py-0.5 text-sm' : 'text-[15px]'
      } ${e.d ? 'opacity-50' : ''}`}
    >
      <span
        role={onToggle ? 'button' : undefined}
        onClick={onToggle}
        className={`flex min-w-0 items-center gap-1.5 ${small ? '' : 'py-1.5 pl-2.5'} ${onRemove || small ? '' : 'pr-2.5'} ${
          e.d ? 'line-through' : ''
        }`}
      >
        {e.c && <b className="shrink-0">{e.c}</b>}
        <span className={wrap ? 'whitespace-normal break-words' : 'truncate'}>{e.t}</span>
        {e.w && !small && <span className="shrink-0 text-sm font-semibold">({e.w})</span>}
      </span>
      {onRemove && (
        <button onClick={onRemove} aria-label="Scoate" className="px-2.5 py-1.5 text-lg leading-none">
          ×
        </button>
      )}
    </span>
  );
}

function DayView({
  week, day, live, onOpen, onToggle, onRemove,
}: {
  week: Week; day: number; live: boolean;
  onOpen: (c: Cell) => void;
  onToggle: (c: Cell, i: number) => void;
  onRemove: (c: Cell, i: number) => void;
}) {
  const now = live ? nowSlot() : '';
  const nowRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    nowRef.current?.scrollIntoView({ block: 'center' });
  }, [day]);
  const meals = mealsOf(week, day);

  return (
    <div>
      {/* The day's meals, from the separate meal calendar. */}
      <div className="grid grid-cols-3 gap-2 border-b border-slate-300 bg-slate-50 p-3">
        {MEALS_COLS.map((m) => (
          <button
            key={m.k}
            onClick={() => onOpen({ mode: 'meal', day, meal: m.k })}
            className="min-w-0 rounded-lg border border-slate-300 bg-white p-2 text-left"
          >
            <div className="text-sm font-bold text-slate-700">{m.label}</div>
            <div className="text-[15px] leading-snug">
              {(meals[m.k] ?? []).map((e) => e.t).join(', ') || <span className="text-slate-400">—</span>}
            </div>
          </button>
        ))}
      </div>

      <div className="divide-y divide-slate-200">
        {SLOTS.map((slot) => {
          const c: Cell = { mode: 'slot', day, slot };
          const list = week.days[day][slot] ?? [];
          const isNow = slot === now;
          return (
            <div
              key={slot}
              ref={isNow ? nowRef : undefined}
              className={`flex gap-3 px-3 ${list.length ? 'py-2.5' : 'py-1'} ${isNow ? 'bg-violet-50' : ''}`}
            >
              <div className={`w-14 shrink-0 pt-1.5 tabular-nums ${isNow ? 'font-bold text-violet-700' : 'text-slate-600'}`}>
                {slot}
              </div>
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                {list.map((e, i) => (
                  <Chip key={i} e={e} onToggle={() => onToggle(c, i)} onRemove={() => onRemove(c, i)} />
                ))}
                <button
                  onClick={() => onOpen(c)}
                  aria-label={`Adaugă la ${slot}`}
                  className="h-9 w-9 rounded-lg border border-dashed border-slate-400 text-xl leading-none text-slate-600"
                >
                  +
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function WeekView({ week, today, onOpen }: { week: Week; today: number; onOpen: (d: number, slot: string) => void }) {
  return (
    <div className="overflow-x-auto">
      <table className="border-separate border-spacing-0 text-left">
        <thead>
          <tr>
            <th className="sticky left-0 z-10 bg-white" />
            {DAYS.map((d, i) => (
              <th
                key={d}
                className={`min-w-[128px] border-b border-slate-300 px-2 py-2 text-sm font-bold ${
                  i === today ? 'text-violet-700' : 'text-slate-700'
                }`}
              >
                {d} {dateOf(week.start, i).getDate()}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {SLOTS.map((slot) => (
            <tr key={slot}>
              <td className="sticky left-0 z-10 border-b border-slate-300 bg-white px-2 align-top text-sm tabular-nums text-slate-600">
                <div className="pt-1.5">{slot}</div>
              </td>
              {DAYS.map((d, i) => (
                <td
                  key={d}
                  onClick={() => onOpen(i, slot)}
                  className={`h-10 max-w-[128px] cursor-pointer border-b border-l border-slate-300 p-1 align-top active:bg-violet-100 ${
                    i === today ? 'bg-violet-50' : ''
                  }`}
                >
                  <div className="flex flex-col items-start gap-0.5">
                    {(week.days[i][slot] ?? []).map((e, j) => (
                      <Chip key={j} e={e} small />
                    ))}
                  </div>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Meal calendar: days only, no hours. Rows = days, columns = meals.
function MealView({ week, today, onOpen }: { week: Week; today: number; onOpen: (d: number, m: Meal) => void }) {
  return (
    <table className="w-full table-fixed border-collapse text-left">
      <thead>
        <tr className="bg-slate-50">
          <th className="w-14 border-b border-slate-300 p-2" />
          {MEALS_COLS.map((m) => (
            <th key={m.k} className="border-b border-l border-slate-300 p-2 text-sm font-bold text-slate-700">
              {m.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {DAYS.map((d, i) => (
          <tr key={d} className={i === today ? 'bg-violet-50' : ''}>
            <td className={`border-b border-slate-300 p-2 align-top text-sm ${i === today ? 'font-bold text-violet-700' : 'text-slate-700'}`}>
              <div className="font-semibold">{d.slice(0, 2)}</div>
              <div>{dateOf(week.start, i).getDate()}</div>
            </td>
            {MEALS_COLS.map((m) => (
              <td
                key={m.k}
                onClick={() => onOpen(i, m.k)}
                className="h-16 cursor-pointer border-b border-l border-slate-300 p-1.5 align-top active:bg-violet-100"
              >
                <div className="flex flex-col items-start gap-1">
                  {(mealsOf(week, i)[m.k] ?? []).map((e, j) => (
                    <Chip key={j} e={e} small wrap />
                  ))}
                </div>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function KindTabs({
  value, onChange, kinds,
}: { value: Kind; onChange: (k: Kind) => void; kinds: Kind[] }) {
  return (
    <div className="flex gap-1.5 overflow-x-auto pb-1">
      {KINDS.filter((o) => kinds.includes(o.k)).map((o) => (
        <button
          key={o.k}
          onClick={() => onChange(o.k)}
          className={`shrink-0 rounded-full px-3.5 py-2 text-sm font-semibold ${
            value === o.k ? 'bg-violet-700 text-white' : 'border border-slate-300 text-slate-700'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function CellSheet({
  cell, entries, items, onAdd, onRemove, onToggle, onClose,
}: {
  cell: Cell; entries: Entry[]; items: Item[];
  onAdd: (e: Entry) => void; onRemove: (i: number) => void; onToggle: (i: number) => void; onClose: () => void;
}) {
  // Hours take tasks and other things; a meal cell takes only that meal's dishes.
  const kinds: Kind[] = cell.mode === 'meal' ? [cell.meal] : ['task', 'alt'];
  const [kind, setKind] = useState<Kind>(kinds[0]);
  const [q, setQ] = useState('');
  const title =
    cell.mode === 'meal'
      ? `${DAYS[cell.day]} · ${MEALS_COLS.find((m) => m.k === cell.meal)!.label}`
      : `${DAYS[cell.day]} · ${cell.slot}`;

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return items.filter((i) =>
      s
        ? kinds.includes(i.k) && (i.n.toLowerCase().includes(s) || i.c?.toLowerCase() === s)
        : i.k === kind,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, kind, q]);

  return (
    <Modal onClose={onClose} tall>
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold">{title}</h2>
        <button onClick={onClose} className="rounded-lg px-3 py-1.5 font-semibold text-violet-700">
          Gata
        </button>
      </div>

      <div className="mt-3 flex min-h-[2.5rem] flex-wrap gap-1.5">
        {entries.length ? (
          entries.map((e, i) => <Chip key={i} e={e} wrap onToggle={() => onToggle(i)} onRemove={() => onRemove(i)} />)
        ) : (
          <span className="text-slate-600">Nimic aici încă. Atinge mai jos ca să adaugi.</span>
        )}
      </div>

      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Caută sau scrie ceva nou…"
        className="mt-4 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-base outline-none focus:border-violet-700"
      />
      {!q && kinds.length > 1 && (
        <div className="mt-2">
          <KindTabs value={kind} onChange={setKind} kinds={kinds} />
        </div>
      )}

      <div className="mt-2 min-h-0 flex-1 overflow-y-auto">
        {q.trim() && !items.some((i) => i.n.toLowerCase() === q.trim().toLowerCase()) && (
          <button
            onClick={() => {
              onAdd({ t: q.trim(), k: cell.mode === 'meal' ? cell.meal : 'alt' });
              setQ('');
            }}
            className="mb-1 w-full rounded-xl border border-dashed border-violet-700 px-3 py-2.5 text-left text-violet-700"
          >
            + Adaugă „{q.trim()}”
          </button>
        )}
        {list.map((i) => (
          <button
            key={i.id}
            onClick={() => onAdd(entryFrom(i))}
            className="flex w-full items-center gap-2 border-b border-slate-100 px-2 py-3 text-left active:bg-violet-50"
          >
            {i.c && <b>{i.c}</b>}
            <span className="flex-1">{i.n}</span>
            {i.w && <span className="text-sm text-slate-600">{i.w}</span>}
          </button>
        ))}
        {!list.length && !q && <div className="py-4 text-slate-600">Nimic în categoria asta. Adaugă din Listă.</div>}
      </div>
    </Modal>
  );
}

// The library as a table: one column per section.
function Library({ items, onChange }: { items: Item[]; onChange: (next: Item[]) => void }) {
  const [editing, setEditing] = useState<Item | null>(null);
  const cols = KINDS.map((k) => ({ ...k, list: items.filter((i) => i.k === k.k) }));
  const rows = Math.max(0, ...cols.map((c) => c.list.length));

  const save = (it: Item) => {
    const exists = items.some((x) => x.id === it.id);
    onChange(exists ? items.map((x) => (x.id === it.id ? it : x)) : [...items, it]);
    setEditing(null);
  };

  return (
    <div className="overflow-x-auto">
      <table className="border-collapse text-left">
        <thead>
          <tr className="bg-slate-50">
            {cols.map((c) => (
              <th key={c.k} className="min-w-[170px] border border-slate-300 p-2 align-top">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold">
                    {c.label} <span className="font-normal text-slate-600">({c.list.length})</span>
                  </span>
                  <button
                    onClick={() => setEditing({ id: uid(), k: c.k, n: '' })}
                    aria-label={`Adaugă la ${c.label}`}
                    className="h-8 w-8 rounded-lg bg-violet-700 text-lg font-bold leading-none text-white"
                  >
                    +
                  </button>
                </div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: rows }, (_, r) => (
            <tr key={r}>
              {cols.map((c) => {
                const i = c.list[r];
                return (
                  <td
                    key={c.k}
                    onClick={i ? () => setEditing(i) : undefined}
                    className={`max-w-[220px] border border-slate-300 px-2 py-2 align-top text-[15px] ${i ? 'cursor-pointer active:bg-violet-50' : ''}`}
                  >
                    {i && (
                      <>
                        {i.c && <b className="mr-1">{i.c}</b>}
                        {i.n}
                        {i.w && <span className="ml-1 text-sm text-slate-600">({i.w})</span>}
                      </>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>

      {editing && (
        <ItemForm
          item={editing}
          isNew={!items.some((x) => x.id === editing.id)}
          onSave={save}
          onDelete={() => {
            onChange(items.filter((x) => x.id !== editing.id));
            setEditing(null);
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function ItemForm({
  item, isNew, onSave, onDelete, onClose,
}: { item: Item; isNew: boolean; onSave: (i: Item) => void; onDelete: () => void; onClose: () => void }) {
  const [it, setIt] = useState(item);
  const field = 'w-full rounded-xl border border-slate-300 px-3 py-2.5 text-base outline-none focus:border-violet-700';

  const submit = () => {
    const n = it.n.trim();
    if (!n) return;
    const out: Item = { id: it.id, k: it.k, n };
    if (it.k === 'task') {
      if (it.c?.trim()) out.c = it.c.trim().toUpperCase();
      if (it.w?.trim()) out.w = it.w.trim().toUpperCase();
    }
    onSave(out);
  };

  return (
    <Modal onClose={onClose}>
      <h2 className="text-lg font-bold">{isNew ? 'Element nou' : 'Editează'}</h2>
      <div className="mt-3">
        <KindTabs value={it.k} onChange={(k) => setIt({ ...it, k })} kinds={KINDS.map((k) => k.k)} />
      </div>
      <input
        autoFocus
        value={it.n}
        onChange={(e) => setIt({ ...it, n: e.target.value })}
        onKeyDown={(e) => e.key === 'Enter' && submit()}
        placeholder="Nume (ex. Ciorbă de perișoare)"
        className={`${field} mt-3`}
      />
      {it.k === 'task' && (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <input value={it.c ?? ''} onChange={(e) => setIt({ ...it, c: e.target.value })} placeholder="Cod (ex. AP)" className={field} />
          <div className="flex gap-1">
            {['ED', 'AL', 'AL/ED'].map((w) => (
              <button
                key={w}
                onClick={() => setIt({ ...it, w: it.w === w ? undefined : w })}
                className={`flex-1 rounded-xl border text-sm font-semibold ${
                  it.w === w ? 'border-violet-700 bg-violet-100 text-violet-800' : 'border-slate-300 text-slate-700'
                }`}
              >
                {w}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="mt-4 flex gap-2">
        {!isNew && (
          <button
            onClick={() => confirm(`Ștergi „${item.n}” din listă?`) && onDelete()}
            className="rounded-xl border border-red-300 px-4 py-3 font-semibold text-red-700"
          >
            Șterge
          </button>
        )}
        <button onClick={submit} className="flex-1 rounded-xl bg-violet-700 py-3 font-semibold text-white">
          Salvează
        </button>
      </div>
    </Modal>
  );
}

function Modal({ children, onClose, tall }: { children: React.ReactNode; onClose: () => void; tall?: boolean }) {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);
  return (
    <div
      style={{ fontFamily: FONT }}
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 sm:items-center"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`flex w-full max-w-lg flex-col rounded-t-2xl bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] text-black shadow-xl sm:rounded-2xl ${
          tall ? 'h-[85dvh]' : 'max-h-[85dvh] overflow-y-auto'
        }`}
      >
        {children}
      </div>
    </div>
  );
}
