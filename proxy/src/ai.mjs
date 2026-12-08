/**
 * Orbit AI routes (Cloudflare Workers AI, free daily allocation). Runtime-agnostic: the AI
 * binding (env.AI) and the CoinGecko fetcher are injected, so tests run in plain Node.
 *
 *   POST /ai/chat  { messages: [{role:'user'|'assistant', content}], context: {...} }
 *                  -> { reply, action|null, usedCoinGecko, coins, model }
 *   POST /ai/tts   { text, voice? }       -> audio/mpeg
 *   GET  /ai/tts?text=...&voice=...       -> audio/mpeg (so the app can stream it by URL)
 *
 * The model can call CoinGecko tools (run here, through the same allowlist + cache as
 * /api/v3) and two app actions (pay_circle, send_token). App actions are returned to the
 * phone, which always shows its confirm screen and asks the wallet to sign. Nothing here
 * can move money.
 */

export const CHAT_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast'
export const TTS_MODEL = '@cf/deepgram/aura-1'
export const TTS_VOICES = [
  'asteria',
  'luna',
  'stella',
  'athena',
  'hera',
  'orion',
  'arcas',
  'perseus',
  'angus',
  'orpheus',
  'helios',
  'zeus',
]
export const DEFAULT_VOICE = 'asteria'

export const LIMITS = {
  maxBodyBytes: 40_000,
  maxMessages: 20,
  maxMessageChars: 1200,
  maxContextChars: 14000,
  maxTtsChars: 600,
  maxToolCalls: 3,
  chatPerMinute: 12,
  ttsPerMinute: 20,
}

/** Fixed-window per-key limiter. Per isolate (best effort), which is enough to stop a runaway client. */
export function createRateLimiter(limit, windowMs = 60_000, maxKeys = 5000) {
  const hits = new Map()
  return {
    check(key, now = Date.now()) {
      let e = hits.get(key)
      if (!e || now - e.start >= windowMs) {
        if (!e && hits.size >= maxKeys) hits.delete(hits.keys().next().value)
        e = { start: now, count: 0 }
        hits.set(key, e)
      }
      e.count++
      if (e.count > limit) return { ok: false, retryAfter: Math.ceil((e.start + windowMs - now) / 1000) }
      return { ok: true, retryAfter: 0 }
    },
  }
}

// ---------- request validation ----------

/** Keeps the last N user/assistant turns, trims each, and requires the last one to be the user's. */
export function sanitizeMessages(raw) {
  if (!Array.isArray(raw)) return { ok: false, error: 'messages must be an array' }
  const msgs = raw
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .map((m) => ({ role: m.role, content: m.content.trim().slice(0, LIMITS.maxMessageChars) }))
    .filter((m) => m.content)
    .slice(-LIMITS.maxMessages)
  if (!msgs.length || msgs[msgs.length - 1].role !== 'user')
    return { ok: false, error: 'The last message must be from the user' }
  return { ok: true, messages: msgs }
}

export function sanitizeContext(raw) {
  if (raw == null) return { ok: true, json: '{}' }
  if (typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'context must be an object' }
  const json = JSON.stringify(raw)
  if (json.length > LIMITS.maxContextChars) return { ok: false, error: 'context too large' }
  return { ok: true, json }
}

// ---------- tools ----------

export const APP_ACTIONS = ['pay_circle', 'send_token']

