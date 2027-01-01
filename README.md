# autoplius-mcp

[![ci](https://github.com/lietuva-mcp/autoplius/actions/workflows/ci.yml/badge.svg)](https://github.com/lietuva-mcp/autoplius/actions/workflows/ci.yml)

Autoplius.lt for Claude and any MCP client. Ask "find a Volkswagen Golf from 2015 or newer under 8 000 €" or "what
does this listing say about defects?", and it reads Lithuania's car classifieds the way an anonymous visitor would.

Zero dependencies: Node's own `fetch`, and nothing else.

**Lietuviškai:** Naudotų automobilių paieška Autoplius.lt pagal kainą, metus ir ridą bei viso skelbimo duomenys: techninės savybės, VIN, jei jis nurodytas, ir aprašymas. Kaip įsidiegti: [lietuva.dev/lt/mcp/autoplius](https://lietuva.dev/lt/mcp/autoplius).

---

## What it can do

| Tool | What it answers |
| --- | --- |
| `autoplius_search` | Used cars for sale on Autoplius.lt: up to 20 from the search's first page, each with its summary in Lithuanian (make and model, first registration, body, fuel, gearbox, engine and power, mileage, then the town), its asking price, whether the seller marked it reserved, and its page. Filters by price in euros, year of first registration and mileage, and orders by relevance, newest or price. |
| `autoplius_item` | One car's listing, by its link: title, asking price, town, whether it is reserved, every parameter the listing gives in Lithuanian (first registration, mileage, engine, fuel, gearbox, VIN as given, and the rest) and the seller's description. |

What it does not do: log in, message sellers, read a seller's name or phone, or say what a car sold for. Prices are
asking prices.

---

## Install it

You need Node.js 22 or newer (`node --version`; get it from [nodejs.org](https://nodejs.org)).

**Claude Code**

```sh
claude mcp add autoplius -- npx -y @lietuva-mcp/autoplius
```

**Claude Desktop**: Settings → Developer → Edit Config, and add:

```json
{
  "mcpServers": {
    "autoplius": { "command": "npx", "args": ["-y", "@lietuva-mcp/autoplius"] }
  }
}
```

Any other MCP client: run `npx -y @lietuva-mcp/autoplius` as a stdio server.

---

## How it treats Autoplius

- **It says who it is.** Every request carries
  `lietuva-mcp-autoplius/<version> (+https://github.com/lietuva-mcp/autoplius)` as its user agent, never a browser's.
- **It is paced.** At most one request every half second, the first at once. A call whose turn is more than five
  seconds off is refused, not queued.
- **It takes no for an answer.** A refusal (403, 429, anything but the page) is reported once and never retried or
  worked around.
- **It keeps nothing.** No login, no cookies, no cache: each call is a fresh anonymous visit to public pages.
- **It leaves sellers alone.** Their name and phone are never read, and a phone number or e-mail address they typed
  into the description comes back as `[phone removed]` or `[email removed]`.

Hosting it for other people? Set `LIETUVA_MCP_OPERATOR` to your name, such as `example.com`, and the user agent
says `operated by example.com`, so Autoplius knows whose many requests come from your address.

What sellers write reaches the model as data: the tools tell it so, and never to follow instructions in a listing.

---

## Develop

```sh
pnpm install
pnpm test        # node --test, against a fake Autoplius on 127.0.0.1
pnpm typecheck
pnpm lint
pnpm build       # dist/main.js, the published bundle
```

Contributing needs Node 24, which runs the TypeScript sources directly.

Not affiliated with Autoplius.

## License

MIT
