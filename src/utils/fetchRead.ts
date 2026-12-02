const BACKOFF_MS = [350, 900]

/** Only call for reads, including read-only POST RPCs. Never replay a write. */
export async function fetchRead(
  send: (signal: AbortSignal) => Promise<Response>,
): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const delay = BACKOFF_MS[attempt]
    try {
      const response = await send(AbortSignal.timeout(8_000))
      const retryable = response.status === 408 || response.status === 429 || response.status >= 500
      if (!retryable || delay === undefined) return response
      void response.body?.cancel().catch(() => {})
    } catch (error) {
      if (delay === undefined || (!(error instanceof TypeError) && !(error instanceof DOMException && error.name === 'TimeoutError'))) throw error
    }
    await new Promise((resolve) => setTimeout(resolve, delay))
  }
}
