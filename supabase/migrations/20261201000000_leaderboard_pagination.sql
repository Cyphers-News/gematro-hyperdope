-- =====================================================================
-- Complete, deterministic pagination for every Leaders surface
--
-- Additive only: the earlier first-page RPCs remain available as a rollback
-- boundary. Each function returns one JSON page envelope so rows, totals,
-- reaction state, snapshot and continuation can never come from different
-- queries. Cursors are versioned JSON objects, issued here and treated as
-- opaque by the browser.
-- =====================================================================

create or replace function public.leaderboard_top_page(
  page_size integer default 25,
  page_cursor jsonb default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  take_n integer := least(greatest(coalesce(page_size, 25), 1), 100);
  snapshot_at timestamptz;
  after_submissions integer;
  after_last timestamptz;
  after_user uuid;
  answer jsonb;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if page_cursor is null then
    snapshot_at := statement_timestamp();
  else
    if jsonb_typeof(page_cursor) is distinct from 'object' or page_cursor->>'v' is distinct from '1' then
      raise exception 'Invalid leaderboard cursor';
    end if;
    if page_cursor->>'kind' is distinct from 'leaderboard' then raise exception 'Cursor scope mismatch'; end if;
    if not (page_cursor ?& array['snapshot_at','submissions','last_submission','user_id']) then
      raise exception 'Invalid leaderboard cursor';
    end if;
    snapshot_at := (page_cursor->>'snapshot_at')::timestamptz;
    after_submissions := (page_cursor->>'submissions')::integer;
    after_last := (page_cursor->>'last_submission')::timestamptz;
    after_user := (page_cursor->>'user_id')::uuid;
    if snapshot_at is null or after_submissions is null or after_submissions < 0
       or after_last is null or after_user is null then
      raise exception 'Invalid leaderboard cursor';
    end if;
  end if;

  with base as (
    select pp.id as user_id, pp.display_name, pp.avatar,
           count(s.id)::integer as submissions,
           max(s.created_at) as last_submission
    from public.public_profiles pp
    join public.phrase_submissions s on s.user_id = pp.id
    where s.created_at <= snapshot_at
    group by pp.id, pp.display_name, pp.avatar
  ), ranked as (
    select b.*,
           row_number() over (order by b.submissions desc, b.last_submission desc, b.user_id asc)::integer as rank
    from base b
  ), eligible as (
    select r.*
    from ranked r
    where page_cursor is null
       or r.submissions < after_submissions
       or (r.submissions = after_submissions and r.last_submission < after_last)
       or (r.submissions = after_submissions and r.last_submission = after_last and r.user_id > after_user)
    order by r.submissions desc, r.last_submission desc, r.user_id asc
    limit take_n + 1
  ), page_rows as (
    select * from eligible
    order by submissions desc, last_submission desc, user_id asc
    limit take_n
  )
  select jsonb_build_object(
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', p.user_id,
        'display_name', p.display_name,
        'avatar', p.avatar,
        'submissions', p.submissions,
        'last_submission', p.last_submission,
        'rank', p.rank
      ) order by p.rank) from page_rows p
    ), '[]'::jsonb),
    'total_count', (select count(*)::integer from base),
    'has_more', (select count(*) > take_n from eligible),
    'next_cursor', case when (select count(*) > take_n from eligible) then (
      select jsonb_build_object(
        'v', 1, 'kind', 'leaderboard', 'snapshot_at', snapshot_at,
        'submissions', p.submissions, 'last_submission', p.last_submission,
        'user_id', p.user_id
      ) from page_rows p order by p.rank desc limit 1
    ) else null end,
    'snapshot_at', snapshot_at
  ) into answer;
  return answer;
end;
$$;

comment on function public.leaderboard_top_page(integer, jsonb) is
  'Authenticated keyset page of contributors. Cursor is versioned and snapshot-bound; result contains rows, total_count, next_cursor, has_more and snapshot_at.';
revoke all on function public.leaderboard_top_page(integer, jsonb) from anon, authenticated, public;
grant execute on function public.leaderboard_top_page(integer, jsonb) to authenticated;


