import { ImageResponse } from 'next/og';

// Home-screen icon for the /f planner PWA. /api/f/icon?s=192 (or 512, 180).
export const runtime = 'edge';

export function GET(req: Request) {
  const s = Math.min(1024, Math.max(48, Number(new URL(req.url).searchParams.get('s')) || 512));
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#6D28D9',
          color: '#FBF5E9',
          fontSize: s * 0.42,
          fontWeight: 800,
          letterSpacing: -s * 0.01,
        }}
      >
        F·P
      </div>
    ),
    { width: s, height: s, headers: { 'Cache-Control': 'public, max-age=604800' } },
  );
}
