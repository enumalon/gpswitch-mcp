# GPSwitch MCP server

Turn any map link or GPS coordinates into links that open the same point in Google Maps, Waze and Apple Maps, plus DMS, UTM and Plus Code. For Claude, ChatGPT and any assistant that speaks the Model Context Protocol.

Same conversion engine as [gpswitch.app](https://gpswitch.app). By [Enumalon](https://enumalon.com).

## What you can ask

- "My friend sent me this Waze link, give me the Google Maps one: https://waze.com/ul?ll=48.8584,2.2945"
- "Where is 31U 448252 5411933? Give me a link I can open on my phone."
- "Convert 48°51'30.2"N 2°17'40.2"E to decimal degrees."
- "Open this in Waze: https://maps.app.goo.gl/..."

## Tools

| Tool | What it does | Network |
|---|---|---|
| `convert_location` | Reads a map link or coordinates and returns latitude and longitude, every common format (decimal, DMS, DDM, UTM, Plus Code, geo URI) and links for Google Maps, Waze and Apple Maps. | None: runs offline |
| `expand_map_link` | Follows a short Google Maps link (maps.app.goo.gl, goo.gl/maps, g.page) to its full address, then converts it. | Up to five HTTPS requests, to Google hosts only |

Both tools are read-only. Inputs are limited to 2,000 characters; each request to Google times out after 8 seconds.

### Inputs it reads

- Links from Google Maps (place, search, directions: the destination is kept), Waze, Apple Maps, OpenStreetMap, Bing Maps, HERE, OsmAnd and Yandex Maps.
- Coordinates as decimal degrees, DMS, DDM, UTM, MGRS, Plus Code (full codes) and geohash.

Street addresses are not supported: the tool only reads positions that are already in the text. A bare pair whose first number is above 90 is read as longitude, latitude, and the result says so. Hemispheres can be letters or words (English or French), before or after the numbers, longitude first or latitude first (S33.5 W70.5, 33.5S 70.5W, 70.5W 33.5S, South 33.5, West 70.5). A position written inside a sentence is read; text that holds no position, or several, is refused rather than guessed.

## Install

Requires Node.js 22 or later.

**Claude Code**

```bash
claude mcp add gpswitch -- npx -y @enumalon/gpswitch-mcp
```

**Claude Desktop, Cursor and other clients** (JSON configuration):

```json
{
  "mcpServers": {
    "gpswitch": {
      "command": "npx",
      "args": ["-y", "@enumalon/gpswitch-mcp"]
    }
  }
}
```

## Privacy

No account, no API key, nothing stored. `convert_location` never leaves your machine. `expand_map_link` sends the short link to Google, and to no other host, to read where it leads; only the Google host it led to is returned, not the full address.

## Development

```bash
npm install
npm test
```

`vendor/` holds the conversion engine of gpswitch.app, copied byte for byte (see `vendor/README.md`).

## En français

GPSwitch convertit un lien de carte ou des coordonnées GPS en liens Google Maps, Waze et Apple Plans, et en DMS, UTM ou Plus Code, directement depuis votre assistant. Sans compte, sans clé, rien n'est conservé ; la conversion se fait sur votre machine. Seul le dépliage d'un lien court Google (maps.app.goo.gl, goo.gl/maps, g.page) interroge Google, et aucun autre serveur. Le même moteur que [gpswitch.app](https://gpswitch.app), publié par [Enumalon](https://enumalon.com).

## License

MIT, see [LICENSE](LICENSE).
