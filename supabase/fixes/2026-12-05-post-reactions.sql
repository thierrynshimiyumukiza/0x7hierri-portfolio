-- Reader reactions under each blog post ("Helpful", "Learned something", "Want more").
--
-- Only counts are stored: no IPs, no accounts. The public can read the counts;
-- nobody but the service role can change them, and the service role is only
-- used by /api/reactions, which accepts one reaction per post per browser.
--
-- Safe to re-run. Run it once in the Supabase SQL editor. Until it has run,
-- the reaction buttons simply stay hidden.

create table if not exists public.post_reactions (
  post_id uuid not null references public.blog_posts(id) on delete cascade,
  reaction text not null check (reaction in ('helpful', 'learned', 'more')),
  count integer not null default 0 check (count >= 0),
  primary key (post_id, reaction)
);

alter table public.post_reactions enable row level security;

revoke insert, update, delete, truncate on public.post_reactions from anon, authenticated;
grant select on public.post_reactions to anon, authenticated;

drop policy if exists "public read" on public.post_reactions;
create policy "public read" on public.post_reactions for select to anon, authenticated using (true);

-- Atomic increment so two readers clicking at once never lose a count.
create or replace function public.increment_post_reaction(p_post_id uuid, p_reaction text)
returns integer
language sql
security definer
set search_path = public
as $$
  insert into public.post_reactions (post_id, reaction, count)
  values (p_post_id, p_reaction, 1)
  on conflict (post_id, reaction) do update set count = public.post_reactions.count + 1
  returning count;
$$;

revoke all on function public.increment_post_reaction(uuid, text) from public, anon, authenticated;
grant execute on function public.increment_post_reaction(uuid, text) to service_role;
