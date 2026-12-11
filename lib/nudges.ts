/**
 * Smart nudges (pure, unit-tested): an on-device copy generator plus the rules for when a nudge
 * may be scheduled. No server and no AI service: every message is assembled here from varied
 * templates, random openers and emojis, and live numbers (CoinGecko 24h changes, the user's own
 * Circles and prediction rounds). Rules:
 *  - at most MAX_PER_DAY nudges per local day, at a random time, never in quiet hours (22:00-08:00)
 *  - a template is not reused while it is among the last TEMPLATE_MEMORY sent
 *  - generic nudges (predictions invite, start a Circle, come back) are skipped on a day the app
 *    was opened; a big market move (|24h| >= BIG_MOVE_PCT) is still allowed within the daily cap
 *  - Circle and streak nudges only come from real local data
 */

export type NudgeCategory = 'market' | 'predict' | 'circle-invite' | 'circle-update' | 'streak' | 'comeback'

export const MAX_PER_DAY = 2
export const QUIET_START_HOUR = 22
export const QUIET_END_HOUR = 8
export const BIG_MOVE_PCT = 3
export const TEMPLATE_MEMORY = 10
/** The planner runs from the background task but works at most this often. */
export const PLAN_EVERY_MS = 3 * 3_600_000
/** A nudge is scheduled between these delays from now (inside allowed hours). */
export const MIN_DELAY_MS = 20 * 60_000
export const MAX_DELAY_MS = 3 * 3_600_000
/** The same coin's big move is not nudged twice within this time. */
export const SAME_COIN_GAP_MS = 12 * 3_600_000
/** Come-back nudges need this long since the last open. */
export const AWAY_MS = 2 * 86_400_000

const GENERIC: ReadonlySet<NudgeCategory> = new Set(['predict', 'circle-invite', 'comeback'])
export const isGeneric = (c: NudgeCategory) => GENERIC.has(c)

export interface CoinMove {
  id: string
  symbol: string
  name: string
  price: number | null
  change24h: number | null
}

export interface CircleEventInfo {
  circleId: string
  circleName: string
  kind: 'pay' | 'collect'
  /** whole days until it happens (0 = today) */
  days: number
  amountUsd: number
}

export interface NudgeInput {
  now: number
  coins: CoinMove[]
  /** Circles on this phone (for the predictions invite target). */
  circles: { id: string; name: string }[]
  nextEvent: CircleEventInfo | null
  /** An open prediction round in one of the user's Circles. */
  openRound: { circleId: string; circleName: string; asset: string } | null
  /** Correct calls in a row from settled rounds the user entered (0 when none). */
  streak: { count: number; circleId: string } | null
  lastOpenedAt: number | null
}

export interface SentNudge {
  at: number
  cat: NudgeCategory
  tpl: string
  /** e.g. the coin id of a market move */
  key?: string
  /** notification id while it is still pending */
  id?: string
}

export interface Nudge {
  cat: NudgeCategory
  tpl: string
  key?: string
  title: string
  body: string
  /** teza8:// path, e.g. coin/solana */
  path: string
}

export type Rand = () => number

const pick = <T>(arr: readonly T[], rand: Rand): T => arr[Math.min(arr.length - 1, Math.floor(rand() * arr.length))]

