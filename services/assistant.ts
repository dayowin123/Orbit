import { Intent, matchContact } from '@/lib/intents'
import { ASK_SCREENS, pickCircle } from '@/lib/ai'
import { Circle } from '@/lib/circle/types'
import { currentRound, daysUntil, nextPayout, payersForRound } from '@/lib/circle/rounds'
import { formatUsd, spokenUsd, usd24hChange, usdPrice } from '@/lib/pricing'
import { resolvePayToken, tokensFor } from '@/lib/tokens'
import { CoinGeckoClient, SYMBOL_TO_ID } from './coingecko'
import { loadPortfolio } from './portfolio'
import { AddressBookEntry } from './contacts'

export interface AssistantContext {
  address: string | null
  proxyUrl: string
  circles: Circle[]
  addressBook: AddressBookEntry[]
}

export interface AssistantReply {
  /** Shown on screen. */
  text: string
  /** Spoken aloud (plain words, no symbols). */
  speech: string
  /** Navigation: payments (always behind a confirm card in Ask) or a screen the user asked for. */
  navigate?: { pathname: string; params: Record<string, string> }
  usedCoinGecko?: boolean
}

const say = (text: string, speech = text): AssistantReply => ({ text, speech })

export const HELP_TEXT =
  'Try: "How much is my wallet worth?", "Price of SOL", "When is my circle payout?", "Pay my circle in SOL", or "Send 5 USDC to Sam".'

function findCircle(circles: Circle[], name?: string): Circle[] {
  if (!name) return circles
  const q = name.toLowerCase()
  return circles.filter((c) => c.name.toLowerCase().includes(q))
}

function when(date: Date): string {
  const d = daysUntil(date)
  const day = date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' })
  return d === 0 ? `today, ${day}` : d === 1 ? `tomorrow, ${day}` : `on ${day}, in ${d} days`
}

