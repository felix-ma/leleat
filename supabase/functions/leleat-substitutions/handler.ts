import { timingSafeEqual } from 'node:crypto'

type Env = (key: string) => string | undefined
type JsonObject = Record<string, unknown>

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, x-leleat-edit-token, apikey, authorization, x-client-info',
  'Cache-Control': 'no-store',
}
const tokenPattern = /^[0-9a-f]{64}$/i

function validToken(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.length === 64 && tokenPattern.test(value)
}
const maxBodyBytes = 32 * 1024
const utf8 = new TextEncoder()
const unsafeKeys = new Set(['__proto__', 'prototype', 'constructor'])

function json(status: number, data: unknown, extra?: Record<string, string>) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', ...extra },
  })
}

function authorized(configured: string, submitted: string | null) {
  const valid = validToken(submitted)
  // Compare fixed-length byte strings even if the supplied header is malformed.
  const same = timingSafeEqual(utf8.encode(configured), utf8.encode(valid ? submitted : '0'.repeat(64)))
  return valid && same
}

function object(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function shape(value: unknown, required: string[], optional: string[] = []): value is JsonObject {
  return object(value) && required.every((key) => Object.hasOwn(value, key)) &&
    Object.keys(value).every((key) => required.includes(key) || optional.includes(key))
}

function text(value: unknown, max: number, allowEmpty = false): value is string {
  return typeof value === 'string' && value.length <= max &&
    (allowEmpty || value.trim().length > 0) && !value.includes('\0') && value.isWellFormed()
}

function key(value: unknown): value is string {
  return text(value, 256) && value === value.trim() && !unsafeKeys.has(value) &&
    !/[\x00-\x1f\x7f]/.test(value)
}

function list(value: unknown, check: (item: unknown) => boolean) {
  return Array.isArray(value) && value.length <= 64 && value.every(check)
}

function candidate(value: unknown) {
  return shape(value, ['id', 'name', 'ingredients', 'method', 'tags', 'replaces'], ['mealPeriods', 'categories']) &&
    key(value.id) && text(value.name, 256) && text(value.method, 4096, true) &&
    list(value.ingredients, (item) => text(item, 256)) && list(value.tags, (item) => text(item, 128)) &&
    list(value.replaces, key) &&
    (!Object.hasOwn(value, 'mealPeriods') || list(value.mealPeriods, (item) => text(item, 128))) &&
    (!Object.hasOwn(value, 'categories') || list(value.categories, (item) => text(item, 128)))
}

function validRequest(value: unknown): value is JsonObject {
  if (!object(value)) return false
  if (value.action === 'load') return shape(value, ['action'])
  return value.action === 'save' &&
    shape(value, ['action', 'dishId', 'selection'], ['custom', 'preference', 'restore']) &&
    key(value.dishId) &&
    (value.selection === null || (shape(value.selection, ['candidate', 'confirmed']) &&
      candidate(value.selection.candidate) && typeof value.selection.confirmed === 'boolean')) &&
    (!Object.hasOwn(value, 'custom') || candidate(value.custom)) &&
    (!Object.hasOwn(value, 'restore') || typeof value.restore === 'boolean') &&
    (!Object.hasOwn(value, 'preference') || (shape(value.preference, ['key', 'candidateId']) &&
      key(value.preference.key) && (value.preference.candidateId === null || key(value.preference.candidateId))))
}

class BodyTooLarge extends Error {}

async function readJson(request: Request): Promise<unknown> {
  if (Number(request.headers.get('content-length')) > maxBodyBytes) throw new BodyTooLarge()
  if (!request.body) throw new Error('Missing body')
  const reader = request.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let body = ''
  let bytes = 0
  try {
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) break
      bytes += chunk.value.byteLength
      if (bytes > maxBodyBytes) throw new BodyTooLarge()
      body += decoder.decode(chunk.value, { stream: true })
    }
    return JSON.parse(body + decoder.decode())
  } catch (error) {
    void reader.cancel().catch(() => {})
    throw error
  } finally {
    reader.releaseLock()
  }
}

export function createHandler(env: Env, fetcher: typeof fetch = fetch) {
  return async (request: Request): Promise<Response> => {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
    if (request.method !== 'POST') return json(405, { error: 'method_not_allowed' }, { Allow: 'POST, OPTIONS' })

    const token = env('LELEAT_EDIT_TOKEN')
    if (!validToken(token)) return json(503, { error: 'unavailable' })
    if (!authorized(token, request.headers.get('x-leleat-edit-token'))) return json(401, { error: 'unauthorized' })
    if (request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
      return json(415, { error: 'unsupported_media_type' })
    }

    let input: unknown
    try {
      input = await readJson(request)
    } catch (error) {
      return error instanceof BodyTooLarge
        ? json(413, { error: 'body_too_large' })
        : json(400, { error: 'invalid_request' })
    }
    if (!validRequest(input)) return json(400, { error: 'invalid_request' })

    const url = env('SUPABASE_URL')
    const serviceKey = env('SUPABASE_SERVICE_ROLE_KEY')
    if (!url || !serviceKey) return json(503, { error: 'unavailable' })
    try {
      const result = await fetcher(new URL('/rest/v1/rpc/leleat_substitutions', url), {
        method: 'POST',
        headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_request: input }),
        redirect: 'error',
      })
      if (!result.ok) {
        const failure = await result.json()
        if (result.status === 409 && failure?.code === 'PT409') return json(409, { error: 'workspace_full' })
        return json(502, { error: 'storage_unavailable' })
      }
      const state = await result.json()
      if (!shape(state, ['overrides', 'custom', 'preferences']) || !object(state.overrides) ||
        !Array.isArray(state.custom) || !object(state.preferences)) return json(502, { error: 'storage_unavailable' })
      return json(200, { state })
    } catch {
      // Do not forward upstream headers, messages, or error details.
      return json(502, { error: 'storage_unavailable' })
    }
  }
}
