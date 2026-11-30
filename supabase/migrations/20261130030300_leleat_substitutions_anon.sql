begin;

-- Keep the original singleton and row-locking mutation logic. Move the old
-- entry point out of the exposed schema and let it run as the wrapper owner.
alter function public.leleat_substitutions(jsonb) set schema leleat_private;
alter function leleat_private.leleat_substitutions(jsonb) rename to apply_substitutions;
alter function leleat_private.apply_substitutions(jsonb) security invoker;
revoke all on function leleat_private.apply_substitutions(jsonb) from public, anon, authenticated, service_role;

create function leleat_private.has_shape(p_value jsonb, p_required text[], p_optional text[] default array[]::text[])
returns boolean
language sql immutable
set search_path = ''
as $$
  select case when jsonb_typeof(p_value) = 'object' then
    p_value ?& p_required and p_value - (p_required || p_optional) = '{}'::jsonb
    else false end;
$$;

-- Match the former JS trim and UTF-16 length rules. PostgreSQL jsonb already
-- rejects NULs and unpaired surrogate escapes before the RPC is invoked.
create function leleat_private.valid_text(p_value jsonb, p_max integer, p_allow_empty boolean default false, p_key boolean default false)
returns boolean
language plpgsql immutable
set search_path = ''
as $$
declare
  v_text text;
  v_trimmed text;
begin
  if jsonb_typeof(p_value) is distinct from 'string' then return false; end if;
  v_text := p_value #>> '{}';
  if length(v_text) > p_max or length(v_text) + length(regexp_replace(
    v_text collate pg_catalog."C", U&'[\0001-\FFFF]', '', 'g')) > p_max then
    return false;
  end if;
  v_trimmed := btrim(v_text, U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF');
  if p_key then
    return v_trimmed <> '' and v_text = v_trimmed
      and v_text not in ('__proto__', 'prototype', 'constructor')
      and v_text collate pg_catalog."C" !~ '[[:cntrl:]]';
  end if;
  return p_allow_empty or v_trimmed <> '';
end;
$$;

create function leleat_private.valid_list(p_value jsonb, p_max integer, p_key boolean default false)
returns boolean
language plpgsql immutable
set search_path = ''
as $$
begin
  if jsonb_typeof(p_value) is distinct from 'array' then return false; end if;
  if jsonb_array_length(p_value) > 64 then return false; end if;
  return not exists (
    select 1 from jsonb_array_elements(p_value) as item(value)
    where not leleat_private.valid_text(item.value, p_max, false, p_key)
  );
end;
$$;

create function leleat_private.valid_candidate(p_value jsonb)
returns boolean
language sql immutable
set search_path = ''
as $$
  select leleat_private.has_shape(p_value,
      array['id', 'name', 'ingredients', 'method', 'tags', 'replaces'], array['mealPeriods', 'categories'])
    and leleat_private.valid_text(p_value -> 'id', 256, false, true)
    and leleat_private.valid_text(p_value -> 'name', 256)
    and leleat_private.valid_text(p_value -> 'method', 4096, true)
    and leleat_private.valid_list(p_value -> 'ingredients', 256)
    and leleat_private.valid_list(p_value -> 'tags', 128)
    and leleat_private.valid_list(p_value -> 'replaces', 256, true)
    and (not p_value ? 'mealPeriods' or leleat_private.valid_list(p_value -> 'mealPeriods', 128))
    and (not p_value ? 'categories' or leleat_private.valid_list(p_value -> 'categories', 128));
$$;

revoke all on function leleat_private.has_shape(jsonb, text[], text[]),
  leleat_private.valid_text(jsonb, integer, boolean, boolean),
  leleat_private.valid_list(jsonb, integer, boolean),
  leleat_private.valid_candidate(jsonb)
  from public, anon, authenticated, service_role;

create function public.leleat_substitutions(p_request jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_selection jsonb := p_request -> 'selection';
  v_preference jsonb := p_request -> 'preference';
begin
  -- This bounds the normalized JSON being processed and stored, not the
  -- incoming HTTP body (PostgREST parses it before invoking the function).
  if octet_length(p_request::text) > 32 * 1024 then
    raise exception using errcode = 'PT413', message = 'Substitutions request is too large';
  end if;

  if p_request ->> 'action' = 'load'
    and leleat_private.has_shape(p_request, array['action']) then
    return jsonb_build_object('state', leleat_private.apply_substitutions(p_request));
  end if;

  if (p_request ->> 'action' = 'save'
    and leleat_private.has_shape(p_request, array['action', 'dishId', 'selection'], array['custom', 'preference', 'restore'])
    and leleat_private.valid_text(p_request -> 'dishId', 256, false, true)
    and (v_selection = 'null'::jsonb or (
      leleat_private.has_shape(v_selection, array['candidate', 'confirmed'])
      and leleat_private.valid_candidate(v_selection -> 'candidate')
      and jsonb_typeof(v_selection -> 'confirmed') = 'boolean'
    ))
    and (not p_request ? 'custom' or leleat_private.valid_candidate(p_request -> 'custom'))
    and (not p_request ? 'restore' or jsonb_typeof(p_request -> 'restore') = 'boolean')
    and (not p_request ? 'preference' or (
      leleat_private.has_shape(v_preference, array['key', 'candidateId'])
      and leleat_private.valid_text(v_preference -> 'key', 256, false, true)
      and (v_preference -> 'candidateId' = 'null'::jsonb
        or leleat_private.valid_text(v_preference -> 'candidateId', 256, false, true))
    ))) is not true then
    raise exception using errcode = '22023', message = 'Invalid substitutions request';
  end if;

  return jsonb_build_object('state', leleat_private.apply_substitutions(p_request));
end;
$$;

revoke all on function public.leleat_substitutions(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.leleat_substitutions(jsonb) to anon;

commit;