export async function respond(intent: Intent, ctx: AssistantContext): Promise<AssistantReply> {
  const cg = new CoinGeckoClient(ctx.proxyUrl)
  switch (intent.type) {
    case 'help':
      return say(HELP_TEXT)

    case 'wallet_worth': {
      if (!ctx.address) return say('Connect your wallet first, then ask me again.')
      const pf = await loadPortfolio(ctx.address, ctx.proxyUrl)
      return {
        text: `Your wallet is worth ${formatUsd(pf.totalUsd)}.`,
        speech: `Your wallet is worth about ${spokenUsd(pf.totalUsd)}.`,
        usedCoinGecko: true,
      }
    }

    case 'price': {
      let id = SYMBOL_TO_ID[intent.token]
      let label = intent.token
      if (!id) {
        const found = await cg.resolveCoinId(intent.token)
        if (!found) return say(`I couldn't find a token called ${intent.token}.`)
        id = found.id
        label = found.symbol
      }
      const prices = await cg.simplePrice([id])
      const p = usdPrice(prices, id)
      if (p === null) return say(`I couldn't get a price for ${label} right now.`)
      const ch = usd24hChange(prices, id)
      const trend = ch !== null ? `, ${ch >= 0 ? 'up' : 'down'} ${Math.abs(ch).toFixed(1)}% in 24 hours` : ''
      return {
        text: `${label} is ${formatUsd(p)}${trend}.`,
        speech: `${label} is ${spokenUsd(p)}${trend.replace('%', ' percent')}.`,
        usedCoinGecko: true,
      }
    }

    case 'circle_payout': {
      if (!ctx.address) return say('Connect your wallet so I know which turn is yours.')
      const pool = findCircle(ctx.circles, intent.circle)
      if (!pool.length)
        return say(
          intent.circle ? `I couldn't find a Circle called ${intent.circle}.` : "You're not in any Circles yet.",
        )
      const ev = nextPayout(pool, ctx.address)
      if (!ev) return say('You have no payouts coming up. Your turns in these Circles have already passed.')
      return say(
        `You collect a payout worth ${formatUsd(ev.amountUsd)} from ${ev.circleName} ${when(ev.date)}.`,
        `You collect a payout worth ${spokenUsd(ev.amountUsd)} from ${ev.circleName} ${when(ev.date)}.`,
      )
    }

    case 'pay_circle': {
      if (!ctx.address) return say('Connect your wallet first.')
      const me = ctx.address
      const pool = findCircle(ctx.circles, intent.circle).filter((c) => c.members.includes(me))
      const owed = pool
        .map((c) => ({ c, info: currentRound(c) }))
        .filter(
          ({ c, info }) => c.amountUsd > 0 && info.stage !== 'completed' && payersForRound(c, info.round).includes(me),
        )
        .sort((a, b) => a.info.dueDate.getTime() - b.info.dueDate.getTime())
      if (!pool.length)
        return say(
          intent.circle
            ? `I couldn't find a Circle called ${intent.circle} that you're in.`
            : "You're not in any Circles yet.",
        )
      if (!owed.length)
        return say(
          pool.every((c) => !(c.amountUsd > 0))
            ? 'That Circle has no dollar share set, so there is nothing to pay.'
            : "You collect this round, so there's nothing to pay right now.",
        )
      if (owed.length > 1 && !intent.circle)
        return say(
          `You're in ${owed.length} Circles: ${owed.map((o) => o.c.name).join(', ')}. Say "pay my ${owed[0].c.name} circle".`,
        )
      const { c, info } = owed[0]
      let token = 'USDC'
      if (intent.token) {
        const t = resolvePayToken(intent.token)
        if (!t)
          return say(
            `${intent.token} can't be used for Circles. You can pay with ${tokensFor()
              .map((x) => x.symbol)
              .join(', ')}.`,
          )
        token = t.symbol
      }
      return {
        text: `Paying your ${formatUsd(c.amountUsd)} share of ${c.name} (round ${info.round}) in ${token} at the live CoinGecko price. Please confirm on screen.`,
        speech: `Paying your ${spokenUsd(c.amountUsd)} share of ${c.name} in ${token}. Please confirm on screen.`,
        navigate: {
          pathname: '/confirm',
          params: { kind: 'contribute', circleId: c.id, round: String(info.round), token, speak: '1' },
        },
      }
    }

    case 'send': {
      if (!ctx.address) return say('Connect your wallet first.')
      const tok = resolvePayToken(intent.token)
      if (!tok)
        return say(
          `I can send ${tokensFor()
            .map((x) => x.symbol)
            .join(', ')}.`,
        )
      const matches = matchContact(intent.to, ctx.addressBook)
      const unique = [...new Map(matches.map((m) => [m.address, m])).values()]
      if (!unique.length)
        return say(
          `I couldn't find ${intent.to}. Add their wallet to a Circle with their name, or put their Solana address in the contact's notes.`,
        )
      if (unique.length > 1) return say(`I found ${unique.map((u) => u.name).join(', ')}. Which one did you mean?`)
      const who = unique[0]
      return {
        text: `Ready to send ${intent.amount} ${tok.symbol} to ${who.name}. Check it and tap Send.`,
        speech: `Ready to send ${intent.amount} ${tok.symbol} to ${who.name}. Check it and tap Send.`,
        // Opens the Send sheet filled in; the person checks it and taps Send.
        navigate: {
          pathname: '/send',
          params: {
            to: who.address,
            amount: String(intent.amount),
            token: tok.symbol,
            name: who.name,
          },
        },
      }
    }

    case 'navigate': {
      if (intent.screen === 'circle' && intent.circle) {
        const pick = pickCircle(ctx.circles, ctx.address, intent.circle)
        if ('error' in pick) return say(pick.error)
        return {
          ...say(`Opening ${pick.circle.name}.`),
          navigate: { pathname: `/circle/${pick.circle.id}`, params: {} },
        }
      }
      const path = ASK_SCREENS[intent.screen]
      if (!path) return say("I can't open that one.")
      return { ...say('Here you go.'), navigate: { pathname: path, params: {} } }
    }

    default:
      return say(`Sorry, I didn't catch that. ${HELP_TEXT}`)
  }
}
