-- ---------------------------------------------------------------------
-- Any OAuth sign-up may arrive without a username, not only Discord
--
-- 20260919000000_required_usernames.sql made handle_new_user() refuse a
-- sign-up whose metadata carries no valid username, with one exception:
-- Discord, which has no form to ask on, gets an empty username and is asked
-- for one on first sign-in (auth/username-gate.js).
--
-- Google sign-in (added 12 Dec 2026) is in exactly the same position, and so
-- is any provider added later. Without this change a first Google sign-in
-- fails inside the trigger with "Database error saving new user".
--
-- Change: the username pass now applies to every sign-up whose provider is
-- not email or phone. The Discord-only columns (discord_id, discord_username,
-- discord_avatar) are still filled only for Discord, so nothing about
-- existing Discord or email accounts changes. Everything else is as before.
-- ---------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  provider text := coalesce(new.raw_app_meta_data ->> 'provider', 'email');
  is_discord boolean := provider = 'discord';
  -- a provider with no sign-up form of ours: Discord, Google, and any added later
  is_oauth boolean := provider not in ('email', 'phone');
  chosen text;
  problem text;
begin
  if tg_op = 'INSERT' then
    chosen := public.username_normalize(meta ->> 'username');
    problem := public.username_problem(chosen, false);
    if problem is null and exists (
      select 1 from public.profiles p
      where p.username is not null and public.username_key(p.username) = public.username_key(chosen)
    ) then
      problem := 'That username is already taken.';
    end if;

    if problem is not null then
      if is_oauth then
        chosen := null; -- asked on first sign-in instead
      else
        raise exception 'Username: %', problem;
      end if;
    end if;
  end if;

  insert into public.profiles (id, email, username, discord_id, discord_username, discord_avatar)
  values (
    new.id,
    new.email,
    chosen,
    case when is_discord then coalesce(meta ->> 'provider_id', meta ->> 'sub') end,
    case when is_discord then coalesce(meta ->> 'custom_claims' , meta ->> 'full_name', meta ->> 'name', meta ->> 'user_name') end,
    case when is_discord then coalesce(meta ->> 'avatar_url', meta ->> 'picture') end
  )
  on conflict (id) do update set
    -- only fill blanks; never clobber a username the user chose themselves
    email            = coalesce(excluded.email, public.profiles.email),
    discord_id       = coalesce(excluded.discord_id, public.profiles.discord_id),
    discord_username = coalesce(excluded.discord_username, public.profiles.discord_username),
    discord_avatar   = coalesce(excluded.discord_avatar, public.profiles.discord_avatar),
    updated_at       = now();

  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;
