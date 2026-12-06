// Node 18+ entry (Render, Railway, Fly, a VPS...). Reads env COINGECKO_API_KEY, COINGECKO_PLAN, PORT.
// The /ai/* routes need Cloudflare Workers AI and answer 503 here; prices work the same.
import { Buffer } from 'node:buffer'
import http from 'node:http'
import { handle } from './core.mjs'

const port = Number(process.env.PORT || 8787)

const server = http.createServer(async (req, res) => {
  try {
    const url = `http://${req.headers.host || 'localhost'}${req.url}`
    const chunks = []
    if (req.method === 'POST') for await (const c of req) chunks.push(c)
    const response = await handle(
      new Request(url, {
        method: req.method,
        headers: { 'content-type': req.headers['content-type'] || 'application/json' },
        body: chunks.length ? Buffer.concat(chunks) : undefined,
      }),
      process.env,
    )
    res.writeHead(response.status, Object.fromEntries(response.headers))
    res.end(Buffer.from(await response.arrayBuffer()))
  } catch {
    res.writeHead(500, { 'content-type': 'application/json' })
    res.end('{"error":"Internal error"}')
  }
})

server.listen(port, () =>
  console.log(`orbit proxy listening on :${port} (plan=${process.env.COINGECKO_PLAN || 'demo'})`),
)