/** Local calendar day key, e.g. "2026-12-11". */
export function dayKey(t: number): string {
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export const sameDay = (a: number, b: number) => dayKey(a) === dayKey(b)

/** True between 22:00 and 08:00 local time. */
export function inQuietHours(t: number): boolean {
  const h = new Date(t).getHours()
  return h >= QUIET_START_HOUR || h < QUIET_END_HOUR
}

/** Local time `hour:minute` on the day of `t`. */
function at(t: number, hour: number, minute = 0, dayOffset = 0): number {
  const d = new Date(t)
  d.setDate(d.getDate() + dayOffset)
  d.setHours(hour, minute, 0, 0)
  return d.getTime()
}

/**
 * A random fire time between now+MIN_DELAY and now+MAX_DELAY, kept inside 08:05-21:55. Late at
 * night it moves to a random time the next morning (08:00-11:00). Never returns a quiet-hours time.
 */
export function randomFireTime(now: number, rand: Rand): number {
  const open = at(now, QUIET_END_HOUR, 5)
  const close = at(now, QUIET_START_HOUR - 1, 55)
  let start = Math.max(now + MIN_DELAY_MS, open)
  let end = Math.min(now + MAX_DELAY_MS, close)
  // before 08:00: somewhere in the first three hours of the day
  if (now < open) end = Math.min(Math.max(end, open + 3 * 3_600_000), close)
  if (start >= end) {
    // too late today: tomorrow morning
    start = at(now, QUIET_END_HOUR, 5, 1)
    end = at(now, 11, 0, 1)
  }
  return Math.floor((start + rand() * (end - start)) / 60_000) * 60_000
}

/** Nudges sent or pending on the local day of `t`. */
export function countOnDay(history: SentNudge[], t: number): number {
  const k = dayKey(t)
  return history.filter((h) => dayKey(h.at) === k).length
}

export function canSendOn(history: SentNudge[], t: number): boolean {
  return !inQuietHours(t) && countOnDay(history, t) < MAX_PER_DAY
}

/** True when the planner should run again (it runs at most every PLAN_EVERY_MS). */
export function shouldPlan(now: number, lastPlannedAt: number | null): boolean {
  return lastPlannedAt == null || now - lastPlannedAt >= PLAN_EVERY_MS || now < lastPlannedAt
}

/** Template ids used by the last TEMPLATE_MEMORY nudges (not to be reused). */
export function recentTemplates(history: SentNudge[]): Set<string> {
  return new Set(
    [...history]
      .sort((a, b) => a.at - b.at)
      .slice(-TEMPLATE_MEMORY)
      .map((h) => h.tpl),
  )
}

/** Keeps the history short (last 30). */
export function trimHistory(history: SentNudge[]): SentNudge[] {
  return [...history].sort((a, b) => a.at - b.at).slice(-30)
}

// ---------- copy ----------

const pct = (n: number) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(1)}%`
const absPct = (n: number) => `${Math.abs(n).toFixed(1)}%`
function money(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return ''
  if (n >= 1000) return `$${Math.round(n).toLocaleString('en-US')}`
  if (n >= 1) return `$${n.toFixed(2)}`
  if (n >= 0.01) return `$${n.toFixed(4)}`
  return `$${n.toPrecision(3)}`
}

type Ctx = Record<string, string | number>
type Tpl = { id: string; body: (c: Ctx) => string }

const T = (id: string, body: (c: Ctx) => string): Tpl => ({ id, body })

const OPENERS: Record<NudgeCategory, readonly string[]> = {
  market: ['Market alert 📈', 'Whoa, look at this 👀', 'Big move 🚨', 'Chart check ⚡', 'Psst… 👀', 'Teza8 here 🤖'],
  predict: ['Feeling lucky? 🎯', 'Prediction time ⏱️', 'Call it 🔮', 'Up or down? 🤔', 'Game on 🎮', 'Teza8 here 🤖'],
  'circle-invite': ['Better together 🫂', 'Squad goals 💪', 'Teza8 here 👋', 'Idea time 💡', 'Psst… 💸', 'Hey you 😄'],
  'circle-update': [
    'Circle update 🔔',
    'Heads up 📅',
    'Your Circle 🫂',
    'Reminder ✨',
    'Teza8 here 👋',
    'Quick one ⚡',
  ],
  streak: ['On fire 🔥', 'Streak alert 🏆', 'Look at you 😎', 'Hot hand 🔥', 'Legend status 👑', 'Teza8 here 🤖'],
  comeback: ['Miss us? 👋', 'Long time! 😄', 'Welcome back soon 🌟', 'Hey stranger 👀', 'Teza8 here 🤖', 'Psst… 👀'],
}

const TEMPLATES: Record<NudgeCategory, readonly Tpl[]> = {
  market: [
    T(
      'm1',
      (c) =>
        `${c.up ? '🚀' : '🩸'} ${c.sym} just ${c.up ? 'ripped' : 'dropped'} ${c.pct} to ${c.price}! Bulls or bears next? Make your call 👀`,
    ),
    T(
      'm2',
      (c) =>
        `${c.name} is ${c.up ? 'up' : 'down'} ${c.abs} in 24h ${c.up ? '📈' : '📉'} Now ${c.price}. Peek at the chart?`,
    ),
    T(
      'm3',
      (c) =>
        `${c.up ? 'Green candles everywhere 🟢' : 'Red day alert 🔴'} ${c.sym} ${c.pct} today. Still holding strong? 💪`,
    ),
    T('m4', (c) => `${c.sym} at ${c.price} (${c.pct}) ${c.up ? '🔥' : '🧊'} Big days make great prediction rounds 🎯`),
    T('m5', (c) => `Did you see ${c.sym}? ${c.pct} in a day ${c.up ? '😮📈' : '😬📉'} Tap for the live chart.`),
    T(
      'm6',
      (c) =>
        `${c.up ? '🌕' : '🌧️'} ${c.name} moved ${c.abs} since yesterday. ${c.up ? 'Moon mission?' : 'Dip or trap?'} You decide 👀`,
    ),
    T('m7', (c) => `Your watchlist is spicy today 🌶️ ${c.sym} ${c.pct}, sitting at ${c.price}.`),
    T(
      'm8',
      (c) =>
        `${c.sym} ${c.up ? 'woke up and chose violence' : 'took the stairs down'} ${c.up ? '⚡' : '🪜'} ${c.pct} in 24h. Worth a look?`,
    ),
    T('m9', (c) => `Quick pulse check 🩺 ${c.name}: ${c.price}, ${c.pct} today. Live chart is one tap away.`),
  ],
  predict: [
    T('p1', (c) => `⏱️ A live Up/Down round is open in ${c.circle}. Feeling lucky? 🎯`),
    T('p2', (c) => `${c.asset} up or down in the next round? Your friends in ${c.circle} are already calling it 👀`),
    T('p3', () => `🔮 Think you can read the market? Start an Up/Down round with your Circle and prove it 😏`),
    T('p4', (c) => `🎯 Bulls or bears? Make your ${c.asset} call and see who in ${c.circle} gets it right.`),
    T('p5', () => `Charts are moving 📊 Perfect time for a quick prediction round with your squad ⚡`),
    T('p6', (c) => `Bragging rights are on the table 🏆 One ${c.asset} call, one round, ${c.circle}. You in?`),
    T('p7', () => `🤔 Up or down? Trust your gut and open a prediction round. Winner takes the pot 💰`),
    T('p8', (c) => `🎲 ${c.asset} is twitchy today. Fancy a round of Up or Down in ${c.circle}?`),
  ],
  'circle-invite': [
    T('c1', () => `🫂 Saving hits different with friends. Start a Circle and drag your squad in 😄`),
    T(
      'c2',
      () => `💸 Everyone chips in, one person collects, then the next. Start a savings Circle in under a minute ⏱️`,
    ),
    T('c3', () => `Your group chat talks about saving 🗣️ A Teza8 Circle actually does it. Set one up? ✨`),
    T('c4', () => `🎁 Big purchase coming? Pool it with friends in a Circle, paid in USDC on Solana ⚡`),
    T('c5', () => `👯 Two friends + one Circle = savings on autopilot. Invite your crew 🚀`),
    T('c6', () => `💡 Pro tip: Circles are better with the people you trust. Who's your first invite? 😄`),
    T('c7', () => `🏦 No bank, no paperwork, just your squad saving together. Start a Circle today 🫶`),
    T('c8', () => `🔁 Take turns, stack wins. Start a Circle and share the invite link with one tap 📲`),
  ],
  'circle-update': [
    T(
      'u1',
      (c) =>
        `${c.kind === 'collect' ? '💰' : '📅'} ${c.circle}: ${c.what} ${c.when}. ${c.kind === 'collect' ? 'Your turn is coming 🎉' : 'Stay on streak 💪'}`,
    ),
    T('u2', (c) => `Heads up! ${c.what} in ${c.circle} ${c.when} ${c.kind === 'collect' ? '🥳' : '⏰'}`),
    T('u3', (c) => `🫂 ${c.circle} is counting on you: ${c.what} ${c.when}. Tap to see who's paid 👀`),
    T(
      'u4',
      (c) => `${c.kind === 'collect' ? '🤑 Payday alert' : '🔔 Friendly nudge'}: ${c.what} in ${c.circle} ${c.when}.`,
    ),
    T('u5', (c) => `✨ ${c.circle} update: ${c.what} ${c.when}. Pay in USDC, USDT, SOL, BTC or ETH 💸`),
    T(
      'u6',
      (c) =>
        `${c.kind === 'collect' ? '🎉 Guess whose round it is?' : '👋 Quick one'} ${c.circle}: ${c.what} ${c.when}.`,
    ),
    T('u7', (c) => `📆 Mark it: ${c.what} in ${c.circle} ${c.when}. Teza8 has the details ready 😉`),
    T('u8', (c) => `${c.kind === 'collect' ? '🏆' : '⏳'} ${c.what} ${c.when} in ${c.circle}. Tap to check the pot 👀`),
  ],
  streak: [
    T('s1', (c) => `🔥 ${c.n} correct calls in a row! Don't break the streak now 😤`),
    T('s2', (c) => `🏆 ${c.n}-call winning streak! The market fears you 😎 Go again?`),
    T('s3', (c) => `😮 ${c.n} right in a row. Are you secretly a trading bot? 🤖 Prove it once more 🎯`),
    T('s4', (c) => `👑 Streak: ${c.n}. Your Circle wants a rematch. Open a new round? ⚡`),
    T('s5', (c) => `Hot hand alert 🔥 ${c.n} straight wins. One more for the legend 📜`),
    T('s6', (c) => `🎯 ${c.n}/${c.n} recently. Keep the streak alive with another Up or Down call 💪`),
    T('s7', (c) => `🧠 Big brain moves: ${c.n} correct calls in a row. What's your next one? 🔮`),
    T('s8', (c) => `${c.n} wins on the bounce 🥳 The streak is yours to lose 😤`),
  ],
  comeback: [
    T('b1', (c) => `👋 Miss us? ${c.name} moved ${c.abs} while you were away ${c.up ? '📈' : '📉'}`),
    T('b2', (c) => `🌟 It's been a minute! ${c.sym} is ${c.price} now (${c.pct} today). Catch up?`),
    T('b3', (c) => `😄 Your markets kept moving without you: ${c.sym} ${c.pct}. Come take a look 👀`),
    T('b4', () => `👀 Your Circles, your prices, your predictions. All waiting for you in Teza8 ✨`),
    T('b5', (c) => `🛰️ Teza8 checking in: ${c.name} at ${c.price}. Anything you want to ask me? 🤖`),
    T('b6', (c) => `🍿 Missed the show? ${c.sym} went ${c.pct} in 24h. The live chart has the replay 📊`),
    T('b7', () => `👋 Hey stranger! Ask me anything about coins or your Circles. I'm all ears 🎙️`),
    T('b8', (c) => `${c.up ? '📈' : '📉'} ${c.sym} ${c.pct} today. Thought you'd want to know 😉`),
  ],
}

