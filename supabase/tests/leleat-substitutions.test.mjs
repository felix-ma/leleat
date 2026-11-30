import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHandler } from '../functions/leleat-substitutions/handler.ts'

const token = 'a'.repeat(64) // Test fixture only.
const state = { overrides: {}, custom: [], preferences: {} }
const candidate = {
  id: 'custom-no-egg', name: '米饼', ingredients: ['米粉'], method: '', tags: [], replaces: ['egg'],
}
const save = {
  action: 'save', dishId: '鸡蛋饼#1254d332', selection: { candidate, confirmed: true },
  custom: candidate, preference: { key: '午餐|蛋', candidateId: candidate.id },
}

function setup(tokenSetting = token, upstream = () => Response.json(state)) {
  const calls = []
  const env = { LELEAT_EDIT_TOKEN: tokenSetting, SUPABASE_URL: 'https://project.invalid', SUPABASE_SERVICE_ROLE_KEY: 'mock-service-role' }
  const handler = createHandler((key) => env[key], async (url, init) => {
    calls.push({ url, init })
    return upstream()
  })
  const make = (body, headers = { 'content-type': 'application/json', 'x-leleat-edit-token': token }) =>
    new Request('https://function.invalid', { method: 'POST', headers, body })
  return { handler, calls, make }
}

test('allows preflight without config and rejects non-POST with CORS', async () => {
  const { handler, calls } = setup('')
  const preflight = await handler(new Request('https://function.invalid', { method: 'OPTIONS' }))
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), '*')
  assert.match(preflight.headers.get('Access-Control-Allow-Headers'), /x-leleat-edit-token/)
  const rejected = await handler(new Request('https://function.invalid'))
  assert.equal(rejected.status, 405)
  assert.equal(rejected.headers.get('Allow'), 'POST, OPTIONS')
  assert.deepEqual(calls, [])
})

test('refuses missing, wrong and malformed tokens without contacting storage', async () => {
  const { handler, make, calls } = setup()
  for (const invalid of [undefined, 'b'.repeat(64), 'a', 'a'.repeat(65), 'g'.repeat(64), token.toUpperCase()]) {
    const headers = { 'content-type': 'application/json' }
    if (invalid !== undefined) headers['x-leleat-edit-token'] = invalid
    const res = await handler(make('{invalid', headers))
    assert.equal(res.status, 401)
    assert.deepEqual(await res.json(), { error: 'unauthorized' })
  }
  assert.deepEqual(calls, [])
  for (const invalid of ['', `${token}\n`]) {
    const misconfigured = setup(invalid)
    assert.equal((await misconfigured.handler(make('{"action":"load"}'))).status, 503)
    assert.deepEqual(misconfigured.calls, [])
  }
})

test('passes valid load and save requests to service-role RPC and returns the state', async () => {
  const { handler, make, calls } = setup()
  const bodies = [{ action: 'load' }, save, { ...save, selection: null, restore: true, preference: { key: '午餐|蛋', candidateId: null } }]
  for (const input of bodies) {
    const response = await handler(make(JSON.stringify(input)))
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('Cache-Control'), 'no-store')
    assert.deepEqual(await response.json(), { state })
  }
  assert.equal(calls.length, bodies.length)
  for (const [index, { url, init }] of calls.entries()) {
    assert.equal(url.href, 'https://project.invalid/rest/v1/rpc/leleat_substitutions')
    assert.equal(init.headers.Authorization, 'Bearer mock-service-role')
    assert.ok(!('x-leleat-edit-token' in init.headers))
    assert.deepEqual(JSON.parse(init.body), { p_request: bodies[index] })
  }
})

test('rejects invalid shapes, huge bodies, invalid UTF-8 and unsupported media types before RPC', async () => {
  const { handler, make, calls } = setup()
  const invalid = [null, [], { action: 'load', extra: true }, { action: 'save', dishId: 'x' },
    { ...save, dishId: '__proto__' }, { ...save, dishId: 'x\n' }, { ...save, restore: 1 },
    { ...save, custom: { ...candidate, method: '\u0000' } },
    { ...save, custom: { ...candidate, name: '\ud800' } },
    { ...save, custom: { ...candidate, tags: Array(65).fill('x') } },
    { ...save, custom: { ...candidate, priority: 1 } }, { ...save, custom: { ...candidate, categories: [3] } },
    { ...save, selection: { ...save.selection, confirmed: 'yes' } }, { ...save, preference: { key: 'x' } }]
  for (const input of invalid) {
    assert.equal((await handler(make(JSON.stringify(input)))).status, 400, JSON.stringify(input))
  }
  assert.equal((await handler(make(new Uint8Array([0x80])))).status, 400)
  assert.equal((await handler(make('x'.repeat(32 * 1024 + 1)))).status, 413)
  assert.equal((await handler(make('x', { 'x-leleat-edit-token': token }))).status, 415)
  assert.deepEqual(calls, [])
})

test('never returns credential-bearing upstream errors', async () => {
  const failure = setup(token, () => Response.json({ message: 'mock-service-role' }, { status: 500 }))
  const full = setup(token, () => Response.json({ code: 'PT409', message: 'mock-service-role' }, { status: 409 }))
  for (const [fixture, status, error] of [[failure, 502, 'storage_unavailable'], [full, 409, 'workspace_full']]) {
    const res = await fixture.handler(fixture.make('{"action":"load"}'))
    assert.equal(res.status, status)
    assert.deepEqual(await res.json(), { error })
  }
})
