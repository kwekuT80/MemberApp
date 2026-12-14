export { middleware } from '@/lib/supabase/middleware';

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|api/cron/|api/webhooks/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|map|txt|xml|json)$).*)',
  ],
};