/** Number of templates per category (for tests and docs). */
export const templateCount = (cat: NudgeCategory) => TEMPLATES[cat].length

function whenText(days: number): string {
  return days <= 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`
}

/** The coin with the biggest absolute 24h move (with a price), or null. */
export function biggestMove(coins: CoinMove[]): CoinMove | null {
  const ok = coins.filter((c) => c.change24h != null && Number.isFinite(c.change24h))
  if (!ok.length) return null
  return ok.reduce((a, b) => (Math.abs(b.change24h!) > Math.abs(a.change24h!) ? b : a))
}

function coinCtx(c: CoinMove): Ctx {
  const ch = c.change24h ?? 0
  return {
    sym: c.symbol.toUpperCase(),
    name: c.name,
    pct: pct(ch),
    abs: absPct(ch),
    price: money(c.price) || 'a new level',
    up: ch >= 0 ? 1 : 0,
  }
}

/**
 * Categories that have real data behind them for a nudge firing at `fireAt`, best first.
 * A big market move comes first; generic ones drop out on a day the app was opened.
 */
export function eligibleCategories(
  input: NudgeInput,
  history: SentNudge[],
  fireAt: number,
): { cat: NudgeCategory; ctx: Ctx; key?: string; path: string }[] {
  const out: { cat: NudgeCategory; ctx: Ctx; key?: string; path: string }[] = []
  const openedThatDay = input.lastOpenedAt != null && sameDay(input.lastOpenedAt, fireAt)
  const recentCoin = (id: string) =>
    history.some((h) => h.cat === 'market' && h.key === id && input.now - h.at < SAME_COIN_GAP_MS)

  const movers = input.coins
    .filter((c) => c.change24h != null && Math.abs(c.change24h) >= BIG_MOVE_PCT && !recentCoin(c.id))
    .sort((a, b) => Math.abs(b.change24h!) - Math.abs(a.change24h!))
  if (movers[0]) out.push({ cat: 'market', ctx: coinCtx(movers[0]), key: movers[0].id, path: `coin/${movers[0].id}` })

  if (input.nextEvent && input.nextEvent.days <= 3) {
    const e = input.nextEvent
    const what = e.kind === 'collect' ? `you collect the pot` : `your ${money(e.amountUsd)} share is due`
    out.push({
      cat: 'circle-update',
      ctx: { circle: e.circleName, kind: e.kind, what, when: whenText(e.days) },
      key: e.circleId,
      path: `circle/${e.circleId}`,
    })
  }
  if (input.streak && input.streak.count >= 2)
    out.push({ cat: 'streak', ctx: { n: input.streak.count }, path: `circle/${input.streak.circleId}` })

  if (!openedThatDay) {
    const away = input.lastOpenedAt != null && input.now - input.lastOpenedAt >= AWAY_MS
    const mover = biggestMove(input.coins)
    if (away && mover) out.push({ cat: 'comeback', ctx: coinCtx(mover), key: mover.id, path: `coin/${mover.id}` })
    if (input.openRound)
      out.push({
        cat: 'predict',
        ctx: { circle: input.openRound.circleName, asset: input.openRound.asset.toUpperCase() },
        key: input.openRound.circleId,
        path: `circle/${input.openRound.circleId}`,
      })
    else if (input.circles.length) {
      const c = input.circles[0]
      const sol = input.coins.find((x) => x.id === 'solana')
      out.push({
        cat: 'predict',
        ctx: { circle: c.name, asset: sol && Math.abs(sol.change24h ?? 0) >= 1 ? 'SOL' : 'BTC' },
        key: c.id,
        path: `circle/${c.id}`,
      })
    }
    out.push({ cat: 'circle-invite', ctx: {}, path: input.circles.length ? 'circles' : 'circle/new' })
  }
  return out
}

/** Templates of a category whose copy needs a Circle (falls back to Circle-free ones when none). */
const NEEDS_CIRCLE = new Set(['p1', 'p2', 'p4', 'p6', 'p8'])

/**
 * Builds one nudge for `fireAt`: the first eligible category (big moves first), or a random pick
 * among the rest, with a template not used in the last TEMPLATE_MEMORY nudges, a random opener as
 * the title and live numbers in the body. Null when nothing is eligible.
 */
export function generateNudge(input: NudgeInput, history: SentNudge[], fireAt: number, rand: Rand): Nudge | null {
  const options = eligibleCategories(input, history, fireAt)
  if (!options.length) return null
  // a big market move wins; otherwise personal (Circle, streak) before generic, with some randomness
  const personal = options.filter((o) => o.cat === 'circle-update' || o.cat === 'streak')
  const choice =
    options[0].cat === 'market'
      ? options[0]
      : personal.length && rand() < 0.7
        ? pick(personal, rand)
        : pick(options, rand)
  const used = recentTemplates(history)
  let pool = TEMPLATES[choice.cat].filter((t) => !used.has(t.id))
  if (choice.cat === 'predict' && !input.openRound) {
    // without an open round, only invite-style copy (p1 claims a round is open)
    pool = pool.filter((t) => t.id !== 'p1' && t.id !== 'p2')
  }
  if (choice.cat === 'predict' && !input.circles.length) pool = pool.filter((t) => !NEEDS_CIRCLE.has(t.id))
  if (!pool.length) pool = [...TEMPLATES[choice.cat]]
  const tpl = pick(pool, rand)
  return {
    cat: choice.cat,
    tpl: tpl.id,
    key: choice.key,
    title: pick(OPENERS[choice.cat], rand),
    body: tpl.body(choice.ctx),
    path: choice.path,
  }
}

/**
 * Current streak of correct calls: consecutive most recent settled, paid rounds the user entered
 * that list them as a winner. Refunded rounds are skipped; rounds without the user are ignored.
 */
export function correctStreak(
  rounds: {
    end: number
    entries: { player: string }[]
    settled: { kind: 'paid' | 'refund'; winners: string[] } | null
  }[],
  me: string,
): number {
  const mine = rounds
    .filter((r) => r.settled && r.settled.kind === 'paid' && r.entries.some((e) => e.player === me))
    .sort((a, b) => b.end - a.end)
  let n = 0
  for (const r of mine) {
    if (r.settled!.winners.includes(me)) n++
    else break
  }
  return n
}
