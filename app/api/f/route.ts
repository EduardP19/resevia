import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { SEED_ITEMS, seedWeek } from '@/lib/family';

// Backend for the personal planner at /f. Guarded by a PIN sent in the
// x-pin header; reads and writes go through the service role.
export const dynamic = 'force-dynamic';

const PIN = process.env.FAMILY_PIN || '2115';
const IDS = ['items', 'week'] as const;

// PIN from the x-pin header (typed on the keypad) or from the long-lived
// httpOnly cookie set after the first correct PIN, so it isn't asked again.
const COOKIE = 'f_pin';

function hasCookie(req: Request) {
  return (req.headers.get('cookie') ?? '').split(/;\s*/).includes(`${COOKIE}=${PIN}`);
}

function denied(req: Request) {
  return req.headers.get('x-pin') === PIN || hasCookie(req)
    ? null
    : NextResponse.json({ error: 'PIN greșit' }, { status: 401 });
}

function remember(res: NextResponse) {
  res.cookies.set(COOKIE, PIN, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 400 * 24 * 60 * 60, // browsers cap cookies at ~400 days
  });
  return res;
}

export async function GET(req: Request) {
  const no = denied(req);
  if (no) return no;
  try {
    const db = getSupabaseAdmin();
    const { data, error } = await db.from('family_board').select('id, data').in('id', IDS);
    if (error) throw error;
    const rows = Object.fromEntries((data ?? []).map((r) => [r.id, r.data]));

    // First visit: fill in the library and sheet from the original spreadsheets.
    const missing = [];
    if (!rows.items) missing.push({ id: 'items', data: (rows.items = SEED_ITEMS) });
    if (!rows.week) missing.push({ id: 'week', data: (rows.week = seedWeek()) });
    if (missing.length) {
      const { error: e } = await db.from('family_board').upsert(missing);
      if (e) throw e;
    }
    return remember(NextResponse.json({ items: rows.items, week: rows.week }));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Eroare' }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  const no = denied(req);
  if (no) return no;
  try {
    const { id, data } = await req.json();
    if (!IDS.includes(id) || data == null) {
      return NextResponse.json({ error: 'Date invalide' }, { status: 400 });
    }
    const { error } = await getSupabaseAdmin()
      .from('family_board')
      .upsert({ id, data, updated_at: new Date().toISOString() });
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Eroare' }, { status: 500 });
  }
}
