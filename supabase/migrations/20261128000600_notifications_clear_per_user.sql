-- Notifications: "Clear all" that really clears, per user, and no more alert floods.
--
-- Before: "Clear all" deleted only the 30 notifications on screen, so the next 30 of about
-- 3,300 showed up straight away. Shared alerts (user_id is null) can only be deleted by a
-- Super Admin, so for other users they never went away, and a Super Admin who cleared them
-- cleared them for everyone. "Bar is negative" alerts were added on every sale (about 250 a day).
--
-- After: each user has a "cleared at" time; the bell only shows notifications newer than it.
-- Nothing is deleted for other users. A repeat "bar is negative" alert for the same item
-- within 24 hours updates the existing one instead of adding a new row.

create table if not exists public.notification_clears (
  profile_id uuid primary key references public.user_profiles(id) on delete cascade,
  cleared_at timestamptz not null default now()
);

alter table public.notification_clears enable row level security;

drop policy if exists notification_clears_select on public.notification_clears;
create policy notification_clears_select on public.notification_clears
  for select using (profile_id = public.current_profile_id());
-- No insert/update/delete policies: writes go through clear_my_notifications() only.

create or replace function public.clear_my_notifications()
returns timestamptz
language plpgsql
security definer
set search_path to 'public'
as $$
declare _me uuid := public.current_profile_id(); _now timestamptz := now();
begin
  if _me is null then raise exception 'Not signed in'; end if;
  insert into public.notification_clears (profile_id, cleared_at) values (_me, _now)
  on conflict (profile_id) do update set cleared_at = excluded.cleared_at;
  -- The user's own notifications are theirs alone, so they can go.
  delete from public.notifications where user_id = _me and created_at <= _now;
  return _now;
end $$;

revoke all on function public.clear_my_notifications() from public, anon;
grant execute on function public.clear_my_notifications() to authenticated;

-- At most one "bar is negative" alert per item and branch per 24 hours. A repeat within that
-- window only refreshes the text and numbers of the existing alert; its created_at is left
-- alone, so it never jumps back above a user's "cleared at" time. read_at is shared, so it is
-- not used for matching.
create or replace function public.notifications_merge_bar_negative()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare _existing uuid;
begin
  if new.type <> 'inventory.bar_negative' then return new; end if;
  select n.id into _existing
    from public.notifications n
   where n.company_id = new.company_id
     and n.type = 'inventory.bar_negative'
     and n.branch_id is not distinct from new.branch_id
     and n.data->>'item_id' = new.data->>'item_id'
     and n.created_at > now() - interval '24 hours'
   order by n.created_at desc
   limit 1;
  if _existing is null then return new; end if;
  update public.notifications
     set body = new.body, data = new.data
   where id = _existing;
  return null;
end $$;

drop trigger if exists trg_notifications_merge_bar_negative on public.notifications;
create trigger trg_notifications_merge_bar_negative
  before insert on public.notifications
  for each row execute function public.notifications_merge_bar_negative();
