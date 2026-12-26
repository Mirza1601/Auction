import { PGlite } from '@electric-sql/pglite'
import fs from 'node:fs'
export async function testDb() {
  const db = new PGlite()
  await db.exec(
    `create role anon;create role authenticated;create schema auth;create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$; create function auth.jwt() returns jsonb language sql as $$select jsonb_build_object('app_metadata',jsonb_build_object('ratings_admin',current_setting('test.admin',true)))$$;set test.admin='true';`,
  )
  const stats = fs.readFileSync('supabase/migrations/202612230001_stats_access.sql', 'utf8')
  await db.exec(
    stats.slice(
      stats.indexOf('create or replace function public.stats_projection'),
      stats.indexOf('revoke all on function public.stats_projection'),
    ),
  )
  for (const f of [
    'supabase/migrations/202612260002_match_days.sql',
    'supabase/migrations/202612260003_scope_day_updates.sql',
    'supabase/migrations/202612260004_scorecard_admin.sql',
    'reports/card-seed.sql',
  ])
    await db.exec(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''))
  return {
    db,
    run: async (op = 'list', p = {}) =>
      (await db.query('select manage_days($1,$2) as data', [op, JSON.stringify(p)])).rows[0].data,
  }
}