export const TOOLS = [
  {
    name: 'coin_price',
    description:
      'Live CoinGecko market data in US dollars for up to 5 coins: price, 24h change, 24h high and low, market cap and rank. Use for ANY coin price or market question.',
    parameters: {
      type: 'object',
      properties: {
        coins: {
          type: 'array',
          items: { type: 'string' },
          description: 'Coin names, symbols or CoinGecko ids, e.g. ["bitcoin", "SOL", "pepe"]',
        },
      },
      required: ['coins'],
    },
  },
  {
    name: 'coin_search',
    description:
      'Search CoinGecko for coins matching a name or symbol. Use when the user asks which coin a name refers to.',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Name or symbol' } },
      required: ['query'],
    },
  },
  {
    name: 'trending_coins',
    description: 'The coins trending on CoinGecko right now (most searched in the last 24 hours).',
    parameters: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'price_history',
    description:
      'How a coin did over the last N days on CoinGecko (start and end price, change, high, low). Use for "how did X do this week/month".',
    parameters: {
      type: 'object',
      properties: {
        coin: { type: 'string', description: 'Coin name, symbol or CoinGecko id' },
        days: { type: 'number', description: 'Number of days, 1 to 90. A week is 7.' },
      },
      required: ['coin'],
    },
  },
  {
    name: 'pay_circle',
    description:
      "Start paying the user's share of one of their savings Circles. The app opens a confirm screen; the user approves in their wallet. Only call when the user clearly asks to pay or contribute.",
    parameters: {
      type: 'object',
      properties: {
        circle: { type: 'string', description: 'Circle name, if the user named one' },
        token: { type: 'string', description: 'Token to pay with, e.g. USDC, USDT, SOL, cbBTC, whETH' },
      },
      required: [],
    },
  },
  {
    name: 'send_token',
    description:
      "Start sending tokens to one of the user's contacts. The app opens a confirm screen; the user approves in their wallet. Only call when the user clearly asks to send money.",
    parameters: {
      type: 'object',
      properties: {
        amount: { type: 'number', description: 'Amount of the token to send' },
        token: { type: 'string', description: 'Token symbol, e.g. USDC, SOL' },
        to: { type: 'string', description: 'Contact name' },
      },
      required: ['amount', 'token', 'to'],
    },
  },
]

const KNOWN_IDS = {
  sol: 'solana',
  solana: 'solana',
  btc: 'bitcoin',
  bitcoin: 'bitcoin',
  eth: 'ethereum',
  ethereum: 'ethereum',
  ether: 'ethereum',
  usdc: 'usd-coin',
  usdt: 'tether',
  tether: 'tether',
  skr: 'seeker',
  seeker: 'seeker',
  ltc: 'litecoin',
  litecoin: 'litecoin',
  bonk: 'bonk',
  jup: 'jupiter-exchange-solana',
  jupiter: 'jupiter-exchange-solana',
  cbbtc: 'coinbase-wrapped-btc',
  wheth: 'ethereum-wormhole',
}

function asArgs(a) {
  if (typeof a === 'string') {
    try {
      return JSON.parse(a) ?? {}
    } catch {
      return {}
    }
  }
  return a && typeof a === 'object' ? a : {}
}

/** Normalises tool calls from the shapes Workers AI models return (flat, OpenAI-style, or JSON text). */
export function extractToolCalls(result) {
  const out = []
  const push = (name, args) => {
    if (typeof name === 'string' && name) out.push({ name, args: asArgs(args) })
  }
  const list = result?.tool_calls ?? result?.choices?.[0]?.message?.tool_calls
  if (Array.isArray(list)) {
    for (const c of list) push(c?.name ?? c?.function?.name, c?.arguments ?? c?.function?.arguments)
  }
  if (!out.length && typeof result?.response === 'string') {
    // Llama sometimes writes the call as text: {"name": "coin_price", "parameters": {...}}
    const t = result.response
      .trim()
      .replace(/^```(?:json)?|```$/g, '')
      .trim()
    if (t.startsWith('{') || t.startsWith('[')) {
      try {
        const parsed = JSON.parse(t)
        for (const c of Array.isArray(parsed) ? parsed : [parsed])
          push(c?.name ?? c?.function?.name, c?.parameters ?? c?.arguments ?? c?.function?.arguments)
      } catch {}
    }
  }
  const known = new Set(TOOLS.map((t) => t.name))
  return out.filter((c) => known.has(c.name))
}