create or replace function public.newest_phrases_page(
  page_size integer default 40,
  page_cursor jsonb default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  take_n integer := least(greatest(coalesce(page_size, 40), 1), 100);
  snapshot_at timestamptz;
  after_created timestamptz;
  after_id uuid;
  answer jsonb;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if page_cursor is null then
    snapshot_at := statement_timestamp();
  else
    if jsonb_typeof(page_cursor) is distinct from 'object' or page_cursor->>'v' is distinct from '1' then
      raise exception 'Invalid newest-phrases cursor';
    end if;
    if page_cursor->>'kind' is distinct from 'new' then raise exception 'Cursor scope mismatch'; end if;
    if not (page_cursor ?& array['snapshot_at','created_at','submission_id']) then
      raise exception 'Invalid newest-phrases cursor';
    end if;
    snapshot_at := (page_cursor->>'snapshot_at')::timestamptz;
    after_created := (page_cursor->>'created_at')::timestamptz;
    after_id := (page_cursor->>'submission_id')::uuid;
    if snapshot_at is null or after_created is null or after_id is null then
      raise exception 'Invalid newest-phrases cursor';
    end if;
  end if;

  with reaction_counts as (
    select r.submission_id,
      count(*) filter (where r.reaction = 'heart')::integer as heart_count,
      count(*) filter (where r.reaction = 'like')::integer as like_count,
      count(*) filter (where r.reaction = 'laugh')::integer as laugh_count,
      count(*) filter (where r.reaction = 'ccru')::integer as ccru_count,
      bool_or(r.reaction = 'heart' and r.user_id = auth.uid()) as heart_mine,
      bool_or(r.reaction = 'like' and r.user_id = auth.uid()) as like_mine,
      bool_or(r.reaction = 'laugh' and r.user_id = auth.uid()) as laugh_mine,
      bool_or(r.reaction = 'ccru' and r.user_id = auth.uid()) as ccru_mine
    from public.phrase_reactions r
    where r.created_at <= snapshot_at
    group by r.submission_id
  ), base as (
    select s.id as submission_id, s.phrase, s.cipher, s.value, s.user_id,
           pp.display_name as contributor_name, pp.avatar as contributor_avatar,
           s.created_at,
           coalesce(c.heart_count, 0) as heart_count,
           coalesce(c.like_count, 0) as like_count,
           coalesce(c.laugh_count, 0) as laugh_count,
           coalesce(c.ccru_count, 0) as ccru_count,
           coalesce(c.heart_mine, false) as heart_mine,
           coalesce(c.like_mine, false) as like_mine,
           coalesce(c.laugh_mine, false) as laugh_mine,
           coalesce(c.ccru_mine, false) as ccru_mine
    from public.phrase_submissions s
    join public.public_profiles pp on pp.id = s.user_id
    left join reaction_counts c on c.submission_id = s.id
    where s.created_at <= snapshot_at
  ), ranked as (
    select b.*, row_number() over (order by b.created_at desc, b.submission_id desc)::integer as rank
    from base b
  ), eligible as (
    select r.* from ranked r
    where page_cursor is null
       or r.created_at < after_created
       or (r.created_at = after_created and r.submission_id < after_id)
    order by r.created_at desc, r.submission_id desc
    limit take_n + 1
  ), page_rows as (
    select * from eligible order by created_at desc, submission_id desc limit take_n
  )
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'submission_id', p.submission_id, 'phrase', p.phrase, 'cipher', p.cipher,
      'value', p.value, 'user_id', p.user_id, 'contributor_name', p.contributor_name,
      'contributor_avatar', p.contributor_avatar, 'created_at', p.created_at,
      'heart_count', p.heart_count, 'like_count', p.like_count,
      'laugh_count', p.laugh_count, 'ccru_count', p.ccru_count,
      'heart_mine', p.heart_mine, 'like_mine', p.like_mine,
      'laugh_mine', p.laugh_mine, 'ccru_mine', p.ccru_mine,
      'rank', p.rank
    ) order by p.rank) from page_rows p), '[]'::jsonb),
    'total_count', (select count(*)::integer from base),
    'has_more', (select count(*) > take_n from eligible),
    'next_cursor', case when (select count(*) > take_n from eligible) then (
      select jsonb_build_object(
        'v', 1, 'kind', 'new', 'snapshot_at', snapshot_at,
        'created_at', p.created_at, 'submission_id', p.submission_id
      ) from page_rows p order by p.rank desc limit 1
    ) else null end,
    'snapshot_at', snapshot_at
  ) into answer;
  return answer;
