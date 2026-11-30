begin;

create schema leleat_private;
revoke all on schema leleat_private from public, anon, authenticated, service_role;

create table leleat_private.substitutions (
  singleton boolean primary key default true check (singleton),
  state jsonb not null default '{"overrides":{},"custom":[],"preferences":{}}'::jsonb
);
alter table leleat_private.substitutions enable row level security;
revoke all on table leleat_private.substitutions from public, anon, authenticated, service_role;
insert into leleat_private.substitutions default values;

-- The Edge Function validates the exact JSON wire shape before invoking this
-- service-role-only RPC. All read-modify-write operations share one row lock.
create function public.leleat_substitutions(p_request jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_state jsonb;
  v_dish text;
  v_pref jsonb;
  v_pref_key text;
  v_custom jsonb;
  v_custom_index integer;
  v_overrides jsonb;
  v_preferences jsonb;
  v_candidates jsonb;
begin
  if p_request ->> 'action' = 'load' then
    select state into strict v_state from leleat_private.substitutions where singleton;
    return v_state;
  end if;

  if (p_request ->> 'action') is distinct from 'save' then
    raise exception using errcode = '22023', message = 'Unknown substitutions action';
  end if;

  select state into strict v_state from leleat_private.substitutions where singleton for update;
  v_dish := p_request ->> 'dishId';
  v_overrides := v_state -> 'overrides';
  v_preferences := v_state -> 'preferences';
  v_candidates := v_state -> 'custom';

  if p_request -> 'restore' = 'true'::jsonb then
    v_overrides := v_overrides - v_dish;
  else
    v_overrides := jsonb_set(v_overrides, array[v_dish], p_request -> 'selection');
  end if;

  v_pref := p_request -> 'preference';
  if v_pref is not null then
    v_pref_key := v_pref ->> 'key';
    if v_pref -> 'candidateId' = 'null'::jsonb then
      v_preferences := v_preferences - v_pref_key;
    else
      v_preferences := jsonb_set(v_preferences, array[v_pref_key], v_pref -> 'candidateId');
    end if;
  end if;

  v_custom := p_request -> 'custom';
  if v_custom is not null then
    select (ordinality - 1)::integer into v_custom_index
    from jsonb_array_elements(v_candidates) with ordinality as item(candidate, ordinality)
    where item.candidate ->> 'id' = v_custom ->> 'id';
    if v_custom_index is null then
      v_candidates := v_candidates || jsonb_build_array(v_custom);
    else
      v_candidates := jsonb_set(v_candidates, array[v_custom_index::text], v_custom);
    end if;
  end if;

  v_state := jsonb_build_object('overrides', v_overrides, 'custom', v_candidates, 'preferences', v_preferences);
  if octet_length(v_state::text) > 2 * 1024 * 1024 then
    raise exception using errcode = 'PT409', message = 'Substitutions workspace is full';
  end if;

  update leleat_private.substitutions set state = v_state where singleton;
  return v_state;
end;
$$;

revoke all on function public.leleat_substitutions(jsonb) from public, anon, authenticated;
grant execute on function public.leleat_substitutions(jsonb) to service_role;

commit;