const SYMBOL_RE = /^[A-Za-z0-9$.]{1,15}$/

/** Validates an app action from the model. Returns a safe action object, or null. */
export function toAppAction(call) {
  const a = call.args
  if (call.name === 'pay_circle') {
    const action = { type: 'pay_circle' }
    if (typeof a.circle === 'string' && a.circle.trim()) action.circle = a.circle.trim().slice(0, 60)
    if (typeof a.token === 'string' && SYMBOL_RE.test(a.token.trim())) action.token = a.token.trim().replace(/^\$/, '')
    return action
  }
  if (call.name === 'send_token') {
    const amount = typeof a.amount === 'string' ? Number(a.amount) : a.amount
    const token = typeof a.token === 'string' ? a.token.trim().replace(/^\$/, '') : ''
    const to = typeof a.to === 'string' ? a.to.trim().slice(0, 60) : ''
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1e9 || !SYMBOL_RE.test(token) || !to) return null
    return { type: 'send', amount, token, to }
  }
  return null
}

function round(n, digits = 2) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return null
  const d = Math.abs(n) >= 1 ? digits : 8
  return Number(n.toFixed(d))
}

/** Runs CoinGecko tools through `cg(pathWithQuery)` -> parsed JSON (the proxy's own allowlist + cache). */
export function createCoinTools(cg) {
  async function search(query) {
    const res = await cg(`/search?query=${encodeURIComponent(String(query).slice(0, 60))}`)
    return Array.isArray(res?.coins) ? res.coins : []
  }
  async function resolve(input) {
    const q = String(input ?? '')
      .trim()
      .toLowerCase()
      .replace(/^\$/, '')
    if (!q) return null
    if (KNOWN_IDS[q]) return KNOWN_IDS[q]
    const coins = await search(q)
    const exact = coins.filter((c) => c.symbol?.toLowerCase() === q || c.name?.toLowerCase() === q || c.id === q)
    const pool = exact.length ? exact : coins
    const best = [...pool].sort((x, y) => (x.market_cap_rank ?? 1e9) - (y.market_cap_rank ?? 1e9))[0]
    return best?.id ?? null
  }
  return {
    async coin_price(args) {
      const wanted = (Array.isArray(args.coins) ? args.coins : [args.coins ?? args.coin]).filter(Boolean).slice(0, 5)
      const ids = [...new Set((await Promise.all(wanted.map(resolve))).filter(Boolean))]
      if (!ids.length) return { error: 'No matching coin on CoinGecko' }
      const rows = await cg(`/coins/markets?vs_currency=usd&ids=${ids.join(',')}&price_change_percentage=24h,7d`)
      const coins = (Array.isArray(rows) ? rows : []).map((r) => ({
        id: r.id,
        symbol: String(r.symbol ?? '').toUpperCase(),
        name: r.name,
        priceUsd: round(r.current_price),
        change24hPct: round(r.price_change_percentage_24h),
        change7dPct: round(r.price_change_percentage_7d_in_currency),
        high24hUsd: round(r.high_24h),
        low24hUsd: round(r.low_24h),
        marketCapUsd: r.market_cap ?? null,
        rank: r.market_cap_rank ?? null,
      }))
      return { coins }
    },
    async coin_search(args) {
      const coins = (await search(args.query ?? '')).slice(0, 5).map((c) => ({
        id: c.id,
        name: c.name,
        symbol: String(c.symbol ?? '').toUpperCase(),
        rank: c.market_cap_rank ?? null,
      }))
      return { coins }
    },
    async trending_coins() {
      const res = await cg('/search/trending')
      const coins = (res?.coins ?? []).slice(0, 7).map(({ item }) => ({
        id: item?.id,
        name: item?.name,
        symbol: String(item?.symbol ?? '').toUpperCase(),
        rank: item?.market_cap_rank ?? null,
        priceUsd: round(item?.data?.price),
        change24hPct: round(item?.data?.price_change_percentage_24h?.usd),
      }))
      return { coins }
    },
    async price_history(args) {
      const id = await resolve(args.coin)
      if (!id) return { error: 'No matching coin on CoinGecko' }
      const days = Math.min(90, Math.max(1, Math.round(Number(args.days) || 7)))
      const res = await cg(`/coins/${id}/market_chart?vs_currency=usd&days=${days}`)
      const prices = (res?.prices ?? []).map((p) => p[1]).filter((v) => typeof v === 'number')
      if (prices.length < 2) return { error: 'No price history' }
      const start = prices[0]
      const end = prices[prices.length - 1]
      return {
        id,
        days,
        startUsd: round(start),
        endUsd: round(end),
        changePct: round(((end - start) / start) * 100),
        highUsd: round(Math.max(...prices)),
        lowUsd: round(Math.min(...prices)),
      }
    },
  }
}

