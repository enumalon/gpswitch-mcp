// GPSwitch MCP server: two read-only tools; no account, no data kept, no server of ours involved.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { createRequire } from 'node:module';
import { convertLocation, errorResult, MAX_INPUT_LENGTH } from './engine.js';
import { expandShortLink } from './expand.js';

const { version } = createRequire(import.meta.url)('../package.json');

const locationShape = {
  latitude: z.number(),
  longitude: z.number(),
  detectedFormat: z.string().describe('What the input was recognised as, e.g. google_maps, waze, dms, utm, plus_code'),
  source: z.string().nullable(),
  formats: z.object({
    decimal: z.string(), decimalLngLat: z.string(), dms: z.string(), ddm: z.string(),
    utm: z.string(), plusCode: z.string(), geoUri: z.string()
  }),
  links: z.object({ googleMaps: z.string(), waze: z.string(), appleMaps: z.string() }),
  note: z.string().optional().describe('How an ambiguous input was read, e.g. a pair read as longitude, latitude'),
  expandedHost: z.string().optional().describe('Google host the short link led to, e.g. www.google.com')
};

function summary(r) {
  return [
    `${r.formats.decimal} (${r.detectedFormat})`,
    ...(r.note ? [`Note: ${r.note}`] : []),
    `Google Maps: ${r.links.googleMaps}`,
    `Waze: ${r.links.waze}`,
    `Apple Maps: ${r.links.appleMaps}`,
    `DMS: ${r.formats.dms} | UTM: ${r.formats.utm} | Plus Code: ${r.formats.plusCode}`
  ].join('\n');
}

export function toToolResult(result) {
  if (!result.ok) return { isError: true, content: [{ type: 'text', text: `${result.error}: ${result.message}` }] };
  const { ok, ...location } = result;
  return { structuredContent: location, content: [{ type: 'text', text: summary(location) }] };
}

export async function expandAndConvert(link, options) {
  if (typeof link !== 'string') return errorResult('INPUT_EMPTY');
  if (link.length > MAX_INPUT_LENGTH) return errorResult('INPUT_TOO_LONG');
  if (!link.trim()) return errorResult('INPUT_EMPTY');
  const expanded = await expandShortLink(link, options);
  if (!expanded.ok) return expanded;
  if (expanded.url.length > MAX_INPUT_LENGTH) return errorResult('EXPANDED_TOO_LONG');
  const converted = await convertLocation(expanded.url);
  // The full address is not returned: its path carries text chosen by whoever made the link.
  return converted.ok ? { ...converted, expandedHost: new URL(expanded.url).hostname } : converted;
}

// Lengths are checked by the tools themselves, so that a refusal reaches the assistant as a readable tool error.
const textInput = (example) => z.string().describe(`${example} (${MAX_INPUT_LENGTH} characters at most)`);

export function createServer(options = {}) {
  const server = new McpServer({ name: 'gpswitch', title: 'GPSwitch', version });
  server.registerTool('convert_location', {
    title: 'Convert a location',
    description: 'Convert a map link or GPS coordinates into decimal latitude/longitude, other coordinate formats (DMS, DDM, UTM, Plus Code, geo URI) and links that open the same point in Google Maps, Waze and Apple Maps. Reads links from Google Maps, Waze, Apple Maps, OpenStreetMap, Bing Maps, HERE, OsmAnd and Yandex Maps, and coordinates written as decimal degrees, DMS, DDM, UTM, MGRS, Plus Code or geohash. Runs offline. Street addresses are not supported. Directions are read as N, S, E, W or in full, in about twenty languages; the letter O is refused, since it is west in French and east in German. Short Google links (maps.app.goo.gl, goo.gl/maps, g.page) are not read here; expand_map_link handles them.',
    inputSchema: { input: textInput('A map link or coordinates, e.g. "48.8584, 2.2945" or "https://waze.com/ul?ll=48.8584,2.2945"') },
    outputSchema: locationShape,
    annotations: { title: 'Convert a location', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }, async ({ input }) => toToolResult(await convertLocation(input)));
  server.registerTool('expand_map_link', {
    title: 'Expand a short map link',
    description: 'Follow a short Google Maps link (maps.app.goo.gl, goo.gl/maps or g.page) to its full address, then convert it like convert_location. Makes up to five HTTPS requests, to Google hosts only. Other links and coordinates are handled by convert_location.',
    inputSchema: { link: textInput('A short Google Maps link, e.g. "https://maps.app.goo.gl/..."') },
    outputSchema: locationShape,
    annotations: { title: 'Expand a short map link', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }
  }, async ({ link }) => toToolResult(await expandAndConvert(link, options.expand)));
  return server;
}
