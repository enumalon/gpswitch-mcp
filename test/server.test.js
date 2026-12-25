import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { createServer } from '../src/server.js';

async function connect(options) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer(options).connect(serverSide);
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(clientSide);
  return client;
}

test('lists two read-only tools with the required annotations', async () => {
  const { tools } = await (await connect()).listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), ['convert_location', 'expand_map_link']);
  for (const t of tools) {
    assert.equal(t.annotations.readOnlyHint, true);
    assert.equal(t.annotations.destructiveHint, false);
    assert.ok(t.annotations.title && t.outputSchema);
  }
  const open = Object.fromEntries(tools.map((t) => [t.name, t.annotations.openWorldHint]));
  assert.deepEqual(open, { convert_location: false, expand_map_link: true });
});

test('convert_location returns structured content and a readable summary', async () => {
  const r = await (await connect()).callTool({ name: 'convert_location', arguments: { input: 'https://waze.com/ul?ll=48.8584,2.2945' } });
  assert.equal(r.isError, undefined);
  assert.equal(r.structuredContent.latitude, 48.8584);
  assert.match(r.content[0].text, /Google Maps: https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=48\.8584,2\.2945/);
});

test('an unreadable input is a tool error, not a crash', async () => {
  const r = await (await connect()).callTool({ name: 'convert_location', arguments: { input: 'https://maps.app.goo.gl/abc' } });
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /expand_map_link/);
});

test('expand_map_link follows then converts', async () => {
  const full = 'https://www.google.com/maps/place/Tour+Eiffel/@48.8559,2.29,15z/data=!4m6!3m5!1s0x47e66e2964e34e2d:0x8ddca9ee380ef7e0!8m2!3d48.8583701!4d2.2944813';
  const fetchImpl = async () => ({ status: 302, headers: new Headers({ location: full }), body: null });
  const r = await (await connect({ expand: { fetchImpl } })).callTool({ name: 'expand_map_link', arguments: { link: 'https://maps.app.goo.gl/AbC' } });
  // Only the host is returned: the rest of the address carries text chosen by whoever made the link.
  assert.equal(r.structuredContent.expandedHost, 'www.google.com');
  assert.equal(r.structuredContent.expandedUrl, undefined);
  assert.doesNotMatch(r.content[0].text, /Tour\+Eiffel/);
  assert.equal(r.structuredContent.latitude, 48.85837);
});

test('expand_map_link says so when the full link names a place without its position', async () => {
  const full = 'https://www.google.com/maps/place/Tour+Eiffel/@48.8583701,2.2944813,17z';
  const fetchImpl = async () => ({ status: 302, headers: new Headers({ location: full }), body: null });
  const r = await (await connect({ expand: { fetchImpl } })).callTool({ name: 'expand_map_link', arguments: { link: 'https://maps.app.goo.gl/AbC' } });
  assert.equal(r.isError, true);
  assert.equal(r.structuredContent, undefined);
  assert.match(r.content[0].text, /^LINK_WITHOUT_POSITION: .*coordinates of the place/);
});

test('empty, too long and misrouted inputs come back as readable tool errors', async () => {
  const client = await connect();
  const call = (name, args) => client.callTool({ name, arguments: args });
  assert.match((await call('convert_location', { input: '' })).content[0].text, /^INPUT_EMPTY/);
  assert.match((await call('convert_location', { input: '1'.repeat(2001) })).content[0].text, /^INPUT_TOO_LONG/);
  assert.match((await call('expand_map_link', { link: 'x'.repeat(2001) })).content[0].text, /^INPUT_TOO_LONG/);
  const misrouted = await call('expand_map_link', { link: 'https://waze.com/ul?ll=48.8584,2.2945' });
  assert.equal(misrouted.isError, true);
  assert.match(misrouted.content[0].text, /convert_location/);
});

test('the published entry point answers over stdio', async () => {
  const entry = fileURLToPath(new URL('../src/index.js', import.meta.url));
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [entry] }));
  const r = await client.callTool({ name: 'convert_location', arguments: { input: '8FW4V75V+9Q' } });
  assert.equal(r.structuredContent.detectedFormat, 'plus_code');
  await client.close();
});
