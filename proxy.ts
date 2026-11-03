// Next.js 16 renamed middleware.ts → proxy.ts.
// Presence check only; the cookie is decrypted and validated in getSession().
import { NextResponse, type NextRequest } from 'next/server';

export function proxy(req: NextRequest) {
  if (!req.cookies.has('dbx_session')) {
    return NextResponse.redirect(new URL('/connect', req.url));
  }
  return NextResponse.next();
}

export const config = { matcher: ['/db/:path*'] };
