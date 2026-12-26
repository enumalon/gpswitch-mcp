# GPSwitch MCP server

Turn any map link or GPS coordinates into links that open the same point in Google Maps, Waze and Apple Maps, plus DMS, UTM and Plus Code. For Claude, Cursor, Codex and any assistant that can run a local MCP server.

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

- Links from Google Maps (place, search, directions: the destination is kept), Waze, Apple Maps, OpenStreetMap, Bing Maps, HERE, OsmAnd and Yandex Maps. An OpenStreetMap, Bing Maps, HERE or Yandex Maps link gives its marker or its arrival; a link that only shows the map gives its centre. An old Google Maps link with a name (`?q=Eiffel+Tower&ll=...`) gives the centre of the map.
- Coordinates as decimal degrees, DMS, DDM, UTM, MGRS, Plus Code (full codes) and geohash.

Street addresses are not supported: the tool only reads positions that are already in the text, alone or inside a sentence. A bare pair whose first number is above 90 is read as longitude, latitude, and the result says so. Hemispheres can be letters or words, in English, French and about twenty other languages, before or after the numbers, longitude first or latitude first (S33.5 W70.5, 70.5W 33.5S, South 33.5, West 70.5, 34.6037 Sur, 58.3816 Oeste).

### What it refuses

A wrong point is worse than no point. The tool gives a reason, never a guess, when:

- a Google Maps place, search or directions link gives only the centre of the map, which is not the place;
- a south or a west is written in the text while the numbers say north or east, even in a name: "South Africa: 33.9249, 18.4241" has lost a sign, "South gate 48.8584, 2.2945" has not, and the tool cannot tell. Check the signs, then send the position alone. A direction from a place, as in "48.8584, 2.2945, west of Paris", is no hemisphere and is left aside;
- minutes written in the text do not fit the numbers;
- the numbers are sizes, prices or a single coordinate ("81.5 x 43.3 cm", "48,85"), or a list that puts the longitude first (`coordinates: [2.2945, 48.8584]`, `ST_Point(2.2945, 48.8584)`). A whole GeoJSON point, with its `"type"`, is read;
- a letter or a word changes the point from one language to another: O is west in French, east in German. The website knows the language of its page, this tool does not: write W or E;
- other numbers leave a doubt: a time, a door code, a street number. Send the position alone;
- whole numbers are followed by N, S, E or W without a degree sign: "55 N 100 E" is also a street in Utah. For degrees, write 55° N, 100° E;
- the text holds no position, or several. Send them one at a time: from two Plus Codes, a link and a position, or two points less than about 100 m apart, the tool gives the first.

## Install

Requires Node.js 22 or later.

**Claude Code**

```bash
claude mcp add gpswitch -- npx -y @enumalon/gpswitch-mcp
```

**Codex**

```bash
codex mcp add gpswitch -- npx -y @enumalon/gpswitch-mcp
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
