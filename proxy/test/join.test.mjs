import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handle } from '../src/core.mjs'
import { inviteSummary } from '../src/join.mjs'

const d = Buffer.from(JSON.stringify({ i: 'x1', n: 'Lambo <b>', u: 50, c: 'weekly', s: '2026-12-10', p: ['A', 'B'] }))
  .toString('base64')
  .replace(/\+/g, '-')
  .replace(/\//g, '_')
  .replace(/=+$/, '')

test('join page opens the app and escapes the Circle name', async () => {
  const res = await handle(new Request(`https://proxy.test/join?v=2&d=${d}`), {})
  assert.equal(res.status, 200)
  assert.match(res.headers.get('content-type'), /text\/html/)
  const html = await res.text()
  assert.match(html, /intent:\/\/join\?v=2&amp;d=/)
  assert.match(html, /package=com\.dayowin\.orbit/)
  assert.match(html, /Lambo &lt;b&gt;/)
  assert.doesNotMatch(html, /Lambo <b>/)
  assert.match(html, /\$50 share · weekly · 2 members/)
})

test('join page rejects a bad payload', async () => {
  const res = await handle(new Request('https://proxy.test/join?v=2&d=<script>'), {})
  assert.equal(res.status, 400)
})

test('inviteSummary never throws', () => {
  assert.equal(inviteSummary('!!!'), null)
  assert.equal(inviteSummary(d).name, 'Lambo <b>')
})
