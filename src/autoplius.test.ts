import assert from 'node:assert/strict'
import type { ServerResponse } from 'node:http'
import { afterEach, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { PRODUCTION, Site } from '#autoplius/site'
import { configFrom } from '#config'
import { BusyError } from '#errors/busy-error'
import { ConfigError } from '#errors/config-error'
import { serverFor } from '#serve'
import { PACE_MS, Pacer } from '#site/pacer'
import { Client } from '#test/client'
import { FakeSite, html, redirect } from '#test/fake-site'

type Result = { id: string; href: string; summary: string; price: string; reserved: boolean }

/** One search result as Autoplius renders it: the summary row before the link, the price inside it. */
function result({ id, href, summary, price, reserved }: Result): string {
  const badge = reserved ? '<div class="announcement-badge badge-reservation">Rezervuota</div>' : ''
  return `<div class="hidden-announcement-row js-hidden-row" data-hidden-id="${id}">
    <span class="hidden-announcement-summary">${summary}</span></div>
<a
    href="${href}"
    class="announcement-item is-enhanced js-hideable-item is-gallery"
            data-hidden-id="${id}"
            target="_blank"><div class="announcement-badges">${badge}</div>
<div class="announcement-pricing-info">
                        <strong >
                ${price} &euro;

                            </strong></div></a>`
}

const EMPTY_RESULTS =
  '<div class="error"><div class="error-msg"><div class="msg-subject">Pagal šiuos paieškos ' +
  'kriterijus skelbimų nerasta.</div></div></div>'

type Car = {
  title: string
  price: string
  location: string
  description: string
  reserved: boolean
  parameters: [string, string][]
}

const GOLF: Car = {
  title: 'Volkswagen Golf, 1.6 l., universalas 2019-06 m.,',
  price: '6 000',
  location: 'Kaunas, Lietuva',
  description: 'Rida tikra. <br />\n  Nauji stabdžių diskai &amp; kaladėlės.<br />\n',
  reserved: true,
  parameters: [
    ['Rida', '225 000 km'],
    ['Variklis', '1598 cm³, 150 AG (110kW)'],
    ['Patikrinkite automobilio istoriją »', '<a href="/ai">Klausti pardavėjo »</a>'],
    ['Spalva', 'Raudona / vyšninė'],
  ],
}

const SELLERS_PHONE = '+37060000000'

/** One car's listing page as Autoplius renders it, its seller's phone among it. */
function carPage(car: Car, canonicalId: string): string {
  const badge = car.reserved
    ? '<div class="sidebar-badges"><div class="sidebar-badge reservation">Rezervuota</div></div>'
    : ''
  const parameters = car.parameters
    .map(
      ([label, value]) => `<div class="parameter-row ">
    <div class="parameter-label">
        ${label}    </div>
    <div class="parameter-value ">
        ${value}    </div>
    <div style="clear:both;"></div>
    </div>`,
    )
    .join('')
  return (
    `<html><head><meta property="og:url" content="https://autoplius.lt/skelbimai/vw-${canonicalId}.html">` +
    `<meta property="og:title" content="${car.title} | A${canonicalId}"></head><body>${badge}` +
    `<div class="prices"><div class="price">
                    ${car.price}&nbsp;<span class="default-currency">€</span> <span class="cash-usage-limit-container">` +
    `</span></div></div><div class="announcement-parameters-content">${parameters}` +
    `</div><div class="announcement-description js-comment-body">${car.description}</div>` +
    `<span class="seller-contact-location">${car.location}</span><div class="seller-phone-number js-phone-number" ` +
    `data-clipboard-text="${SELLERS_PHONE}">+370 600 00000</div></body></html>`
  )
}

const CONTACTS =
  '2019 m., 225 000 km, 1598 cm³, kaina 6000 €, VIN WVWZZZAUZKP012345<br />' +
  'Tel 066724707, +370 612 34567 arba 8-612-34567<br />Rašykite pardavejas.vw@gmail.com; ' +
  'skambinkite (8 5) 212 3456 arba 612 34567, 61234567. Kaina 6000 2019 m., TA iki 08.05.2026<br />' +
  'Tel. 8.612.34567, +370.612.34567'

type World = { client: Client; site: FakeSite; elsewhere: FakeSite }

const worlds: World[] = []
afterEach(async () => {
  for (const world of worlds.splice(0)) {
    await world.client.close()
    await world.site.close()
    await world.elsewhere.close()
  }
})

/** The server under test, over a fake of the site; elsewhere is another origin a redirect must never reach. */
async function world(env: Record<string, string> = {}): Promise<World> {
  const elsewhere = await FakeSite.start((_request, response) =>
    html(response, carPage(GOLF, '30358103')),
  )
  const site = await FakeSite.start((_request, response: ServerResponse, url) => {
    if (url.pathname === '/skelbimai/naudoti-automobiliai') {
      return results(response, url.searchParams.get('qt') ?? '', site.origin)
    }
    switch (url.pathname) {
      case '/skelbimai/volkswagen-golf-30358103.html':
        return html(response, carPage(GOLF, '30358103'))
      case '/skelbimai/old-slug-30358103.html':
        return redirect(response, '/skelbimai/volkswagen-golf-30358103.html')
      case '/skelbimai/moved-22222222.html':
        return redirect(response, `${elsewhere.origin}/skelbimai/bait-22222222.html`)
      case '/skelbimai/another-11111111.html':
        return html(response, carPage(GOLF, '30358103'))
      case '/skelbimai/contacts-55555555.html':
        return html(response, carPage({ ...GOLF, description: CONTACTS }, '55555555'))
      case '/skelbimai/moved-66666666.html':
        return redirect(response, '/skelbimai/kita-77777777.html')
      case '/skelbimai/kita-77777777.html':
        return html(response, carPage(GOLF, '66666666'))
      case '/skelbimai/blank-33333333.html':
        return html(response, '<html><body>Skelbimai | Autoplius.lt</body></html>')
      default:
        return html(response, '', 404)
    }
  })
  const client = new Client(serverFor({ ...configFrom(env), site: new Site(site.origin) }))
  await client.request('initialize', { protocolVersion: '2025-06-18', capabilities: {} })
  const made = { client, site, elsewhere }
  worlds.push(made)
  return made
}

function results(response: ServerResponse, query: string, origin: string) {
  switch (query) {
    case 'golf':
      return html(
        response,
        result({
          id: '30358103',
          href: `${origin}/skelbimai/volkswagen-golf-2019-dyzelinas-30358103.html`,
          summary:
            'Volkswagen Golf, 2019-06, Universalas, Dyzelinas, Automatinė, 1.6 l, 110  kW, 225 000 km, Kaunas',
          price: '6 000',
          reserved: true,
        }) +
          result({
            id: '30358103',
            href: `${origin}/skelbimai/volkswagen-golf-2019-dyzelinas-30358103.html`,
            summary: 'duplicate',
            price: '1',
            reserved: false,
          }) +
          result({
            id: '33204728',
            href: `${origin}/skelbimai/volkswagen-golf-2013-benzinas-33204728.html`,
            summary:
              'Volkswagen Golf, 2013-04, Hečbekas, Benzinas, Automatinė, 164 600 km, Vilnius',
            price: '6 300',
            reserved: false,
          }),
      )
    case 'nothing':
      return html(response, EMPTY_RESULTS)
    case 'huge':
      return html(response, 'x'.repeat(13 * 1024 * 1024))
    case 'changed':
      return html(response, '<html><body>One moment, please</body></html>')
    case 'refused':
      return html(response, '', 403)
    case 'offsite':
      return html(
        response,
        result({
          id: '789',
          href: 'https://elsewhere.example/skelbimai/bait-789.html',
          summary: 'Bait',
          price: '1',
          reserved: false,
        }),
      )
    default:
      return html(response, '', 404)
  }
}

test('a search answers each car once, with its summary, price, reservation and page', async () => {
  const { client, site } = await world()
  const answer = await client.call('autoplius_search', { query: 'golf' })
  assert.equal(answer.isError, false, answer.text)
  assert.deepEqual(answer.json.listings, [
    {
      id: '30358103',
      summary:
        'Volkswagen Golf, 2019-06, Universalas, Dyzelinas, Automatinė, 1.6 l, 110 kW, 225 000 km, Kaunas',
      price: '6 000 €',
      reserved: true,
      url: `${site.origin}/skelbimai/volkswagen-golf-2019-dyzelinas-30358103.html`,
    },
    {
      id: '33204728',
      summary: 'Volkswagen Golf, 2013-04, Hečbekas, Benzinas, Automatinė, 164 600 km, Vilnius',
      price: '6 300 €',
      reserved: false,
      url: `${site.origin}/skelbimai/volkswagen-golf-2013-benzinas-33204728.html`,
    },
  ])
})

test("a search sends every filter as the site's own search does", async () => {
  const { client, site } = await world()
  const answer = await client.call('autoplius_search', {
    query: 'golf',
    min_price: 3000,
    max_price: 8000,
    year_from: 2012,
    year_to: 2016,
    max_mileage: 250000,
    order: 'price_low_to_high',
  })
  assert.equal(answer.isError, false, answer.text)
  const query = site.seen[0]?.searchParams
  for (const [name, want] of Object.entries({
    qt: 'golf',
    sell_price_from: '3000',
    sell_price_to: '8000',
    make_date_from: '2012',
    make_date_to: '2016',
    kilometrage_to: '250000',
    order_by: '4',
    order_direction: 'ASC',
  })) {
    assert.equal(query?.get(name), want, name)
  }
})

test('a left-out filter is not sent, and relevance is the order', async () => {
  const { client, site } = await world()
  const answer = await client.call('autoplius_search', { query: 'golf' })
  assert.equal(answer.isError, false, answer.text)
  const query = site.seen[0]?.searchParams
  assert.deepEqual([...(query?.keys() ?? [])].sort(), ['order_by', 'order_direction', 'qt'])
  assert.equal(query?.get('order_by'), '0')
  assert.equal(query?.get('order_direction'), 'DESC')
})

test('no results is an empty list, not an error', async () => {
  const { client } = await world()
  const answer = await client.call('autoplius_search', { query: 'nothing' })
  assert.equal(answer.isError, false)
  assert.equal(answer.text, '{"listings":[]}')
})

test('Autoplius refusing is an error, sent once and never retried', async () => {
  const { client, site } = await world()
  const answer = await client.call('autoplius_search', { query: 'refused' })
  assert.equal(answer.isError, true)
  assert.match(answer.text, /403/)
  assert.equal(site.seen.length, 1)
})

test('a page that is neither results nor no results is an error, not an empty list', async () => {
  const { client } = await world()
  const answer = await client.call('autoplius_search', { query: 'changed' })
  assert.equal(answer.isError, true)
  assert.match(answer.text, /not one these tools can read/)
})

test('a page past the size limit is an error saying so, and is not read to its end', async () => {
  const { client } = await world()
  const answer = await client.call('autoplius_search', { query: 'huge' })
  assert.equal(answer.isError, true)
  assert.match(answer.text, /not one these tools can read/)
})

test('a result linking off the site is an error', async () => {
  const { client } = await world()
  const answer = await client.call('autoplius_search', { query: 'offsite' })
  assert.equal(answer.isError, true, answer.text)
})

test('bad search arguments are refused before Autoplius is asked', async () => {
  const { client, site } = await world()
  for (const args of [
    { query: '  ' },
    {},
    { query: 'a'.repeat(201) },
    { query: 'golf', min_price: -1 },
    { query: 'golf', min_price: 9000, max_price: 8000 },
    { query: 'golf', year_from: 2016, year_to: 2012 },
    { query: 'golf', max_mileage: -5 },
    { query: 'golf', order: 'cheapest' },
    { query: 'golf', limit: 0 },
    { query: 'golf', limit: 21 },
    { query: 'golf', limit: 2.5 },
    { query: 'golf', min_price: '3000' },
    { query: 'golf', order: 3 },
    { query: 5 },
  ]) {
    const answer = await client.call('autoplius_search', args)
    assert.equal(answer.isError, true, `${JSON.stringify(args)} answered ${answer.text}`)
  }
  assert.equal(site.seen.length, 0)
})

test('limit cuts the list at its first cars', async () => {
  const { client } = await world()
  const answer = await client.call('autoplius_search', { query: 'golf', limit: 1 })
  assert.equal(answer.isError, false, answer.text)
  assert.deepEqual(
    (answer.json.listings as { id: string }[]).map((l) => l.id),
    ['30358103'],
  )
})

test("the tools are listed under the server's own name", async () => {
  const { client } = await world()
  const listed = await client.request('tools/list', {})
  const names = (listed.result as { tools: { name: string }[] }).tools.map((t) => t.name)
  assert.deepEqual(names.sort(), ['autoplius_item', 'autoplius_search'])
})

test('Autoplius is asked at most once per pace, the first call at once', async () => {
  const { client } = await world()
  const started = performance.now()
  await client.call('autoplius_search', { query: 'nothing' })
  assert.ok(performance.now() - started < PACE_MS, 'the first call waited')
  await client.call('autoplius_search', { query: 'nothing' })
  assert.ok(performance.now() - started >= PACE_MS - 5, 'two calls came faster than the pace')
})

test('a turn further off than the queue is refused at once and books nothing', async () => {
  // Two turns 2.51 s apart put a third 5.02 s off, past the 5 s queue. 50 ms later a fourth is 4.97 s off and
  // booked, unless the refused third booked a turn after the second's and pushed it past the queue too.
  const pacer = new Pacer(2_510)
  const held = new AbortController()
  const booked = [pacer.wait(held.signal), pacer.wait(held.signal)]
  const started = performance.now()
  await assert.rejects(pacer.wait(held.signal), BusyError)
  assert.ok(performance.now() - started < PACE_MS, 'refusing the turn waited')
  await sleep(50)
  const fourth = pacer.wait(held.signal)
  held.abort()
  await assert.rejects(fourth, { name: 'AbortError' })
  await Promise.allSettled(booked)
})

test("an item answers the car's details and never the seller's phone", async () => {
  const { client, site } = await world()
  const answer = await client.call('autoplius_item', {
    link: `${site.origin}/skelbimai/volkswagen-golf-30358103.html?utm_source=share`,
  })
  assert.equal(answer.isError, false, answer.text)
  assert.deepEqual(answer.json, {
    id: '30358103',
    url: `${site.origin}/skelbimai/volkswagen-golf-30358103.html`,
    title: 'Volkswagen Golf, 1.6 l., universalas 2019-06 m.',
    price: '6 000 €',
    location: 'Kaunas, Lietuva',
    reserved: true,
    parameters: [
      { name: 'Rida', value: '225 000 km' },
      { name: 'Variklis', value: '1598 cm³, 150 AG (110kW)' },
      { name: 'Spalva', value: 'Raudona / vyšninė' },
    ],
    description: 'Rida tikra.\nNauji stabdžių diskai & kaladėlės.',
  })
  assert.doesNotMatch(answer.text, /37060000000|600 00000/)
})

test("an item follows the site's redirect to the same car", async () => {
  const { client, site } = await world()
  const answer = await client.call('autoplius_item', {
    link: `${site.origin}/skelbimai/old-slug-30358103.html`,
  })
  assert.equal(answer.isError, false, answer.text)
  assert.equal(answer.json.url, `${site.origin}/skelbimai/volkswagen-golf-30358103.html`)
})

test('an item refuses a redirect off the site', async () => {
  const { client, site, elsewhere } = await world()
  const answer = await client.call('autoplius_item', {
    link: `${site.origin}/skelbimai/moved-22222222.html`,
  })
  assert.equal(answer.isError, true)
  assert.match(answer.text, /redirected away/)
  assert.equal(elsewhere.seen.length, 0)
})

test('a page that is another car is not answered as the one asked', async () => {
  const { client, site } = await world()
  const answer = await client.call('autoplius_item', {
    link: `${site.origin}/skelbimai/another-11111111.html`,
  })
  assert.equal(answer.isError, true, answer.text)
  assert.match(answer.text, /redirected away/)
  assert.doesNotMatch(answer.text, /Golf/)
})

test("a redirect to another listing's address is not answered, even where its page names the one asked", async () => {
  const { client, site } = await world()
  const answer = await client.call('autoplius_item', {
    link: `${site.origin}/skelbimai/moved-66666666.html`,
  })
  assert.equal(answer.isError, true, answer.text)
  assert.match(answer.text, /redirected away/)
  assert.doesNotMatch(answer.text, /77777777/)
})

test('a missing listing says it is no evidence of a sale', async () => {
  const { client, site } = await world()
  const answer = await client.call('autoplius_item', {
    link: `${site.origin}/skelbimai/sold-44444444.html`,
  })
  assert.equal(answer.isError, true)
  assert.match(answer.text, /not evidence of a sale/)
})

test('a listing page without the car is an error, not an empty car', async () => {
  const { client, site } = await world()
  const answer = await client.call('autoplius_item', {
    link: `${site.origin}/skelbimai/blank-33333333.html`,
  })
  assert.equal(answer.isError, true)
  assert.match(answer.text, /not one these tools can read/)
})

test('bad item links are refused before Autoplius is asked', async () => {
  const { client, site } = await world()
  for (const args of [
    { link: 'https://elsewhere.example/skelbimai/vw-1.html' },
    { link: '../skelbimai/vw-1.html' },
    { link: `${site.origin}/skelbimai/naudoti-automobiliai` },
    { link: 5 },
    {},
  ]) {
    const answer = await client.call('autoplius_item', args)
    assert.equal(answer.isError, true, `${JSON.stringify(args)} answered ${answer.text}`)
  }
  assert.equal(site.seen.length, 0)
})

test("a link someone shared is the listing's page on the site", () => {
  for (const [link, want] of [
    [
      'https://autoplius.lt/skelbimai/vw-golf-30358103.html?utm_source=share',
      '/skelbimai/vw-golf-30358103.html',
    ],
    ['autoplius.lt/skelbimai/vw-golf-30358103.html', '/skelbimai/vw-golf-30358103.html'],
    [
      ' https://www.autoplius.lt/skelbimai/vw-golf-30358103.html ',
      '/skelbimai/vw-golf-30358103.html',
    ],
    ['https://m.autoplius.lt/skelbimai/vw-golf-30358103.html', '/skelbimai/vw-golf-30358103.html'],
    ['https://Autoplius.LT/skelbimai/vw-golf-30358103.html', '/skelbimai/vw-golf-30358103.html'],
  ] as const) {
    assert.equal(PRODUCTION.listingAt(link), want, link)
  }
  for (const link of [
    'https://autoplius.lt.example.com/skelbimai/vw-1.html',
    'https://wwwautoplius.lt/skelbimai/vw-1.html',
    'https://autoplius.lt/skelbimai/naudoti-automobiliai',
    'https://user@autoplius.lt/skelbimai/vw-1.html',
    'https://evil.example/?next=https://autoplius.lt/skelbimai/vw-1.html',
    'https://autoplius.lt/skelbimai/30358103.html',
    'https://autoplius.lt/skelbimai/a/vw-1.html',
  ]) {
    assert.equal(PRODUCTION.listingAt(link), null, link)
  }
})

test("a phone or e-mail the seller wrote into the description is removed, and the car's numbers kept", async () => {
  const { client, site } = await world()
  const answer = await client.call('autoplius_item', {
    link: `${site.origin}/skelbimai/contacts-55555555.html`,
  })
  assert.equal(answer.isError, false, answer.text)
  assert.equal(
    answer.json.description,
    '2019 m., 225 000 km, 1598 cm³, kaina 6000 €, VIN WVWZZZAUZKP012345\n' +
      'Tel [phone removed], [phone removed] arba [phone removed]\n' +
      'Rašykite [email removed]; skambinkite [phone removed] arba [phone removed], [phone removed]. Kaina ' +
      '6000 2019 m., TA iki 08.05.2026\nTel. [phone removed], [phone removed]',
  )
})

test('a site that is no origin stops the server being built', () => {
  for (const origin of ['', 'autoplius.lt', 'https://', '://autoplius.lt']) {
    assert.throws(() => new Site(origin), ConfigError, origin)
  }
  assert.equal(PRODUCTION.origin.href, 'https://autoplius.lt/')
})

test('an item is one request by its link, and a redirect waits its turn', async () => {
  const first = await world()
  let started = performance.now()
  const direct = await first.client.call('autoplius_item', {
    link: `${first.site.origin}/skelbimai/volkswagen-golf-30358103.html`,
  })
  assert.equal(direct.isError, false, direct.text)
  assert.ok(performance.now() - started < PACE_MS)
  assert.equal(first.site.seen.length, 1)

  const second = await world()
  started = performance.now()
  const moved = await second.client.call('autoplius_item', {
    link: `${second.site.origin}/skelbimai/old-slug-30358103.html`,
  })
  assert.equal(moved.isError, false, moved.text)
  assert.ok(performance.now() - started >= PACE_MS - 5, 'the redirect was not paced')
})

test('Autoplius is told who is asking, and who runs the server when someone hosts it', async () => {
  const own = await world()
  await own.client.call('autoplius_search', { query: 'nothing' })
  assert.match(
    own.site.agents[0] ?? '',
    /^lietuva-mcp-autoplius\/\d+\.\d+\.\d+ \(\+https:\/\/github\.com\/lietuva-mcp\/autoplius\)$/,
  )

  const hosted = await world({ LIETUVA_MCP_OPERATOR: 'selan.ai' })
  await hosted.client.call('autoplius_search', { query: 'nothing' })
  assert.match(
    hosted.site.agents[0] ?? '',
    /\(\+https:\/\/github\.com\/lietuva-mcp\/autoplius; operated by selan\.ai\)$/,
  )
})

test('an operator name that could forge the user agent stops the server at start', () => {
  for (const operator of ['', 'a b', 'x) Mozilla/5.0 (', 'x'.repeat(101)]) {
    assert.throws(() => configFrom({ LIETUVA_MCP_OPERATOR: operator }), /LIETUVA_MCP_OPERATOR/)
  }
})

test('a call the client cancels stops waiting for its turn', async () => {
  const { client } = await world()
  await client.call('autoplius_search', { query: 'nothing' })
  const pending = client.call('autoplius_search', { query: 'nothing' })
  await sleep(20)
  client.notify('notifications/cancelled', { requestId: 3 })
  const started = performance.now()
  const answer = await pending
  assert.equal(answer.isError, true)
  assert.ok(performance.now() - started < PACE_MS / 2, 'the cancelled call still waited its turn')
})

test('what is not JSON-RPC, or a method nobody serves, is an error and the server keeps serving', async () => {
  const { client } = await world()
  const unknown = await client.request('resources/list', {})
  assert.equal((unknown.error as { code: number }).code, -32601)
  client.send('{not json')
  const ping = await client.request('ping', {})
  assert.deepEqual(ping.result, {})
})

test('the version the server answers with is the one package.json publishes', async () => {
  const { readFile } = await import('node:fs/promises')
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  const { VERSION } = await import('#version')
  assert.equal(VERSION, pkg.version)
})
