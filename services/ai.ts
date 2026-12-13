import {
  AiReply,
  ASK_TEMPERATURE,
  ChatMessage,
  fitContext,
  FULL_CONTEXT_CHARS,
  LEGACY_CONTEXT_CHARS,
  parseAiReply,
  trimHistory,
} from '@/lib/ai'

const CHAT_TIMEOUT_MS = 25_000

/**
 * One assistant turn through the Teza8 proxy (POST /ai/chat, Cloudflare Workers AI).
 * No API key in the app: the proxy holds the CoinGecko key and the Workers AI binding.
 * Throws on any failure so the caller can fall back to the offline intent parser.
 */
export async function askTeza8(
  proxyUrl: string,
  history: ChatMessage[],
  context: Record<string, unknown>,
): Promise<AiReply> {
  try {
    return await askOnce(proxyUrl, history, fitContext(context, FULL_CONTEXT_CHARS))
  } catch (e) {
    // A Worker from before round 13 takes a smaller context (413): send the trimmed one.
    if ((e as { status?: number })?.status === 413)
      return askOnce(proxyUrl, history, fitContext(context, LEGACY_CONTEXT_CHARS))
    throw e
  }
}

async function askOnce(proxyUrl: string, history: ChatMessage[], context: Record<string, unknown>): Promise<AiReply> {
  const base = proxyUrl.replace(/\/+$/, '')
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), CHAT_TIMEOUT_MS)
  try {
    const res = await fetch(`${base}/ai/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      // `temperature` is a request for a livelier model; the current proxy ignores unknown fields.
      body: JSON.stringify({
        messages: trimHistory(history),
        context,
        temperature: ASK_TEMPERATURE,
      }),
      signal: ctrl.signal,
    })
    const body = await res.json().catch(() => null)
    if (!res.ok) throw Object.assign(new Error(body?.error ?? `Assistant error ${res.status}`), { status: res.status })
    return parseAiReply(body)
  } finally {
    clearTimeout(timer)
  }
}
