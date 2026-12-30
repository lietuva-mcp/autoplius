import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { PRODUCTION, Site } from '#autoplius/site'
import { configFrom } from '#config'
import { BusyError } from '#errors/busy-error'
import { ConfigError } from '#errors/config-error'
import { PACE_MS, Pacer } from '#site/pacer'
import { fieldOf, tableRows, withoutDate } from '#test/markdown'
import { closeWorlds, world } from '#test/world'

afterEach(closeWorlds)

test('a search answers each car once, with its summary, price, reservation and page', async () => {
  const { client, site } = await world()
  const answer = await client.call('autoplius_search', { query: 'golf' })
  assert.equal(answer.isError, false, answer.text)
  assert.equal(
    withoutDate(answer.text),
    [
      '## autoplius.lt: "golf", 2 of 10',
      '',
      '| ID | Summary | Price | Reserved | Link |',
      '| --- | --- | --- | --- | --- |',
      '| 30358103 | Volkswagen Golf, 2019-06, Universalas, Dyzelinas, Automatinė, 1.6 l, 110 kW, 225 000 km, ' +
        `Kaunas | 6 000 € | yes | [open](${site.origin}/skelbimai/volkswagen-golf-2019-dyzelinas-30358103.html) |`,
      '| 33204728 | Volkswagen Golf, 2013-04, Hečbekas, Benzinas, Automatinė, 164 600 km, Vilnius | 6 300 € | ' +
        `no | [open](${site.origin}/skelbimai/volkswagen-golf-2013-benzinas-33204728.html) |`,
      '',
      '_Source: autoplius.lt, public pages, read DATE._',
    ].join('\n'),
  )
})

test('a discounted car is answered at its asking price, beside the ordinary ones', async () => {
  const { client } = await world()
  const answer = await client.call('autoplius_search', { query: 'lexus' })
  assert.equal(answer.isError, false, answer.text)
  assert.match(answer.text, /^\| 33204728 \| .* \| 45 900 € \| no \|/m)
  assert.match(answer.text, /^\| 33149554 \| .* \| 81 044 € \| no \|/m)
  assert.doesNotMatch(answer.text, /95 866/)
})

test('a discount with no readable asking price is an error, never the old price', async () => {
  const { client } = await world()
  const answer = await client.call('autoplius_search', { query: 'blank discount' })
  assert.equal(answer.isError, true, answer.text)
  assert.match(answer.text, /not one these tools can read/)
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
  assert.match(
    answer.text,
    /^## autoplius\.lt: "golf", 3000 to 8000 €, registered 2012 to 2016, up to 250000 km, price low to high, 2 of 10$/m,
  )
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

test('no results is one sentence saying what was searched, not an error', async () => {
  const { client } = await world()
  const answer = await client.call('autoplius_search', { query: 'nothing' })
  assert.equal(answer.isError, false)
  assert.equal(
    withoutDate(answer.text),
    'No cars for "nothing" on autoplius.lt.\n\n_Source: autoplius.lt, public pages, read DATE._',
  )
  const bounded = await client.call('autoplius_search', {
    query: 'nothing',
    min_price: 500,
    year_to: 2005,
  })
  assert.match(
    bounded.text,
    /^No cars for "nothing" on autoplius\.lt, from 500 €, registered up to 2005\.$/m,
  )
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
    tableRows(answer.text).map(([id]) => id),
    ['30358103'],
  )
  assert.match(answer.text, /^## autoplius\.lt: "golf", 1 of 1$/m)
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
  assert.equal(
    withoutDate(answer.text),
    [
      '## Volkswagen Golf, 1.6 l., universalas 2019-06 m. (30358103)',
      '',
      '**Price:** 6 000 €',
      '**Location:** Kaunas, Lietuva',
      '**Reserved:** yes',
      `**Link:** [open](${site.origin}/skelbimai/volkswagen-golf-30358103.html)`,
      '',
      '### Parameters',
      '',
      '| Parameter | Value |',
      '| --- | --- |',
      '| Rida | 225 000 km |',
      '| Variklis | 1598 cm³, 150 AG (110kW) |',
      '| Spalva | Raudona / vyšninė |',
      '',
      '### Description',
      '',
      '> Rida tikra.',
      '> Nauji stabdžių diskai & kaladėlės.',
      '',
      '_Source: autoplius.lt, public pages, read DATE._',
    ].join('\n'),
  )
  assert.doesNotMatch(answer.text, /37060000000|600 00000/)
})

test("an item follows the site's redirect to the same car", async () => {
  const { client, site } = await world()
  const answer = await client.call('autoplius_item', {
    link: `${site.origin}/skelbimai/old-slug-30358103.html`,
  })
  assert.equal(answer.isError, false, answer.text)
  assert.equal(
    fieldOf(answer.text, 'Link'),
    `[open](${site.origin}/skelbimai/volkswagen-golf-30358103.html)`,
  )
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
  assert.ok(
    answer.text.includes(
      '### Description\n\n' +
        '> 2019 m., 225 000 km, 1598 cm³, kaina 6000 €, VIN WVWZZZAUZKP012345\n' +
        '> Tel [phone removed], [phone removed] arba [phone removed]\n' +
        '> Rašykite [email removed]; skambinkite [phone removed] arba [phone removed], [phone removed]. Kaina ' +
        '6000 2019 m., TA iki 08.05.2026\n> Tel. [phone removed], [phone removed]\n\n_Source:',
    ),
    answer.text,
  )
})

test('what a listing page leaves out reads as missing, never as empty', async () => {
  const { client, site } = await world()
  const answer = await client.call('autoplius_item', {
    link: `${site.origin}/skelbimai/bare-88888888.html`,
  })
  assert.equal(answer.isError, false, answer.text)
  assert.equal(fieldOf(answer.text, 'Location'), '—')
  assert.equal(fieldOf(answer.text, 'Reserved'), 'no')
  assert.match(answer.text, /### Parameters\n\n—\n\n### Description\n\n—\n/)
})

test('no answer is JSON', async () => {
  const { client, site } = await world()
  for (const [tool, args] of [
    ['autoplius_search', { query: 'golf' }],
    ['autoplius_search', { query: 'nothing' }],
    ['autoplius_item', { link: `${site.origin}/skelbimai/volkswagen-golf-30358103.html` }],
  ] as const) {
    const answer = await client.call(tool, args)
    assert.equal(answer.isError, false, answer.text)
    assert.throws(() => JSON.parse(answer.text), SyntaxError, `${tool} answered JSON`)
  }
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
