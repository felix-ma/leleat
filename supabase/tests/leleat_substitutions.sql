-- Run as the migration owner against a migrated local database.
begin;

do $$
begin
  if has_function_privilege('anon', 'public.leleat_substitutions(jsonb)', 'execute')
    or has_function_privilege('authenticated', 'public.leleat_substitutions(jsonb)', 'execute')
    or not has_function_privilege('service_role', 'public.leleat_substitutions(jsonb)', 'execute')
    or has_schema_privilege('service_role', 'leleat_private', 'usage') then
    raise exception 'Unexpected workspace privileges';
  end if;
end;
$$;

update leleat_private.substitutions set state = default where singleton;
set local role service_role;

do $$
declare
  v_state jsonb;
  v_before jsonb;
  v_empty constant jsonb := '{"overrides":{},"custom":[],"preferences":{}}';
  v_candidate jsonb := '{"id":"test-egg","name":"米饼","ingredients":["米粉"],"method":"","tags":[],"replaces":["egg"]}';
  v_confirmed jsonb := jsonb_build_object('candidate', v_candidate, 'confirmed', true);
  v_dish constant text := '鸡蛋饼#1254d332';
begin
  select public.leleat_substitutions('{"action":"load"}') into v_state;
  if v_state is distinct from v_empty then raise exception 'Unexpected initial state: %', v_state; end if;

  select public.leleat_substitutions(jsonb_build_object(
    'action', 'save', 'dishId', v_dish, 'selection', v_confirmed, 'custom', v_candidate,
    'preference', jsonb_build_object('key','午餐|蛋','candidateId','test-egg')
  )) into v_state;
  if v_state is distinct from jsonb_build_object(
    'overrides', jsonb_build_object(v_dish, v_confirmed),
    'custom', jsonb_build_array(v_candidate),
    'preferences', jsonb_build_object('午餐|蛋', 'test-egg')
  ) then raise exception 'Save should return all mutations: %', v_state; end if;

  v_candidate := jsonb_set(v_candidate, '{name}', '"新版米饼"');
  select public.leleat_substitutions(jsonb_build_object(
    'action', 'save', 'dishId', 'other-dish', 'selection', null, 'custom', v_candidate
  )) into v_state;
  if v_state -> 'overrides' -> 'other-dish' is distinct from 'null'::jsonb
    or v_state -> 'overrides' -> v_dish is distinct from v_confirmed
    or v_state -> 'custom' is distinct from jsonb_build_array(v_candidate) then
    raise exception 'Cancellation should store null, preserve another override, and upsert the custom candidate: %', v_state;
  end if;

  select public.leleat_substitutions(jsonb_build_object(
    'action', 'save', 'dishId', v_dish, 'selection', null, 'restore', true,
    'preference', jsonb_build_object('key','午餐|蛋','candidateId',null)
  )) into v_state;
  if v_state -> 'overrides' is distinct from '{"other-dish":null}'::jsonb
    or v_state -> 'preferences' is distinct from '{}'::jsonb then
    raise exception 'Restore and preference clearing should remove keys: %', v_state;
  end if;

  v_before := v_state;
  begin
    perform public.leleat_substitutions(jsonb_build_object(
      'action','save','dishId','other-dish','selection',null,'restore',true,
      'custom',jsonb_set(v_candidate, '{method}', to_jsonb(repeat('x', 2 * 1024 * 1024)))
    ));
    raise exception 'Expected workspace capacity rejection';
  exception when sqlstate 'PT409' then
    null;
  end;
  select public.leleat_substitutions('{"action":"load"}') into v_state;
  if v_state is distinct from v_before then raise exception 'Failed save changed state'; end if;
end;
$$;

rollback;
