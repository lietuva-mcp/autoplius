import type { ServerResponse } from 'node:http'
import { Site } from '#autoplius/site'
import { configFrom } from '#config'
import { serverFor } from '#serve'
import { Client } from '#test/client'
import { FakeSite, html, redirect } from '#test/fake-site'

type Result = {
  id: string
  href: string
  summary: string
  price: string
  reserved: boolean
  /** The price before a discount, struck through beside the asking price. */
  was?: string
}

/** One search result as Autoplius renders it: the summary row before the link, the price inside it. */
function result({ id, href, summary, price, reserved, was }: Result): string {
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
                ${was === undefined ? `${price} &euro;` : discounted(price, was)}

                            </strong></div></a>`
}

/** A discounted car's price as Autoplius renders it, the old one after it. */
function discounted(price: string, was: string): string {
  const now = price === '' ? '' : `${price} &euro;`
  return `<span class="promotion">
                    <span class="promo-price">
                        ${now}
                    </span>
                </span>
                <span class="strike">
                    <span>
                        ${was} &euro;
                    </span>
                </span>`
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

export const GOLF: Car = {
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

export type World = { client: Client; site: FakeSite; elsewhere: FakeSite }

const worlds: World[] = []

/** Closes every world a test made; each test file runs it after each test. */
export async function closeWorlds(): Promise<void> {
  for (const world of worlds.splice(0)) {
    await world.client.close()
    await world.site.close()
    await world.elsewhere.close()
  }
}

/** The server under test, over a fake of the site; elsewhere is another origin a redirect must never reach. */
export async function world(env: Record<string, string> = {}): Promise<World> {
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
      case '/skelbimai/bare-88888888.html':
        return html(
          response,
          carPage(
            { ...GOLF, location: '', description: '', reserved: false, parameters: [] },
            '88888888',
          ),
        )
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
    case 'lexus':
      return html(
        response,
        result({
          id: '33204728',
          href: `${origin}/skelbimai/lexus-rx-450h-33204728.html`,
          summary: 'Lexus RX 450h, 2019-04, Visureigis, Vilnius',
          price: '45 900',
          reserved: false,
        }) +
          result({
            id: '33149554',
            href: `${origin}/skelbimai/lexus-rx-450h-33149554.html`,
            summary: 'Lexus RX 450h, 2024-01, Visureigis, Kaunas',
            price: '81 044',
            was: '95 866',
            reserved: false,
          }),
      )
    case 'blank discount':
      return html(
        response,
        result({
          id: '33149554',
          href: `${origin}/skelbimai/lexus-rx-450h-33149554.html`,
          summary: 'Lexus RX 450h, 2024-01, Visureigis, Kaunas',
          price: '',
          was: '95 866',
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
