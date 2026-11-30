-- Run as the migration owner against a migrated local database.
begin;

do $$
declare
  v_role text;
begin
  foreach v_role in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(v_role, 'public.leleat_substitutions(jsonb)', 'execute') <> (v_role = 'anon')
      or has_function_privilege(v_role, 'leleat_private.apply_substitutions(jsonb)', 'execute')
      or has_function_privilege(v_role, 'leleat_private.valid_candidate(jsonb)', 'execute')
      or has_schema_privilege(v_role, 'leleat_private', 'usage')
      or has_table_privilege(v_role, 'leleat_private.substitutions', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') then
      raise exception 'Unexpected workspace privileges for %', v_role;
    end if;
  end loop;
end;
$$;

update leleat_private.substitutions set state = default where singleton;
set local role anon;

do $$
declare
  v_state jsonb;
  v_before jsonb;
  v_request jsonb;
  v_bad jsonb;
  v_empty constant jsonb := '{"overrides":{},"custom":[],"preferences":{}}';
  v_candidate jsonb := '{"id":"test-egg","name":"米饼","ingredients":["米粉"],"method":"","tags":[],"replaces":["egg"],"mealPeriods":["午餐"],"categories":[]}';
  v_confirmed jsonb := jsonb_build_object('candidate', v_candidate, 'confirmed', true);
  v_dish constant text := '鸡蛋饼#1254d332';
begin
  v_state := public.leleat_substitutions('{"action":"load"}');
  if v_state is distinct from jsonb_build_object('state', v_empty) then
    raise exception 'Unexpected initial response: %', v_state;
  end if;

  v_request := jsonb_build_object('action', 'save', 'dishId', v_dish, 'selection', v_confirmed,
    'custom', v_candidate, 'preference', jsonb_build_object('key','午餐|蛋','candidateId','test-egg'));
  v_state := public.leleat_substitutions(v_request) -> 'state';
  if v_state is distinct from jsonb_build_object(
    'overrides', jsonb_build_object(v_dish, v_confirmed),
    'custom', jsonb_build_array(v_candidate),
    'preferences', jsonb_build_object('午餐|蛋', 'test-egg')
  ) then raise exception 'Save should return all mutations: %', v_state; end if;

  v_candidate := jsonb_set(v_candidate, '{name}', '"新版米饼"');
  v_state := public.leleat_substitutions(jsonb_build_object(
    'action', 'save', 'dishId', 'other-dish', 'selection', null, 'custom', v_candidate
  )) -> 'state';
  if v_state -> 'overrides' -> 'other-dish' is distinct from 'null'::jsonb
    or v_state -> 'overrides' -> v_dish is distinct from v_confirmed
    or v_state -> 'custom' is distinct from jsonb_build_array(v_candidate) then
    raise exception 'Cancellation should store null, preserve another override, and upsert the custom candidate: %', v_state;
  end if;

  v_state := public.leleat_substitutions(jsonb_build_object(
    'action', 'save', 'dishId', v_dish, 'selection', null, 'restore', true,
    'preference', jsonb_build_object('key','午餐|蛋','candidateId',null)
  )) -> 'state';
  if v_state -> 'overrides' is distinct from '{"other-dish":null}'::jsonb
    or v_state -> 'preferences' is distinct from '{}'::jsonb then
    raise exception 'Restore and preference clearing should remove keys: %', v_state;
  end if;

  v_before := v_state;
  foreach v_bad in array array[
    null::jsonb, 'null', '[]', '"load"', '{}', '{"action":"load","extra":false}', '{"action":"delete"}',
    v_request - 'dishId', v_request - 'selection',
    v_request || '{"dishId":null}', v_request || '{"dishId":42}',
    v_request || '{"dishId":"__proto__"}', v_request || '{"dishId":" bad "}',
    v_request || '{"dishId":"bad\u007fkey"}',
    v_request || jsonb_build_object('dishId', repeat('😀', 129)),
    v_request || '{"restore":"true"}', v_request || '{"__proto__":{}}',
    v_request || '{"selection":false}', v_request || '{"selection":{"confirmed":true}}',
    jsonb_set(v_request, '{selection,confirmed}', '"true"'),
    jsonb_set(v_request, '{selection,candidate,name}', '"\u3000"'),
    jsonb_set(v_request, '{custom,id}', '"constructor"'),
    jsonb_set(v_request, '{custom,ingredients}', '[null]'),
    jsonb_set(v_request, '{custom,replaces}', '["prototype"]'),
    jsonb_set(v_request, '{custom,categories}', 'null'),
    jsonb_set(v_request, '{custom,unknown}', 'false'),
    jsonb_set(v_request, '{custom,tags}', to_jsonb(array_fill('tag'::text, array[65]))),
    jsonb_set(v_request, '{custom,method}', to_jsonb(repeat('x', 4097))),
    v_request || '{"custom":null}', v_request || '{"preference":{}}',
    v_request || '{"preference":{"key":"prototype","candidateId":null}}',
    v_request || '{"preference":{"key":"safe","candidateId":"constructor"}}'
  ] loop
    begin
      perform public.leleat_substitutions(v_bad);
      raise exception 'Accepted malformed request: %', left(v_bad::text, 400);
    exception when invalid_parameter_value then
      null;
    end;
  end loop;

  begin
    perform public.leleat_substitutions(jsonb_build_object('action', 'load', 'extra', repeat('米', 11000)));
    raise exception 'Expected request-size rejection';
  exception when sqlstate 'PT413' then
    null;
  end;
  if public.leleat_substitutions('{"action":"load"}') -> 'state' is distinct from v_before then
    raise exception 'Invalid requests changed state';
  end if;
end;
$$;

-- Seed a nearly full workspace with valid selections so a valid, small save
-- can hit the storage limit independently of the per-request cap.
reset role;
update leleat_private.substitutions
set state = jsonb_set(state, '{overrides}', (
  select jsonb_object_agg('capacity-' || n, jsonb_build_object('confirmed', true,
    'candidate', jsonb_build_object('id','capacity','name','米饼','ingredients',array[]::text[],
      'method',repeat('x',4000),'tags',array[]::text[],'replaces',array[]::text[])))
  from generate_series(1, 505) as n
)) where singleton;
set local role anon;
do $$
declare
  v_before jsonb := public.leleat_substitutions('{"action":"load"}');
  v_candidate jsonb := jsonb_build_object('id','new','name','米饼','ingredients',array[]::text[],
    'method',repeat('x',4096),'tags',array[]::text[],'replaces',array[]::text[]);
begin
  if octet_length((v_before -> 'state')::text) > 2 * 1024 * 1024 then
    raise exception 'Capacity fixture already exceeds the workspace cap';
  end if;
  begin
    perform public.leleat_substitutions(jsonb_build_object(
      'action','save','dishId','new','selection',null,'custom',v_candidate,
      'preference',jsonb_build_object('key','new','candidateId','new')
    ));
    raise exception 'Expected workspace capacity rejection';
  exception when sqlstate 'PT409' then
    null;
  end;
  if public.leleat_substitutions('{"action":"load"}') is distinct from v_before then
    raise exception 'Capacity-rejected save changed state';
  end if;
end;
$$;

rollback;
