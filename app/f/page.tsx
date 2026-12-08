'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DAYS, KINDS, SLOTS, emptyWeek, entryFrom, mondayOf, seedWeek,
  type Entry, type Item, type Kind, type Week,
} from '@/lib/family';

type Tab = 'zi' | 'sapt' | 'lista';
type Cell = { day: number; slot: string };

const PIN_KEY = 'f_pin';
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
  const a = dateOf(start, 0);
  const b = dateOf(start, 6);
  const f = (d: Date) => d.toLocaleDateString('ro-RO', { day: 'numeric', month: 'short' });
  return `${f(a)} – ${f(b)}`;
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
  return 'bg-slate-100 text-slate-700 border-slate-200';
}

function defaultKind(slot: string): Kind | 'all' {
  if (slot === '08:00') return 'md';
  if (slot === '11:30' || slot === '12:00') return 'pranz';
  if (slot === '17:00' || slot === '18:00') return 'cina';
  return 'task';
}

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

  // Restore PIN, register the service worker.
  useEffect(() => {
    const p = localStorage.getItem(PIN_KEY);
    if (p) {
      load(p)
        .then((ok) => (ok ? setPin(p) : localStorage.removeItem(PIN_KEY)))
        .catch(() => setPin(p))
        .finally(() => setReady(true));
    } else setReady(true);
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

  const editCell = (d: number, slot: string, fn: (list: Entry[]) => Entry[]) => {
    const w = weekRef.current;
    if (!w) return;
    const days = w.days.map((x, i) => {
      if (i !== d) return x;
      const list = fn([...(x[slot] ?? [])]);
      const copy = { ...x };
      if (list.length) copy[slot] = list;
      else delete copy[slot];
      return copy;
    });
    commitWeek({ ...w, days });
  };

  const addEntry = (d: number, slot: string, e: Entry) => editCell(d, slot, (l) => [...l, e]);
  const removeEntry = (d: number, slot: string, i: number) =>
    editCell(d, slot, (l) => l.filter((_, j) => j !== i));
  const toggleEntry = (d: number, slot: string, i: number) =>
    editCell(d, slot, (l) =>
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
        start,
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

  if (!ready) return <div className="min-h-dvh bg-brand-light" />;
  if (!pin) {
    return (
      <PinScreen
        onSubmit={async (p) => {
          const ok = await load(p).catch(() => false);
          if (ok) {
            localStorage.setItem(PIN_KEY, p);
            setPin(p);
          }
          return ok;
        }}
      />
    );
  }
  if (!week) {
    return (
      <div className="min-h-dvh grid place-items-center bg-brand-light p-6 text-center text-sm">
        <div>
          Nu am putut încărca datele.
          <button className="mt-3 block mx-auto rounded-lg bg-brand-purple px-4 py-2 text-white" onClick={() => load(pin)}>
            Reîncearcă
          </button>
        </div>
      </div>
    );
  }

  const stale = week.start !== mondayOf();

  return (
    <div className="min-h-dvh bg-brand-light text-brand-black pb-[calc(4.5rem+env(safe-area-inset-bottom))]">
      <header className="sticky top-0 z-20 bg-white/90 backdrop-blur border-b border-slate-200 pt-[env(safe-area-inset-top)]">
        <div className="flex items-center justify-between px-4 py-3">
          <div>
            <div className="font-display text-lg font-bold leading-tight">Plan Familie</div>
            <div className="text-xs text-brand-gray">Săptămâna {weekLabel(week.start)}</div>
          </div>
          <div className="flex items-center gap-2">
            {status === 'saving' && <span className="text-xs text-brand-gray">Se salvează…</span>}
            {status === 'error' && (
              <button className="text-xs text-red-600" onClick={() => queueSave('week', weekRef.current)}>
                Eroare — reîncearcă
              </button>
            )}
            <button
              onClick={() => setNewWeekOpen(true)}
              className="rounded-lg border border-brand-purple px-3 py-1.5 text-xs font-semibold text-brand-purple active:bg-violet-50"
            >
              Săptămână nouă
            </button>
          </div>
        </div>
        {stale && (
          <button
            onClick={() => setNewWeekOpen(true)}
            className="block w-full bg-amber-100 px-4 py-2 text-left text-xs text-amber-900"
          >
            Sheet-ul e din altă săptămână. Atinge ca să pornești săptămâna curentă.
          </button>
        )}
        {tab === 'zi' && (
          <div className="grid grid-cols-7 gap-1 px-2 pb-2">
            {DAYS.map((name, i) => {
              const isToday = !stale && i === todayIdx();
              return (
                <button
                  key={name}
                  onClick={() => setDay(i)}
                  className={`rounded-lg py-1.5 text-center text-xs ${
                    i === day ? 'bg-brand-purple text-white' : isToday ? 'bg-violet-100 text-brand-purple' : 'text-brand-gray'
                  }`}
                >
                  <div className="font-semibold">{name.slice(0, 2)}</div>
                  <div className="text-[11px] opacity-80">{dateOf(week.start, i).getDate()}</div>
                </button>
              );
            })}
          </div>
        )}
      </header>

      {tab === 'zi' && (
        <DayView
          week={week}
          day={day}
          live={!stale && day === todayIdx()}
          onOpen={(slot) => setCell({ day, slot })}
          onToggle={(slot, i) => toggleEntry(day, slot, i)}
          onRemove={(slot, i) => removeEntry(day, slot, i)}
        />
      )}
      {tab === 'sapt' && (
        <WeekView week={week} today={stale ? -1 : todayIdx()} onOpen={(d, slot) => setCell({ day: d, slot })} />
      )}
      {tab === 'lista' && <Library items={items} onChange={commitItems} />}

      <nav className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-3 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)]">
        {([
          ['zi', 'Zi'],
          ['sapt', 'Săptămână'],
          ['lista', 'Listă'],
        ] as [Tab, string][]).map(([t, label]) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`py-3.5 text-sm font-semibold ${tab === t ? 'text-brand-purple' : 'text-brand-gray'}`}
          >
            {label}
          </button>
        ))}
      </nav>

      {cell && (
        <CellSheet
          cell={cell}
          entries={week.days[cell.day][cell.slot] ?? []}
          items={items}
          onAdd={(e) => addEntry(cell.day, cell.slot, e)}
          onRemove={(i) => removeEntry(cell.day, cell.slot, i)}
          onToggle={(i) => toggleEntry(cell.day, cell.slot, i)}
          onClose={() => setCell(null)}
        />
      )}

      {newWeekOpen && (
        <Modal onClose={() => setNewWeekOpen(false)}>
          <h2 className="font-display text-lg font-bold">Săptămână nouă</h2>
          <p className="mt-1 text-sm text-brand-gray">
            Pornește săptămâna {weekLabel(mondayOf())}. Sheet-ul curent se înlocuiește.
          </p>
          <div className="mt-4 grid gap-2">
            <button onClick={() => startNewWeek('keep')} className="rounded-xl bg-brand-purple px-4 py-3 text-left text-white">
              <div className="font-semibold">Păstrează sarcinile</div>
              <div className="text-xs opacity-80">Golește mâncarea și bifele</div>
            </button>
            <button onClick={() => startNewWeek('seed')} className="rounded-xl border border-slate-200 px-4 py-3 text-left">
              <div className="font-semibold">Planul inițial</div>
              <div className="text-xs text-brand-gray">Responsabilitățile din spreadsheet</div>
            </button>
            <button onClick={() => startNewWeek('empty')} className="rounded-xl border border-slate-200 px-4 py-3 text-left">
              <div className="font-semibold">Gol complet</div>
              <div className="text-xs text-brand-gray">Fără nimic</div>
            </button>
          </div>
        </Modal>
      )}
    </div>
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
    <div className="min-h-dvh flex flex-col items-center justify-center gap-8 bg-brand-light p-6">
      <div className="text-center">
        <div className="font-display text-2xl font-bold text-brand-black">Plan Familie</div>
        <div className={`mt-1 text-sm ${err ? 'text-red-600' : 'text-brand-gray'}`}>
          {err ? 'PIN greșit' : busy ? 'Se verifică…' : 'Introdu PIN-ul'}
        </div>
      </div>
      <div className="flex gap-3">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={`h-3.5 w-3.5 rounded-full ${i < val.length ? 'bg-brand-purple' : 'bg-slate-300'}`} />
        ))}
      </div>
      <div className="grid grid-cols-3 gap-3">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map((k, i) =>
          k ? (
            <button
              key={i}
              onClick={() => press(k)}
              className="h-16 w-16 rounded-full bg-white text-xl font-semibold text-brand-black shadow-sm active:bg-violet-100"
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
  e, onToggle, onRemove, small,
}: { e: Entry; onToggle?: () => void; onRemove?: () => void; small?: boolean }) {
  return (
    <span
      className={`inline-flex max-w-full items-center rounded-lg border ${chipColor(e)} ${
        small ? 'px-1.5 py-0.5 text-[11px]' : 'text-sm'
      } ${e.d ? 'opacity-50' : ''}`}
    >
      <span
        role={onToggle ? 'button' : undefined}
        onClick={onToggle}
        className={`flex min-w-0 items-center gap-1.5 ${small ? '' : 'py-1.5 pl-2.5'} ${onRemove ? '' : 'pr-2.5'} ${
          e.d ? 'line-through' : ''
        }`}
      >
        {e.c && <b className="shrink-0 font-bold">{e.c}</b>}
        <span className="truncate">{e.t}</span>
        {e.w && !small && <span className="shrink-0 text-[10px] font-semibold opacity-70">{e.w}</span>}
      </span>
      {onRemove && (
        <button onClick={onRemove} aria-label="Scoate" className="px-2 py-1.5 text-base leading-none opacity-60 active:opacity-100">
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
  onOpen: (slot: string) => void;
  onToggle: (slot: string, i: number) => void;
  onRemove: (slot: string, i: number) => void;
}) {
  const now = live ? nowSlot() : '';
  const nowRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    nowRef.current?.scrollIntoView({ block: 'center' });
  }, [day]);

  return (
    <div className="divide-y divide-slate-200/70">
      {SLOTS.map((slot) => {
        const list = week.days[day][slot] ?? [];
        const isNow = slot === now;
        return (
          <div
            key={slot}
            ref={isNow ? nowRef : undefined}
            className={`flex gap-3 px-3 ${list.length ? 'py-2.5' : 'py-1'} ${isNow ? 'bg-violet-50' : ''}`}
          >
            <div className={`w-12 shrink-0 pt-1.5 text-xs tabular-nums ${isNow ? 'font-bold text-brand-purple' : 'text-brand-gray'}`}>
              {slot}
            </div>
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
              {list.map((e, i) => (
                <Chip key={i} e={e} onToggle={() => onToggle(slot, i)} onRemove={() => onRemove(slot, i)} />
              ))}
              <button
                onClick={() => onOpen(slot)}
                aria-label={`Adaugă la ${slot}`}
                className="h-8 w-8 rounded-lg border border-dashed border-slate-300 text-lg leading-none text-brand-gray active:bg-white"
              >
                +
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function WeekView({ week, today, onOpen }: { week: Week; today: number; onOpen: (d: number, slot: string) => void }) {
  return (
    <div className="overflow-x-auto">
      <table className="border-separate border-spacing-0 text-left">
        <thead>
          <tr>
            <th className="sticky left-0 z-10 bg-brand-light" />
            {DAYS.map((d, i) => (
              <th
                key={d}
                className={`min-w-[124px] border-b border-slate-200 px-2 py-2 text-xs font-semibold ${
                  i === today ? 'text-brand-purple' : 'text-brand-gray'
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
              <td className="sticky left-0 z-10 border-b border-slate-200 bg-brand-light px-2 align-top text-[11px] tabular-nums text-brand-gray">
                <div className="pt-1.5">{slot}</div>
              </td>
              {DAYS.map((d, i) => (
                <td
                  key={d}
                  onClick={() => onOpen(i, slot)}
                  className={`h-9 max-w-[124px] cursor-pointer border-b border-l border-slate-200 p-1 align-top active:bg-violet-100 ${
                    i === today ? 'bg-violet-50/60' : ''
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

function KindTabs({ value, onChange, withAll }: { value: Kind | 'all'; onChange: (k: Kind | 'all') => void; withAll?: boolean }) {
  const opts = [...(withAll ? [{ k: 'all' as const, label: 'Toate' }] : []), ...KINDS];
  return (
    <div className="flex gap-1.5 overflow-x-auto pb-1">
      {opts.map((o) => (
        <button
          key={o.k}
          onClick={() => onChange(o.k)}
          className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${
            value === o.k ? 'bg-brand-purple text-white' : 'bg-white text-brand-gray border border-slate-200'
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
  const [kind, setKind] = useState<Kind | 'all'>(defaultKind(cell.slot));
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return items.filter(
      (i) =>
        (s ? true : kind === 'all' || i.k === kind) &&
        (!s || i.n.toLowerCase().includes(s) || i.c?.toLowerCase() === s),
    );
  }, [items, kind, q]);

  return (
    <Modal onClose={onClose} tall>
      <div className="flex items-center justify-between">
        <h2 className="font-display text-lg font-bold">
          {DAYS[cell.day]} · {cell.slot}
        </h2>
        <button onClick={onClose} className="rounded-lg px-3 py-1.5 text-sm font-semibold text-brand-purple">
          Gata
        </button>
      </div>

      <div className="mt-3 flex min-h-[2.25rem] flex-wrap gap-1.5">
        {entries.length ? (
          entries.map((e, i) => <Chip key={i} e={e} onToggle={() => onToggle(i)} onRemove={() => onRemove(i)} />)
        ) : (
          <span className="text-sm text-brand-gray">Nimic aici încă. Atinge mai jos ca să adaugi.</span>
        )}
      </div>

      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Caută sau scrie ceva nou…"
        className="mt-4 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base outline-none focus:border-brand-purple"
      />
      {!q && (
        <div className="mt-2">
          <KindTabs value={kind} onChange={setKind} withAll />
        </div>
      )}

      <div className="mt-2 min-h-0 flex-1 overflow-y-auto">
        {q.trim() && !items.some((i) => i.n.toLowerCase() === q.trim().toLowerCase()) && (
          <button
            onClick={() => {
              onAdd({ t: q.trim(), k: 'alt' });
              setQ('');
            }}
            className="mb-1 w-full rounded-xl border border-dashed border-brand-purple px-3 py-2.5 text-left text-sm text-brand-purple"
          >
            + Adaugă „{q.trim()}”
          </button>
        )}
        {list.map((i) => (
          <button
            key={i.id}
            onClick={() => onAdd(entryFrom(i))}
            className="flex w-full items-center gap-2 rounded-xl px-2 py-2.5 text-left text-sm active:bg-violet-50"
          >
            <span className={`h-2.5 w-2.5 shrink-0 rounded-full border ${chipColor(i)}`} />
            {i.c && <b>{i.c}</b>}
            <span className="flex-1">{i.n}</span>
            {i.w && <span className="text-xs text-brand-gray">{i.w}</span>}
          </button>
        ))}
        {!list.length && !q && <div className="py-4 text-sm text-brand-gray">Nimic în categoria asta. Adaugă din Listă.</div>}
      </div>
    </Modal>
  );
}

function Library({ items, onChange }: { items: Item[]; onChange: (next: Item[]) => void }) {
  const [kind, setKind] = useState<Kind | 'all'>('all');
  const [editing, setEditing] = useState<Item | null>(null);
  const shown = items.filter((i) => kind === 'all' || i.k === kind);

  const save = (it: Item) => {
    const exists = items.some((x) => x.id === it.id);
    onChange(exists ? items.map((x) => (x.id === it.id ? it : x)) : [...items, it]);
    setEditing(null);
  };

  return (
    <div className="p-3">
      <div className="flex items-center justify-between gap-2">
        <KindTabs value={kind} onChange={setKind} withAll />
      </div>
      <button
        onClick={() => setEditing({ id: uid(), k: kind === 'all' ? 'task' : kind, n: '' })}
        className="mt-2 w-full rounded-xl bg-brand-purple py-3 text-sm font-semibold text-white"
      >
        + Adaugă în listă
      </button>

      {KINDS.filter((k) => kind === 'all' || k.k === kind).map((k) => {
        const group = shown.filter((i) => i.k === k.k);
        if (!group.length) return null;
        return (
          <section key={k.k} className="mt-4">
            <h3 className="px-1 text-xs font-bold uppercase tracking-wide text-brand-gray">
              {k.label} <span className="font-normal">({group.length})</span>
            </h3>
            <div className="mt-1 divide-y divide-slate-100 overflow-hidden rounded-xl bg-white">
              {group.map((i) => (
                <button
                  key={i.id}
                  onClick={() => setEditing(i)}
                  className="flex w-full items-center gap-2 px-3 py-3 text-left text-sm active:bg-violet-50"
                >
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full border ${chipColor(i)}`} />
                  {i.c && <b>{i.c}</b>}
                  <span className="flex-1">{i.n}</span>
                  {i.w && <span className="text-xs text-brand-gray">{i.w}</span>}
                </button>
              ))}
            </div>
          </section>
        );
      })}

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
  const field = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base outline-none focus:border-brand-purple';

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
      <h2 className="font-display text-lg font-bold">{isNew ? 'Element nou' : 'Editează'}</h2>
      <div className="mt-3">
        <KindTabs value={it.k} onChange={(k) => k !== 'all' && setIt({ ...it, k })} />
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
                className={`flex-1 rounded-xl border text-xs font-semibold ${
                  it.w === w ? 'border-brand-purple bg-violet-100 text-brand-purple' : 'border-slate-200 bg-white text-brand-gray'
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
            className="rounded-xl border border-red-200 px-4 py-3 text-sm font-semibold text-red-600"
          >
            Șterge
          </button>
        )}
        <button onClick={submit} className="flex-1 rounded-xl bg-brand-purple py-3 text-sm font-semibold text-white">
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
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 sm:items-center" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className={`flex w-full max-w-lg flex-col rounded-t-2xl bg-brand-light p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-xl sm:rounded-2xl ${
          tall ? 'h-[85dvh]' : 'max-h-[85dvh] overflow-y-auto'
        }`}
      >
        {children}
      </div>
    </div>
  );
}
