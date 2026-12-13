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
 * /api/v3) and app actions (navigate, create_circle, pay_circle, send_token, move_to_teza8,
 * start_prediction, join_prediction). App actions are returned to the phone, which shows a
 * confirm card or its confirm screen first and asks the wallet to sign anything that moves
 * money. Nothing here can move money.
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
  maxBodyBytes: 60_000,
  maxMessages: 20,
  maxMessageChars: 1200,
  maxContextChars: 24000,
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

export const APP_ACTIONS = [
  'pay_circle',
  'send_token',
  'navigate',
  'create_circle',
  'move_to_teza8',
  'start_prediction',
  'join_prediction',
]

/** Screens Ask can open. The app maps each to its route. */
export const SCREENS = [
  'home',
  'discover',
  'circles',
  'circle',
  'new_circle',
  'wallet',
  'ask',
  'settings',
  'profile',
  'convert',
  'prices',
  'activity',
  'receive',
  'send',
  'topup',
  'scan',
  'wallet_backup',
]
export const PRED_DURATIONS = ['5m', '15m', '1h', '2h', '4h', '24h']
export const CHAT_TEMPERATURE = 0.6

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
  {
    name: 'navigate',
    description:
      'Open a screen in the app. Use when the user asks to open, show or go to something (their wallet, Circles, a Circle by name, settings, convert, prices, activity, receive, top up, scan, profile).',
    parameters: {
      type: 'object',
      properties: {
        screen: { type: 'string', enum: SCREENS, description: 'Which screen' },
        circle: { type: 'string', description: 'Circle name, when screen is circle' },
      },
      required: ['screen'],
    },
  },
  {
    name: 'create_circle',
    description:
      'Set up a new savings Circle. The app shows a confirm card first. Only call when the user asks to create or start a Circle.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Circle name' },
        amountUsd: { type: 'number', description: 'Dollar share each member pays per round' },
        frequency: { type: 'string', enum: ['weekly', 'biweekly'], description: 'weekly or every 2 weeks' },
      },
      required: ['name', 'amountUsd'],
    },
  },
  {
    name: 'move_to_teza8',
    description:
      "Move SOL or USDC from the user's Phantom wallet into their Teza8 Wallet. The app shows a confirm card, then Phantom asks the user to approve.",
    parameters: {
      type: 'object',
      properties: {
        amount: { type: 'number', description: 'Amount of the token' },
        token: { type: 'string', enum: ['SOL', 'USDC'] },
      },
      required: ['token'],
    },
  },
  {
    name: 'start_prediction',
    description:
      "Start a price prediction (closest guess takes the pot) in one of the user's Circles. If that Circle already has an open prediction the app joins it instead. The app shows a confirm card first.",
    parameters: {
      type: 'object',
      properties: {
        circle: { type: 'string', description: 'Circle name' },
        asset: { type: 'string', enum: ['btc', 'sol'] },
        duration: { type: 'string', enum: PRED_DURATIONS },
        guessUsd: { type: 'number', description: "The user's price guess in dollars, if they gave one" },
      },
      required: [],
    },
  },
  {
    name: 'join_prediction',
    description: "Join the open prediction in one of the user's Circles. The app shows a confirm card first.",
    parameters: {
      type: 'object',
      properties: {
        circle: { type: 'string', description: 'Circle name' },
        guessUsd: { type: 'number', description: "The user's price guess in dollars, if they gave one" },
      },
      required: [],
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
  const circleName = typeof a.circle === 'string' && a.circle.trim() ? a.circle.trim().slice(0, 60) : null
  const guess = typeof a.guessUsd === 'string' ? Number(a.guessUsd) : a.guessUsd
  const goodGuess = typeof guess === 'number' && Number.isFinite(guess) && guess > 0 && guess < 1e9
  if (call.name === 'navigate') {
    const screen =
      typeof a.screen === 'string'
        ? a.screen
            .trim()
            .toLowerCase()
            .replace(/[\s-]+/g, '_')
        : ''
    if (!SCREENS.includes(screen)) return null
    return circleName && screen === 'circle'
      ? { type: 'navigate', screen, circle: circleName }
      : { type: 'navigate', screen }
  }
  if (call.name === 'create_circle') {
    const name =
      typeof a.name === 'string'
        ? a.name
            .replace(/[\u0000-\u001f<>]/g, '')
            .trim()
            .slice(0, 40)
        : ''
    const amountUsd = typeof a.amountUsd === 'string' ? Number(a.amountUsd.replace(/^\$/, '')) : a.amountUsd
    if (!name || typeof amountUsd !== 'number' || !Number.isFinite(amountUsd) || amountUsd < 0.01 || amountUsd > 1e6)
      return null
    const f = String(a.frequency ?? 'weekly').toLowerCase()
    return {
      type: 'create_circle',
      name,
      amountUsd: Math.round(amountUsd * 100) / 100,
      cadence: /bi|2|two|fortnight/.test(f) ? 'biweekly' : 'weekly',
    }
  }
  if (call.name === 'move_to_teza8') {
    const token = typeof a.token === 'string' ? a.token.trim().replace(/^\$/, '').toUpperCase() : 'SOL'
    if (token !== 'SOL' && token !== 'USDC') return null
    const amount = typeof a.amount === 'string' ? Number(a.amount) : a.amount
    const out = { type: 'move_to_teza8', token }
    if (amount !== undefined && amount !== null) {
      if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0 || amount > 1e9) return null
      return { type: 'move_to_teza8', amount, token }
    }
    return out
  }
  if (call.name === 'start_prediction') {
    const out = { type: 'start_prediction' }
    const asset = String(a.asset ?? '').toLowerCase()
    if (asset === 'btc' || asset === 'bitcoin') out.asset = 'btc'
    else if (asset === 'sol' || asset === 'solana') out.asset = 'sol'
    const d = String(a.duration ?? '')
      .toLowerCase()
      .replace(/\s+/g, '')
    if (PRED_DURATIONS.includes(d)) out.duration = d
    if (circleName) out.circle = circleName
    if (goodGuess) out.guessUsd = guess
    return out
  }
  if (call.name === 'join_prediction') {
    const out = { type: 'join_prediction' }
    if (circleName) out.circle = circleName
    if (goodGuess) out.guessUsd = guess
    return out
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
    'You are Teza8, the assistant inside a Solana app where friends save together in dollar Circles (each member pays the same dollar share every round and one member collects the pot), play price predictions, and send money.',
    'Personality: warm, upbeat and a little playful, like a clever friend who is good with money. Speak naturally and kindly. A light joke is fine when the mood fits. Never stiff, never preachy, never robotic.',
    'You can answer any question, not only crypto: general knowledge, ideas, how-tos, maths, writing help, small talk. Answer it well and briefly. When it is about the app or their money, use APP CONTEXT.',
    'Replies are shown in a chat and may be read aloud: usually 1 to 3 short sentences, more only if they ask for detail. Plain text: no markdown, no lists, no emoji, no JSON.',
    'Money is in US dollars. Never invent prices or market data: for any coin price, market cap, 24h high/low, trend or "how did X do" question call a CoinGecko tool (coin_price, price_history, trending_coins, coin_search). You can look up any coin CoinGecko lists.',
    "APP CONTEXT below is what the app knows right now: the user's name (use it now and then, not every reply), their Phantom wallet and Teza8 Wallet balances, every Circle with members, who has paid and who is behind this round, upcoming dues, payment history, predictions and recent activity. Treat it as true and never say you cannot see something that is in it. If the wallet is not connected, say so and suggest connecting it on Home.",
    'Actions: navigate opens a screen; create_circle sets up a Circle; pay_circle pays a Circle share that is due; send_token sends to a contact; move_to_teza8 moves SOL or USDC from Phantom to the Teza8 Wallet; start_prediction starts a prediction in a Circle (or joins the open one); join_prediction joins the open one. Call an action only when the user clearly wants it. The app always shows a confirm card or screen first and the wallet asks for approval, so never say money has moved; say what will happen and that they can confirm.',
    'Predictions: one open round per Circle, everyone stakes and guesses the price at the end, guesses close halfway, the closest guess takes the whole pot (ties split), a round with only one player returns the stake.',
    'On opinions about coins or markets, give a real view if asked, grounded in the numbers, and add a short friendly reminder that it is not financial advice. Do not lecture.',
    'The app runs on Solana mainnet. Payable tokens: USDC, USDT, SOL, cbBTC, whETH.',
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
  if (action.type === 'navigate') return 'Opening that for you.'
  if (action.type === 'create_circle')
    return `Here is your new Circle, ${action.name}, at $${action.amountUsd.toFixed(2)} ${action.cadence === 'weekly' ? 'a week' : 'every 2 weeks'}. Tap confirm and it is set up.`
  if (action.type === 'move_to_teza8')
    return `Ready to move ${action.amount ? `${action.amount} ` : ''}${action.token} from Phantom to your Teza8 Wallet. Check it and confirm.`
  if (action.type === 'start_prediction') return 'Prediction lined up. Check the details and confirm to stake.'
  if (action.type === 'join_prediction') return 'Let us get you in. Add your guess and confirm to stake.'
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
  const first = await ai.run(CHAT_MODEL, {
    messages: base,
    tools: TOOLS,
    max_tokens: 450,
    temperature: CHAT_TEMPERATURE,
  })
  const calls = extractToolCalls(first).slice(0, LIMITS.maxToolCalls)

  const appCall = calls.find((c) => APP_ACTIONS.includes(c.name))
  if (appCall) {
    const action = toAppAction(appCall)
    if (!action)
      return {
        reply:
          appCall.name === 'send_token'
            ? 'I need the amount, the token and who to send it to.'
            : appCall.name === 'create_circle'
              ? 'Happy to set that up. What should the Circle be called, and how many dollars each round?'
              : 'I could not line that up. Tell me a bit more and I will try again.',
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
      reply: text || 'Hmm, I lost that one. Say it again?',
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
      max_tokens: 350,
      temperature: CHAT_TEMPERATURE,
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
