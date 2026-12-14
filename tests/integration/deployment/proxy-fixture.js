import assert from 'node:assert/strict'

const sleep = (time) => new Promise((resolve) => setTimeout(resolve, time))
const host = 'app.example.test'

if (process.argv[2] === 'serve') {
  Bun.serve({
    hostname: '127.0.0.1',
    port: 3001,
    fetch(request, server) {
      if (new URL(request.url).pathname === '/socket') {
        if (server.upgrade(request)) return
        return new Response(null, { status: 400 })
      }
      assert.equal(request.headers.get('x-forwarded-proto'), 'https')
      assert.equal(request.headers.get('x-forwarded-host'), host)
      assert.equal(request.headers.get('x-forwarded-for'), '127.0.0.1')
      assert.equal(request.headers.get('forwarded'), null)
      const stream = new ReadableStream({
        async start(controller) {
          controller.enqueue(new TextEncoder().encode('data: 1\n\n'))
          await sleep(2000)
          controller.enqueue(new TextEncoder().encode('data: 2\n\n'))
          controller.close()
        },
      })
      return new Response(stream, { headers: { 'content-type': 'text/event-stream' } })
    },
    websocket: { message(socket, value) { socket.send(value) } },
  })
} else {
  async function verifyStream() {
    const start = performance.now()
    const response = await fetch('http://127.0.0.1:3000/stream', {
      headers: {
        host,
        forwarded: 'host=untrusted.example',
        'x-forwarded-for': '198.51.100.1',
        'x-forwarded-proto': 'http',
      },
      signal: AbortSignal.timeout(7000),
    })
    assert.equal(response.status, 200)
    const reader = response.body.getReader()
    const first = await reader.read()
    assert.equal(new TextDecoder().decode(first.value), 'data: 1\n\n')
    assert.ok(performance.now() - start < 1500, 'SSE first event arrived before the stream finished')
    assert.equal(new TextDecoder().decode((await reader.read()).value), 'data: 2\n\n')
    assert.equal((await reader.read()).done, true)
  }
  await Promise.all(Array.from({ length: 3 }, verifyStream))
  const socket = new WebSocket('ws://127.0.0.1:3000/socket', { headers: { Host: host } })
  const echo = await Promise.race([
    new Promise((resolve, reject) => {
      socket.addEventListener('open', () => socket.send('upgrade-fixture'))
      socket.addEventListener('message', (event) => resolve(event.data))
      socket.addEventListener('error', reject)
    }),
    sleep(4000).then(() => { throw new Error('WebSocket timed out') }),
  ])
  assert.equal(echo, 'upgrade-fixture')
  socket.close()
}