// ---------- prompt ----------

export function systemPrompt(contextJson, now = new Date()) {
  return [
    'You are Orbit, the voice assistant inside a Solana mobile app for dollar savings Circles (members each pay a fixed US dollar share every round and one member collects the payout) and simple token payments.',
    'Replies are shown in a chat and read aloud: answer in 1 to 3 short plain sentences. No markdown, no lists, no emoji, no JSON.',
    'All money is in US dollars. Never invent prices or market data: for any coin price, market cap, 24h high/low, trend or "how did X do" question call a CoinGecko tool (coin_price, price_history, trending_coins, coin_search). You can look up ANY coin CoinGecko lists, not only the tokens the app can pay with.',
    "APP CONTEXT below is everything Orbit knows about this user right now: their name (call them by it), wallet balances, every Circle (type, share, payout, schedule, members by name, who has paid this round, how much the user has put in), prediction rounds, price alerts and settings. Answer questions about the app and the user's money only from it, and never say you lack access to something that is in it. If the wallet is not connected, say so and ask them to connect it on the Home tab.",
    'In a Circle every member pays the same dollar share each round and one member collects the total payout; the order is the members list. Prediction rounds: members stake USDC on a SOL or BTC price and the closest guess wins the whole prize.',
    'To pay a Circle call pay_circle. To send tokens to a contact call send_token. These only open a confirm screen; the user approves in their wallet. Never say a payment is done.',
    'Orbit runs on Solana mainnet. Payable tokens: USDC, USDT, SOL, cbBTC, whETH. Be factual, no investment advice.',
    `Today is ${now.toISOString().slice(0, 10)} (UTC).`,
    `APP CONTEXT: ${contextJson}`,
  ].join('\n')
}

