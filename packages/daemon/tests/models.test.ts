import { modelLabel, ollama } from '@nightwatch/daemon';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from 'vitest';

test('only models that run here and can use tools are offered', async () => {
  const model = (name: string, more = {}) => ({
    name,
    size: 5e9,
    details: { format: 'gguf' },
    capabilities: ['completion', 'tools'],
    ...more,
  });
  const server = createServer((_request, response) => {
    response.end(
      JSON.stringify({
        models: [
          model('small:4b'),
          model('big:27b-mlx', { size: 17e9 }),
          model('cloud:latest', { remote_host: 'https://ollama.com' }),
          model('embed:latest', { capabilities: ['embedding'] }),
        ],
      }),
    );
  });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  const found = await ollama(`http://127.0.0.1:${port}`).list();
  expect(found.map(({ label }) => label)).toEqual(['Big 27B', 'Small 4B']);
  server.closeAllConnections();
  await new Promise(done => server.close(done));

  const gone = ollama(`http://127.0.0.1:${port}`);
  expect(await gone.list()).toEqual([]);
  await expect(gone.open('small:4b')).rejects.toThrow('Ollama isn’t running');
});

test.each([
  ['qwen3.8:27b-mlx', 'Qwen3.8 27B'],
  ['gemma4:e4b', 'Gemma4 E4B'],
  ['nanbeige/Nanbeige4.3-3B:q4_k_m', 'Nanbeige4.3 3B'],
])('%s reads as %s', (id, label) => {
  expect(modelLabel(id)).toBe(label);
});
