// Round 13 fix: Ask answered every question with "Opening that for you." and a screen action.
// These run the real chat handler (POST /ai/chat through handle()) with a mocked AI binding.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handle } from '../src/core.mjs'
import { asksToOpen, chatTurn, contextAnswer, isPlaceholderReply, TOOLS, userAskedFor } from '../src/ai.mjs'

const CONTEXT = {
  user: { name: 'Bromo', walletConnected: true },
  walletValueUsd: 12.5,
  teza8Wallet: { valueUsd: 3.25 },
  circles: [
    {
      name: 'Demo',
      notPaidThisRound: ['Demo2'],
      yourPayoutDate: '2026-12-20',
      payoutPerRoundUsd: 0.2,
      stage: 'collecting',
    },
  ],
}

const QUESTIONS = [
  "What's my wallet worth?",
  'Who is behind on payments in my Circles?',
  'When is my next Circle payout?',
  'How much is in my wallet',
]

/** An AI binding that always answers with a navigate tool call, like the deployed model did. */
function navigateEverything(screen = 'circles') {
  const calls = []
  return {
    calls,
    run: async (_model, req) => {
      calls.push(req)
      if (!req.tools) return { response: 'From the context: here is your answer.' }
      return { tool_calls: [{ name: 'navigate', arguments: { screen } }], response: '' }
    },
  }
}

async function postChat(env, content, context = CONTEXT) {
  const res = await handle(
    new Request('https://p/ai/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content }], context }),
    }),
    env,
    { chatLimiter: { check: () => ({ ok: true }) } },
  )
  assert.equal(res.status, 200)
  return res.json()
}

test('ask fix: questions never get a navigate action or "Opening that for you."', async () => {
  for (const q of QUESTIONS) {
    const out = await postChat({ AI: navigateEverything('wallet') }, q)
    assert.equal(out.action, null, q)
    assert.ok(!/opening that/i.test(out.reply), q)
    assert.ok(out.reply.length > 10, q)
  }
})

test('ask fix: questions are answered from APP CONTEXT when the model only returns a tool call', async () => {
  const worth = await postChat({ AI: navigateEverything('wallet') }, "What's my wallet worth?")
  assert.match(worth.reply, /\$15\.75/)
  const behind = await postChat({ AI: navigateEverything() }, 'Who is behind on payments in my Circles?')
  assert.match(behind.reply, /Demo2/)
  const payout = await postChat({ AI: navigateEverything() }, 'When is my next Circle payout?')
  assert.match(payout.reply, /2026-12-20/)
  assert.match(payout.reply, /\$0\.20/)
})

test('ask fix: plain text from the model is passed through as the answer', async () => {
  const ai = { run: async () => ({ response: 'You have $15.75 across both wallets.' }) }
  const out = await postChat({ AI: ai }, "What's my wallet worth?")
  assert.equal(out.reply, 'You have $15.75 across both wallets.')
  assert.equal(out.action, null)
})

test('ask fix: a navigate written as JSON text is dropped for a question too', async () => {
  const ai = {
    run: async (_m, req) =>
      req.tools ? { response: '{"name": "navigate", "parameters": {"screen": "home"}}' } : { response: 'Fine.' },
  }
  const out = await postChat({ AI: ai }, 'Who is behind on payments in my Circles?')
  assert.equal(out.action, null)
  assert.match(out.reply, /Demo2/)
})

test('ask fix: an unknown question with a dropped tool call asks the model again with no tools', async () => {
  const ai = navigateEverything()
  const out = await chatTurn({
    ai,
    cg: async () => ({}),
    messages: [{ role: 'user', content: 'Tell me a fun fact' }],
    contextJson: '{}',
  })
  assert.equal(out.action, null)
  assert.equal(out.reply, 'From the context: here is your answer.')
  assert.equal(ai.calls.length, 2)
  assert.equal(ai.calls[1].tools, undefined)
})

test('ask fix: explicit open requests still return a navigate action (shown as a button)', async () => {
  for (const [q, screen] of [
    ['open Circles', 'circles'],
    ['take me to settings', 'settings'],
  ]) {
    const out = await postChat({ AI: navigateEverything(screen) }, q)
    assert.deepEqual(out.action, { type: 'navigate', screen }, q)
    assert.ok(!/opening that/i.test(out.reply))
  }
})

test('ask fix: money actions need an explicit ask, never a question', async () => {
  const payEverything = {
    run: async () => ({ tool_calls: [{ name: 'pay_circle', arguments: {} }], response: '' }),
  }
  const q = await postChat({ AI: payEverything }, 'When is my next Circle payout?')
  assert.equal(q.action, null)
  const ask = await postChat({ AI: payEverything }, 'Pay my Demo share')
  assert.deepEqual(ask.action, { type: 'pay_circle' })
})

test('ask fix: the gate reads the user words', () => {
  for (const q of QUESTIONS) assert.equal(userAskedFor('navigate', q), false, q)
  assert.ok(asksToOpen('open Circles'))
  assert.ok(asksToOpen('can you open the wallet'))
  assert.ok(asksToOpen('show me settings'))
  assert.ok(!asksToOpen('show me who owes'))
  assert.ok(userAskedFor('start_prediction', 'Start a 5 minute BTC prediction'))
  assert.ok(!userAskedFor('send_token', 'how do I send money?'))
  assert.ok(isPlaceholderReply('Opening that for you.'))
  assert.ok(!isPlaceholderReply('Your wallets hold $15.75.'))
  assert.equal(contextAnswer('tell me a joke', JSON.stringify(CONTEXT)), '')
  const tool = TOOLS.find((t) => t.name === 'navigate')
  assert.match(tool.description, /NEVER for a question/)
})

test('ask fix: top gainers uses CoinGecko markets through the proxy tools', async () => {
  let asked = ''
  const ai = {
    run: async (_m, req) =>
      req.tools
        ? { tool_calls: [{ name: 'top_movers', arguments: { direction: 'gainers' } }], response: '' }
        : { response: '' },
  }
  const out = await chatTurn({
    ai,
    cg: async (path) => {
      asked = path
      return [
        { id: 'a', symbol: 'a', name: 'Alpha', current_price: 2, price_change_percentage_24h: 4 },
        { id: 'b', symbol: 'b', name: 'Beta', current_price: 1, price_change_percentage_24h: 12 },
      ]
    },
    messages: [{ role: 'user', content: 'Top gainers today' }],
    contextJson: '{}',
  })
  assert.match(asked, /^\/coins\/markets\?/)
  assert.equal(out.action, null)
  assert.match(out.reply, /^Top gainers today: Beta up 12%/)
})
