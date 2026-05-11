import createMiddleware from 'next-intl/middleware';
import { routing } from './src/i18n/routing';
import type { NextRequest } from 'next/server';

const intlMiddleware = createMiddleware(routing);

export function proxy(req: NextRequest) {
  return intlMiddleware(req);
}

export const config = {
  matcher: ['/((?!api|_next|_vercel|monitoring|.*\\..*).*)']
};
