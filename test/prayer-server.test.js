import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createSim, applyAction, step, snapshot } from '../src/sim.js';

const listen = async (server) => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
};

test('server explains prayer only after discovery and no longer requests unrestricted messages', async () => {
  const requests = [];
  const model = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    requests.push(JSON.parse(body));
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ message: { content: JSON.stringify({ thought: 'Observe quietly.', actions: [] }) } }));
  });
  const modelPort = await listen(model);
  const reservation = http.createServer();
  const port = await listen(reservation);
  await new Promise((resolve) => reservation.close(resolve));
  const child = spawn(process.execPath, ['server.js'], { cwd: new URL('..', import.meta.url),
    env: { ...process.env, PORT: String(port), OLLAMA_URL: `http://127.0.0.1:${modelPort}` }, stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('test server did not start')), 5000);
      child.once('error', (err) => { clearTimeout(timeout); reject(err); });
      child.stdout.once('data', () => { clearTimeout(timeout); resolve(); });
      child.once('exit', (code) => { clearTimeout(timeout); reject(new Error(`test server exited: ${code}`)); });
    });
    const sim = createSim();
    const ask = async () => {
      const res = await fetch(`http://127.0.0.1:${port}/decide`, { method: 'POST', body: JSON.stringify(snapshot(sim)) });
      assert.equal(res.status, 200);
      assert.equal((await res.json()).thought, 'Observe quietly.');
    };
    await ask();
    const firstPrompt = requests[0].messages[0].content;
    assert.doesNotMatch(firstPrompt, /pray|prayer|standing stone/i);
    assert.doesNotMatch(firstPrompt, /optional text to send/);
    assert.match(firstPrompt, /no message, message_user or say action/);
    const stone = sim.world.objects.find((o) => o.id === 'standing-stone');
    sim.character.x = stone.x; sim.character.y = stone.y;
    step(sim);
    applyAction(sim, { type: 'focus', target: stone.id, ticks: 30 });
    for (let i = 0; i < 30; i++) step(sim);
    await ask();
    assert.match(requests[1].messages[0].content, /separate pray action/);
    assert.match(requests[1].messages[0].content, /silence is valid/);
    assert.match(requests[1].messages[0].content, /No response is guaranteed/);
  } finally {
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
    model.closeAllConnections();
    await new Promise((resolve) => model.close(resolve));
  }
});