export function cleanReply(text) {
  return String(text ?? '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/[*_#`>]+/g, '')
    .replace(/\s+\n/g, '\n')
    .trim()
    .slice(0, 900)
}

function looksLikeJson(text) {
  const t = String(text ?? '').trim()
  return t.startsWith('{') || t.startsWith('[')
}

function defaultActionReply(action) {
  if (action.type === 'send')
    return `Okay, sending ${action.amount} ${action.token} to ${action.to}. Please check and confirm on screen.`
  return `Okay, let's pay your Circle${action.circle ? ` ${action.circle}` : ''}${action.token ? ` in ${action.token}` : ''}. Please check and confirm on screen.`
}

/** Plain-words fallback when the model fails to write the second turn. */
export function summarizeResults(results) {
  const parts = []
  for (const r of results) {
    if (r.name === 'coin_price')
      for (const c of r.result.coins ?? [])
        parts.push(
          `${c.name} is $${c.priceUsd}${typeof c.change24hPct === 'number' ? `, ${c.change24hPct >= 0 ? 'up' : 'down'} ${Math.abs(c.change24hPct)}% in 24 hours` : ''}.`,
        )
    if (r.name === 'trending_coins')
      parts.push(`Trending on CoinGecko: ${(r.result.coins ?? []).map((c) => c.name).join(', ')}.`)
    if (r.name === 'price_history' && !r.result.error)
      parts.push(
        `Over ${r.result.days} days it went from $${r.result.startUsd} to $${r.result.endUsd} (${r.result.changePct}%).`,
      )
  }
  return parts.join(' ') || 'Sorry, I could not get that from CoinGecko right now.'
}

/**
 * One chat turn. `ai` is env.AI; `cg` fetches CoinGecko paths through the proxy.
 * At most two model calls: one that may request tools, one that writes the answer.
 */
export async function chatTurn({ ai, cg, messages, contextJson, now = new Date() }) {
  const base = [{ role: 'system', content: systemPrompt(contextJson, now) }, ...messages]
  const first = await ai.run(CHAT_MODEL, { messages: base, tools: TOOLS, max_tokens: 400, temperature: 0.3 })
  const calls = extractToolCalls(first).slice(0, LIMITS.maxToolCalls)

  const appCall = calls.find((c) => APP_ACTIONS.includes(c.name))
  if (appCall) {
    const action = toAppAction(appCall)
    if (!action)
      return {
        reply: 'I need the amount, the token and who to send it to.',
        action: null,
        usedCoinGecko: false,
        coins: [],
      }
    const text = looksLikeJson(first?.response) ? '' : cleanReply(first?.response)
    return { reply: text || defaultActionReply(action), action, usedCoinGecko: false, coins: [] }
  }

  const coinCalls = calls.filter((c) => !APP_ACTIONS.includes(c.name))
  if (!coinCalls.length) {
    const text = looksLikeJson(first?.response) ? '' : cleanReply(first?.response)
    return {
      reply: text || "Sorry, I didn't catch that. Ask me about prices, your wallet or your Circles.",
      action: null,
      usedCoinGecko: false,
      coins: [],
    }
  }

  const tools = createCoinTools(cg)
  const results = await Promise.all(
    coinCalls.map(async (c) => {
      try {
        return { name: c.name, args: c.args, result: await tools[c.name](c.args) }
      } catch (e) {
        return { name: c.name, args: c.args, result: { error: e instanceof Error ? e.message : 'CoinGecko error' } }
      }
    }),
  )
  const coins = results.flatMap((r) => (Array.isArray(r.result?.coins) ? r.result.coins : [])).slice(0, 10)
  let reply = ''
  try {
    const second = await ai.run(CHAT_MODEL, {
      messages: [
        ...base,
        {
          role: 'system',
          content: `CoinGecko results fetched just now (US dollars): ${JSON.stringify(results).slice(0, 4000)}\nAnswer the user's last message with these numbers in 1 to 3 short plain sentences. Round prices sensibly. Do not output JSON.`,
        },
      ],
      max_tokens: 300,
      temperature: 0.3,
    })
    reply = looksLikeJson(second?.response) ? '' : cleanReply(second?.response)
  } catch {}
  return { reply: reply || summarizeResults(results), action: null, usedCoinGecko: true, coins }
}

/** Accepts the shapes the AI binding can return for TTS and turns them into an audio Response body. */
export async function ttsAudio(ai, text, voice) {
  const out = await ai.run(TTS_MODEL, { text, speaker: voice }, { returnRawResponse: true })
  if (out instanceof Response) {
    if (!out.ok) throw new Error(`TTS failed (${out.status})`)
    return { body: out.body, type: out.headers.get('content-type') || 'audio/mpeg' }
  }
  if (out && typeof out.getReader === 'function') return { body: out, type: 'audio/mpeg' }
  if (out && typeof out.audio === 'string') {
    const bin = Uint8Array.from(atob(out.audio), (ch) => ch.charCodeAt(0))
    return { body: bin, type: 'audio/mpeg' }
  }
  if (out instanceof Uint8Array || out instanceof ArrayBuffer) return { body: out, type: 'audio/mpeg' }
  throw new Error('TTS returned no audio')
}