end;
$$;

comment on function public.newest_phrases_page(integer, jsonb) is
  'Authenticated keyset page of every published phrase, newest first, with complete reaction counts and viewer state.';
revoke all on function public.newest_phrases_page(integer, jsonb) from anon, authenticated, public;
grant execute on function public.newest_phrases_page(integer, jsonb) to authenticated;


create or replace function public.phrases_by_reaction_page(
  reaction_type text,
  order_mode text default 'recent',
  page_size integer default 40,
  page_cursor jsonb default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  take_n integer := least(greatest(coalesce(page_size, 40), 1), 100);
  snapshot_at timestamptz;
  after_count integer;
  after_last timestamptz;
  after_phrase text;
  after_null integer;
  after_value integer;
  after_id uuid;
  answer jsonb;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if reaction_type not in ('heart','like','laugh','ccru') then raise exception 'Unknown reaction type'; end if;
  if order_mode not in ('recent','az','value','top') then raise exception 'Unknown reaction order'; end if;

  if page_cursor is null then
    snapshot_at := statement_timestamp();
  else
    if jsonb_typeof(page_cursor) is distinct from 'object' or page_cursor->>'v' is distinct from '1' then
      raise exception 'Invalid reaction cursor';
    end if;
    if page_cursor->>'kind' is distinct from 'reaction'
	       or page_cursor->>'reaction' is distinct from reaction_type
	       or page_cursor->>'mode' is distinct from order_mode then
      raise exception 'Cursor scope mismatch';
    end if;
    if not (page_cursor ?& array['snapshot_at','reaction_count','last_reacted_at','phrase_key','value_is_null','value','submission_id']) then
      raise exception 'Invalid reaction cursor';
    end if;
    snapshot_at := (page_cursor->>'snapshot_at')::timestamptz;
    after_count := (page_cursor->>'reaction_count')::integer;
    after_last := (page_cursor->>'last_reacted_at')::timestamptz;
    after_phrase := page_cursor->>'phrase_key';
    after_null := (page_cursor->>'value_is_null')::integer;
    after_value := case when page_cursor->'value' = 'null'::jsonb then null else (page_cursor->>'value')::integer end;
    after_id := (page_cursor->>'submission_id')::uuid;
    if snapshot_at is null or after_id is null
       or (order_mode = 'recent' and after_last is null)
       or (order_mode = 'top' and (after_count is null or after_count < 1 or after_last is null))
       or (order_mode = 'az' and after_phrase is null)
       or (order_mode = 'value' and (
	            after_phrase is null or after_null is null or after_null not in (0, 1)
            or (after_null = 0 and after_value is null)
          )) then
      raise exception 'Invalid reaction cursor';
    end if;
  end if;

  with reaction_counts as (
    select r.submission_id,
      count(*) filter (where r.reaction = 'heart')::integer as heart_count,
      count(*) filter (where r.reaction = 'like')::integer as like_count,
      count(*) filter (where r.reaction = 'laugh')::integer as laugh_count,
      count(*) filter (where r.reaction = 'ccru')::integer as ccru_count,
      max(r.created_at) filter (where r.reaction = 'heart') as heart_last,
      max(r.created_at) filter (where r.reaction = 'like') as like_last,
      max(r.created_at) filter (where r.reaction = 'laugh') as laugh_last,
      max(r.created_at) filter (where r.reaction = 'ccru') as ccru_last,
      bool_or(r.reaction = 'heart' and r.user_id = auth.uid()) as heart_mine,
      bool_or(r.reaction = 'like' and r.user_id = auth.uid()) as like_mine,
      bool_or(r.reaction = 'laugh' and r.user_id = auth.uid()) as laugh_mine,
      bool_or(r.reaction = 'ccru' and r.user_id = auth.uid()) as ccru_mine
    from public.phrase_reactions r
    where r.created_at <= snapshot_at
    group by r.submission_id
  ), base_unranked as (
    select s.id as submission_id, s.phrase, s.cipher, s.value, s.user_id,
           pp.display_name as contributor_name, pp.avatar as contributor_avatar,
           s.created_at as published_at,
           lower(btrim(s.phrase)) collate "C" as phrase_key,
           case when s.value is null then 1 else 0 end as value_is_null,
           case reaction_type
             when 'heart' then c.heart_count when 'like' then c.like_count
             when 'laugh' then c.laugh_count else c.ccru_count end as reaction_count,
           case reaction_type
             when 'heart' then c.heart_last when 'like' then c.like_last
             when 'laugh' then c.laugh_last else c.ccru_last end as last_reacted_at,
           coalesce(c.heart_count, 0) as heart_count,
           coalesce(c.like_count, 0) as like_count,
           coalesce(c.laugh_count, 0) as laugh_count,
           coalesce(c.ccru_count, 0) as ccru_count,
           coalesce(c.heart_mine, false) as heart_mine,
           coalesce(c.like_mine, false) as like_mine,
           coalesce(c.laugh_mine, false) as laugh_mine,
           coalesce(c.ccru_mine, false) as ccru_mine
    from public.phrase_submissions s
    join public.public_profiles pp on pp.id = s.user_id
    join reaction_counts c on c.submission_id = s.id
    where s.created_at <= snapshot_at
  ), base as (
    select * from base_unranked where reaction_count > 0
  ), ranked as (
    select b.*,
      row_number() over (order by
        case when order_mode = 'recent' then b.last_reacted_at end desc,
        case when order_mode = 'top' then b.reaction_count end desc,
        case when order_mode = 'top' then b.last_reacted_at end desc,
        case when order_mode = 'az' then b.phrase_key end asc,
        case when order_mode = 'value' then b.value_is_null end asc,
        case when order_mode = 'value' then b.value end asc nulls last,
        case when order_mode = 'value' then b.phrase_key end asc,
        case when order_mode in ('recent','top') then b.submission_id end desc,
        case when order_mode in ('az','value') then b.submission_id end asc
      )::integer as rank
    from base b
  ), eligible as (
    select r.* from ranked r
    where page_cursor is null
       or (order_mode = 'recent' and (
            r.last_reacted_at < after_last
            or (r.last_reacted_at = after_last and r.submission_id < after_id)))
       or (order_mode = 'top' and (
            r.reaction_count < after_count
            or (r.reaction_count = after_count and r.last_reacted_at < after_last)
            or (r.reaction_count = after_count and r.last_reacted_at = after_last and r.submission_id < after_id)))
       or (order_mode = 'az' and (
            r.phrase_key > after_phrase collate "C"
            or (r.phrase_key = after_phrase collate "C" and r.submission_id > after_id)))
       or (order_mode = 'value' and (
            r.value_is_null > after_null
            or (r.value_is_null = after_null and after_null = 0 and r.value > after_value)
            or (r.value_is_null = after_null and (after_null = 1 or r.value = after_value) and r.phrase_key > after_phrase collate "C")
            or (r.value_is_null = after_null and (after_null = 1 or r.value = after_value) and r.phrase_key = after_phrase collate "C" and r.submission_id > after_id)))
    order by rank
    limit take_n + 1
  ), page_rows as (
    select * from eligible order by rank limit take_n
  )
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'submission_id', p.submission_id, 'phrase', p.phrase, 'cipher', p.cipher,
      'value', p.value, 'user_id', p.user_id, 'contributor_name', p.contributor_name,
      'contributor_avatar', p.contributor_avatar, 'published_at', p.published_at,
      'reaction_count', p.reaction_count, 'last_reacted_at', p.last_reacted_at,
      'heart_count', p.heart_count, 'like_count', p.like_count,
      'laugh_count', p.laugh_count, 'ccru_count', p.ccru_count,
      'heart_mine', p.heart_mine, 'like_mine', p.like_mine,
      'laugh_mine', p.laugh_mine, 'ccru_mine', p.ccru_mine,
      'rank', p.rank
    ) order by p.rank) from page_rows p), '[]'::jsonb),
    'total_count', (select count(*)::integer from base),
    'has_more', (select count(*) > take_n from eligible),
    'next_cursor', case when (select count(*) > take_n from eligible) then (
      select jsonb_build_object(
        'v', 1, 'kind', 'reaction', 'reaction', reaction_type, 'mode', order_mode,
        'snapshot_at', snapshot_at, 'reaction_count', p.reaction_count,
        'last_reacted_at', p.last_reacted_at, 'phrase_key', p.phrase_key,
        'value_is_null', p.value_is_null, 'value', p.value,
        'submission_id', p.submission_id
      ) from page_rows p order by p.rank desc limit 1
    ) else null end,
    'snapshot_at', snapshot_at
  ) into answer;
  return answer;
end;
$$;

comment on function public.phrases_by_reaction_page(text, text, integer, jsonb) is
  'Authenticated keyset page for one reaction in recent, az, value or top order. Includes all four counts and viewer-held booleans.';
revoke all on function public.phrases_by_reaction_page(text, text, integer, jsonb) from anon, authenticated, public;
grant execute on function public.phrases_by_reaction_page(text, text, integer, jsonb) to authenticated;


create or replace function public.contributor_phrases_page(
  target_user_id uuid,
  order_mode text default 'recent',
  page_size integer default 40,
  page_cursor jsonb default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  take_n integer := least(greatest(coalesce(page_size, 40), 1), 100);
  snapshot_at timestamptz;
  after_created timestamptz;
  after_phrase text;
  after_cipher text;
  after_null integer;
  after_value integer;
  after_score integer;
  after_id uuid;
  answer jsonb;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if order_mode not in ('recent','oldest','valueAsc','valueDesc','az','za','cipher','popular','evergreen','trending','funny','ccru') then
    raise exception 'Unknown contributor order';
  end if;

  if page_cursor is null then
    snapshot_at := statement_timestamp();
  else
    if jsonb_typeof(page_cursor) is distinct from 'object' or page_cursor->>'v' is distinct from '1' then
      raise exception 'Invalid contributor cursor';
    end if;
    if page_cursor->>'kind' is distinct from 'contributor'
	       or page_cursor->>'target_user_id' is distinct from target_user_id::text
	       or page_cursor->>'mode' is distinct from order_mode then
      raise exception 'Cursor scope mismatch';
    end if;
    if not (page_cursor ?& array['snapshot_at','created_at','phrase_key','cipher_key','value_is_null','value','score','submission_id']) then
      raise exception 'Invalid contributor cursor';
    end if;
    snapshot_at := (page_cursor->>'snapshot_at')::timestamptz;
    after_created := (page_cursor->>'created_at')::timestamptz;
    after_phrase := page_cursor->>'phrase_key';
    after_cipher := page_cursor->>'cipher_key';
    after_null := (page_cursor->>'value_is_null')::integer;
    after_value := case when page_cursor->'value' = 'null'::jsonb then null else (page_cursor->>'value')::integer end;
    after_score := (page_cursor->>'score')::integer;
    after_id := (page_cursor->>'submission_id')::uuid;
    if snapshot_at is null or after_id is null
       or (order_mode in ('recent','oldest') and after_created is null)
       or (order_mode in ('az','za') and after_phrase is null)
       or (order_mode in ('valueAsc','valueDesc') and (
	            after_phrase is null or after_null is null or after_null not in (0, 1)
            or (after_null = 0 and after_value is null)
          ))
       or (order_mode = 'cipher' and (
	            after_cipher is null or after_phrase is null or after_null is null or after_null not in (0, 1)
            or (after_null = 0 and after_value is null)
          ))
       or (order_mode in ('popular','evergreen','trending','funny','ccru') and (
            after_score is null or after_score < 0 or after_phrase is null
          )) then
      raise exception 'Invalid contributor cursor';
    end if;
  end if;

  with reaction_counts as (
    select r.submission_id,
      count(*) filter (where r.reaction = 'heart')::integer as heart_count,
      count(*) filter (where r.reaction = 'like')::integer as like_count,
      count(*) filter (where r.reaction = 'laugh')::integer as laugh_count,
      count(*) filter (where r.reaction = 'ccru')::integer as ccru_count,
      bool_or(r.reaction = 'heart' and r.user_id = auth.uid()) as heart_mine,
      bool_or(r.reaction = 'like' and r.user_id = auth.uid()) as like_mine,
      bool_or(r.reaction = 'laugh' and r.user_id = auth.uid()) as laugh_mine,
      bool_or(r.reaction = 'ccru' and r.user_id = auth.uid()) as ccru_mine
    from public.phrase_reactions r
    where r.created_at <= snapshot_at
    group by r.submission_id
  ), base as (
    select s.id as submission_id, s.phrase, s.cipher, s.value, s.user_id, s.created_at,
      lower(btrim(s.phrase)) collate "C" as phrase_key,
      lower(btrim(coalesce(s.cipher, ''))) collate "C" as cipher_key,
      case when s.value is null then 1 else 0 end as value_is_null,
      coalesce(c.heart_count, 0) as heart_count,
      coalesce(c.like_count, 0) as like_count,
      coalesce(c.laugh_count, 0) as laugh_count,
      coalesce(c.ccru_count, 0) as ccru_count,
      coalesce(c.heart_mine, false) as heart_mine,
      coalesce(c.like_mine, false) as like_mine,
      coalesce(c.laugh_mine, false) as laugh_mine,
      coalesce(c.ccru_mine, false) as ccru_mine,
      case order_mode
        when 'popular' then coalesce(c.heart_count,0) + coalesce(c.like_count,0) + coalesce(c.laugh_count,0) + coalesce(c.ccru_count,0)
        when 'evergreen' then coalesce(c.heart_count,0)
        when 'trending' then coalesce(c.like_count,0)
        when 'funny' then coalesce(c.laugh_count,0)
        when 'ccru' then coalesce(c.ccru_count,0)
        else 0
      end::integer as score
    from public.phrase_submissions s
    left join reaction_counts c on c.submission_id = s.id
    where s.user_id = target_user_id and s.created_at <= snapshot_at
  ), ranked as (
    select b.*,
      row_number() over (order by
        case when order_mode = 'recent' then b.created_at end desc,
        case when order_mode = 'oldest' then b.created_at end asc,
        case when order_mode = 'cipher' then b.cipher_key end asc,
        case when order_mode in ('valueAsc','valueDesc','cipher') then b.value_is_null end asc,
        case when order_mode = 'valueAsc' then b.value end asc nulls last,
        case when order_mode = 'valueDesc' then b.value end desc nulls last,
        case when order_mode = 'cipher' then b.value end asc nulls last,
        case when order_mode = 'az' then b.phrase_key end asc,
        case when order_mode = 'za' then b.phrase_key end desc,
        case when order_mode in ('popular','evergreen','trending','funny','ccru') then b.score end desc,
        case when order_mode in ('valueAsc','valueDesc','cipher','popular','evergreen','trending','funny','ccru') then b.phrase_key end asc,
        case when order_mode in ('recent','za') then b.submission_id end desc,
        case when order_mode not in ('recent','za') then b.submission_id end asc
      )::integer as rank
    from base b
  ), eligible as (
    select r.* from ranked r
    where page_cursor is null
       or (order_mode = 'recent' and (r.created_at < after_created or (r.created_at = after_created and r.submission_id < after_id)))
       or (order_mode = 'oldest' and (r.created_at > after_created or (r.created_at = after_created and r.submission_id > after_id)))
       or (order_mode = 'az' and (r.phrase_key > after_phrase collate "C" or (r.phrase_key = after_phrase collate "C" and r.submission_id > after_id)))
       or (order_mode = 'za' and (r.phrase_key < after_phrase collate "C" or (r.phrase_key = after_phrase collate "C" and r.submission_id < after_id)))
       or (order_mode in ('valueAsc','valueDesc') and (
            r.value_is_null > after_null
            or (r.value_is_null = after_null and after_null = 0 and order_mode = 'valueAsc' and r.value > after_value)
            or (r.value_is_null = after_null and after_null = 0 and order_mode = 'valueDesc' and r.value < after_value)
            or (r.value_is_null = after_null and (after_null = 1 or r.value = after_value) and r.phrase_key > after_phrase collate "C")
            or (r.value_is_null = after_null and (after_null = 1 or r.value = after_value) and r.phrase_key = after_phrase collate "C" and r.submission_id > after_id)))
       or (order_mode = 'cipher' and (
            r.cipher_key > after_cipher collate "C"
            or (r.cipher_key = after_cipher collate "C" and r.value_is_null > after_null)
            or (r.cipher_key = after_cipher collate "C" and r.value_is_null = after_null and after_null = 0 and r.value > after_value)
            or (r.cipher_key = after_cipher collate "C" and r.value_is_null = after_null and (after_null = 1 or r.value = after_value) and r.phrase_key > after_phrase collate "C")
            or (r.cipher_key = after_cipher collate "C" and r.value_is_null = after_null and (after_null = 1 or r.value = after_value) and r.phrase_key = after_phrase collate "C" and r.submission_id > after_id)))
       or (order_mode in ('popular','evergreen','trending','funny','ccru') and (
            r.score < after_score
            or (r.score = after_score and r.phrase_key > after_phrase collate "C")
            or (r.score = after_score and r.phrase_key = after_phrase collate "C" and r.submission_id > after_id)))
    order by rank
    limit take_n + 1
  ), page_rows as (
    select * from eligible order by rank limit take_n
  )
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'submission_id', p.submission_id, 'id', p.submission_id,
      'phrase', p.phrase, 'cipher', p.cipher, 'value', p.value,
      'user_id', p.user_id, 'created_at', p.created_at,
      'heart_count', p.heart_count, 'like_count', p.like_count,
      'laugh_count', p.laugh_count, 'ccru_count', p.ccru_count,
      'heart_mine', p.heart_mine, 'like_mine', p.like_mine,
      'laugh_mine', p.laugh_mine, 'ccru_mine', p.ccru_mine,
      'rank', p.rank
    ) order by p.rank) from page_rows p), '[]'::jsonb),
    'total_count', (select count(*)::integer from base),
    'has_more', (select count(*) > take_n from eligible),
    'next_cursor', case when (select count(*) > take_n from eligible) then (
      select jsonb_build_object(
        'v', 1, 'kind', 'contributor', 'target_user_id', target_user_id,
        'mode', order_mode, 'snapshot_at', snapshot_at,
        'created_at', p.created_at, 'phrase_key', p.phrase_key,
        'cipher_key', p.cipher_key, 'value_is_null', p.value_is_null,
        'value', p.value, 'score', p.score, 'submission_id', p.submission_id
      ) from page_rows p order by p.rank desc limit 1
    ) else null end,
    'snapshot_at', snapshot_at
  ) into answer;
  return answer;
end;
$$;

comment on function public.contributor_phrases_page(uuid, text, integer, jsonb) is
  'Authenticated keyset page of one contributor in every existing Leaders order, including zero-reaction phrases.';
revoke all on function public.contributor_phrases_page(uuid, text, integer, jsonb) from anon, authenticated, public;
grant execute on function public.contributor_phrases_page(uuid, text, integer, jsonb) to authenticated;
