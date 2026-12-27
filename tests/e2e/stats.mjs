// Browser test for the Stats tab (Stage 6) and logging a shot before the GPS wakes up.
// Rounds, shots and course are made up; NOT real scores or real South Head geometry.
// Usage: npm run build && npm run test:e2e:stats
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import puppeteer from 'puppeteer-core'
import geodesic from 'geographiclib-geodesic'

const W = geodesic.Geodesic.WGS84
const ROOT = resolve(import.meta.dirname, '../..')
const SHOTS = join(ROOT, 'tests/e2e/screenshots')
const PORT = 4185
const BASE = process.env.BASE_PATH ?? '/'
const URL = `http://localhost:${PORT}${BASE}`
const IPHONE_15 = { width: 393, height: 852, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
const IPHONE_SE = { width: 375, height: 667, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
mkdirSync(SHOTS, { recursive: true })

const dest = ([lng, lat], bearing, m) => {
  const r = W.Direct(lat, lng, bearing, m)
  return [r.lon2, r.lat2]
}
const G = [174.3185, -36.5585]
const ring = Array.from({ length: 12 }, (_, i) => dest(G, i * 30, 11))
const feature = (id, kind, geometry, extra = {}) => ({
  id, kind, holes: [1], geometry, trust: 'traced-from-imagery', source: 'test', updatedAt: '2026-11-20T00:00:00Z', notes: '', ...extra,
})
const FEATURES = [
  feature('g', 'green', { type: 'Polygon', coordinates: [[...ring, ring[0]]] }),
  feature('t', 'tee', { type: 'Point', coordinates: dest(G, 200, 315) }, { teeId: 'white' }),
]

let failures = 0
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
  if (!ok) failures++
}
const settle = (ms = 400) => new Promise((r) => setTimeout(r, ms))

const server = spawn(join(ROOT, 'node_modules/.bin/vite'), ['preview', '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: 'pipe' })
await new Promise((res, rej) => {
  const t = setTimeout(() => rej(new Error('preview server did not start')), 20000)
  server.stdout.on('data', (d) => String(d).includes(String(PORT)) && (clearTimeout(t), res()))
})
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] })

try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  // GPS that only speaks when the test says so.
  await page.evaluateOnNewDocument(() => {
    const watchers = new Map()
    let id = 0
    Object.defineProperty(navigator, 'geolocation', {
      value: {
        watchPosition: (ok) => (watchers.set(++id, ok), id),
        clearWatch: (i) => watchers.delete(i),
        getCurrentPosition: () => {},
      },
    })
    window.__fix = ([longitude, latitude], ageMs = 0) =>
      watchers.forEach((ok) => ok({ coords: { longitude, latitude, accuracy: 4 }, timestamp: Date.now() - ageMs }))
  })
  await page.setViewport(IPHONE_15)
  const text = () => page.evaluate(() => document.body.innerText)
  const inner = (sel) => page.$eval(sel, (n) => n.innerText.replace(/\s+/g, ' '))
  const tap = async (selector, label) => {
    for (const el of await page.$$(selector)) {
      if ((await el.evaluate((n) => n.textContent.trim())).startsWith(label)) {
        await el.evaluate((n) => n.scrollIntoView({ block: 'center' }))
        await el.click()
        return settle()
      }
    }
    throw new Error(`No ${selector} "${label}"`)
  }
  const readData = () =>
    page.evaluate(async () => {
      const db = await new Promise((r) => (indexedDB.open('fairway-caddie').onsuccess = (e) => r(e.target.result)))
      const rec = await new Promise((r) => (db.transaction('kv').objectStore('kv').get('appData').onsuccess = (e) => r(e.target.result)))
      db.close()
      return rec.data
    })
  const writeData = (data) =>
    page.evaluate(async (data) => {
      const db = await new Promise((r) => (indexedDB.open('fairway-caddie').onsuccess = (e) => r(e.target.result)))
      const s = db.transaction('kv', 'readwrite').objectStore('kv')
      const rec = await new Promise((r) => (s.get('appData').onsuccess = (e) => r(e.target.result)))
      await new Promise((r) => (s.put({ ...rec, data }, 'appData').onsuccess = r))
      db.close()
    }, data)

  // 1. Nothing yet
  await page.goto(`${URL}#stats`, { waitUntil: 'networkidle0' })
  await page.waitForSelector('#stats-title')
  await settle(600)
  check((await text()).includes('Finish a round and your numbers show up here') && (await text()).includes('Nothing to go on yet'), 'with no rounds it says what to do')
  await page.screenshot({ path: join(SHOTS, '40-stats-empty.png'), fullPage: true })

  // 2. Six made-up rounds. The 7 iron really finishes about 131 m; the bag says it carries 140.
  const data = await readData()
  const club = (s) => data.bag.find((c) => c.name.includes(s))
  Object.assign(club('7 Iron'), { carryM: 140, roughM: null })
  data.profile.usualTees = 'white'
  data.courseMaps[0].features = FEATURES
  const pars = [4, 3, 4, 3, 5, 5, 4, 5, 4, 3, 4, 4, 3, 4, 4, 4, 5, 4] // South Head's white card
  const TEE = dest(G, 200, 315)
  const OVER = [22, 19, 20, 17, 9, 15]
  data.rounds = OVER.map((over, r) => {
    const played = r === 4 ? 9 : 18
    const holes = pars.map((par, i) => {
      if (i >= played) return { hole: i + 1, strokes: null, putts: null, penalties: 0, fairway: null }
      const extra = Math.floor(over / played) + ((i * 5 + r) % played < over % played ? 1 : 0)
      const penalties = i === 6 ? 1 : 0
      return { hole: i + 1, strokes: par + extra + penalties, putts: (i + r) % 6 === 0 ? 3 : 2, penalties, fairway: par === 3 ? null : ['hit', 'right', 'hit', 'left', 'right'][(i + r) % 5] }
    })
    const shots = [125, 129, 133, 137].map((m, i) => {
      const line = 20 + (i % 2 ? 3 : -4)
      return {
        id: `s${r}-${i}`, hole: 1, clubId: club('7 Iron').id, clubName: club('7 Iron').name, at: '2026-12-01T00:00:00Z',
        from: { point: TEE, accuracyM: 4 }, to: { point: dest(TEE, line, m + r / 2), accuracyM: 4 }, toBy: 'marked', result: 'ok', aim: dest(TEE, 20, 140),
      }
    })
    const day = `2026-12-${String(2 + r * 4).padStart(2, '0')}`
    return { id: `r${r}`, courseId: 'south-head', teeId: 'white', startedAt: `${day}T00:00:00Z`, finishedAt: `${day}T04:00:00Z`, holes, shots }
  })
  data.rounds[5].shots.push({ ...data.rounds[5].shots[0], id: 'one-off', clubId: club('9 Iron').id, clubName: club('9 Iron').name })
  await writeData(data)
  await page.reload({ waitUntil: 'networkidle0' })
  await page.waitForSelector('[data-testid="scoring"]')
  await settle(500)

  check((await inner('[data-testid="scoring"]')).startsWith('Per 18 holes +'), `scoring shows (${await inner('[data-testid="scoring"]')})`)
  check((await page.$$('[data-testid="trend"] li')).length === 6 && (await inner('[data-testid="trend"]')).includes('*'), 'a bar for each round, with the 9-hole one marked')
  check((await inner('[data-testid="breakdown"]')).startsWith('Getting to the green'), `shots are split up, biggest first (${await inner('[data-testid="breakdown"]')})`)
  check((await inner('[data-testid="worst-holes"]')).includes('7 par '), 'the costliest holes are listed')
  await page.screenshot({ path: join(SHOTS, '41-stats-iphone15.png'), fullPage: true })

  // 3. The bag only changes when you say so
  const card = await inner('[data-testid="suggestion"]')
  check(/7 Iron finishes about 13[12] m on the course \(24 good shots\)/.test(card) && card.includes('no total'), `it suggests the real distance (${card})`)
  check((await inner('[data-testid="carry-warning"]')).includes('flying 140 m'), 'and warns the carry is too long')
  check((await inner('[data-testid="learned-clubs"]')).includes('4 more'), 'a club with one shot says it needs 4 more')
  check((await readData()).bag.find((c) => c.name.includes('7 Iron')).totalM === null, 'nothing in the bag has changed yet')
  await tap('[data-testid="suggestion"] button', 'Not now')
  await page.reload({ waitUntil: 'networkidle0' })
  await page.waitForSelector('[data-testid="learned-clubs"]')
  await settle(600)
  check(!(await page.$('[data-testid="suggestion"]')), '"Not now" sticks after reopening')
  await page.evaluate(async () => {
    const db = await new Promise((r) => (indexedDB.open('fairway-caddie').onsuccess = (e) => r(e.target.result)))
    await new Promise((r) => (db.transaction('kv', 'readwrite').objectStore('kv').delete('setting:dismissedSuggestions').onsuccess = r))
    db.close()
  })
  await page.reload({ waitUntil: 'networkidle0' })
  await page.waitForSelector('[data-testid="suggestion"]')
  await tap('[data-testid="suggestion"] button', 'Use')
  await settle()
  const iron = (await readData()).bag.find((c) => c.name.includes('7 Iron'))
  check(iron.totalM > 130 && iron.totalM < 133 && iron.carryM === 140, `Use sets the total (${iron.totalM}) and leaves the carry alone (${iron.carryM})`)
  check(!(await page.$('[data-testid="suggestion"]')), 'and the suggestion goes away')

  // 4. Questions
  const ask = async (q) => {
    await page.type('#golf-input', q)
    await page.keyboard.press('Enter')
    await settle(200)
    return page.$$eval('[data-testid="golf-answer"]', (ns) => ns.at(-1).textContent)
  }
  let a = await ask('how did I go?')
  check(/^Your round on .*through 18, \+/.test(a), `"how did I go" (${a})`)
  a = await ask('what cost me shots')
  check(a.includes('Shots dropped:'), `"what cost me shots" (${a})`)
  a = await ask('how far do i hit my 7 iron')
  check(/On the course it finishes about 13/.test(a), `"how far do I hit my 7 iron" (${a})`)
  await page.screenshot({ path: join(SHOTS, '42-stats-chat.png'), fullPage: true })

  await page.setViewport(IPHONE_SE)
  await settle()
  check((await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0, 'Stats fits an iPhone SE')
  await page.screenshot({ path: join(SHOTS, '43-stats-iphoneSE.png'), fullPage: true })
  await page.setViewport(IPHONE_15)

  // 5. Unlock at the ball and tap straight away: the old position is never used, the new one is added
  await tap('.tab', 'Round')
  await tap('button', 'Start round')
  await tap('.tab', 'Caddie')
  await tap('button', 'Turn on GPS')
  const at = (m) => dest(G, 200, m)
  await page.evaluate((p) => window.__fix(p), TEE)
  await page.waitForSelector('[data-testid="log-pick"]')
  await settle()
  await page.tap('[data-testid="log-pick"]')
  await settle()
  await page.evaluate((p) => window.__fix(p, 60000), TEE) // the last reading is a minute old
  await settle()
  await page.tap('[data-testid="log-pick"]')
  await settle()
  check((await inner('[data-testid="shot-flash"]')).includes('GPS catches up'), 'logging on an old position waits for a new one')
  await page.evaluate((p) => window.__fix(p), at(115))
  await settle()
  check((await inner('[data-testid="shot-flash"]')).includes('position added'), 'the first new reading is added to the shot')
  check(/200 m/.test(await inner('.shot-line')), `and the shot before gets its distance (${await inner('.shot-line')})`)
  await settle(500)
  const live = (await readData()).rounds.at(-1).shots
  check(Boolean(live[0].aim) && live.length === 2, "the caddie's aim is kept with its own club")

  // 6. A tap just before the phone is put away is saved
  await tap('.shot-buttons button', 'Score')
  await page.evaluate(() => {
    document.querySelector('[aria-label="Score up"]').click()
    return new Promise((r) => setTimeout(() => (window.dispatchEvent(new Event('pagehide')), r()), 20))
  })
  await settle(100)
  check((await readData()).rounds.at(-1).holes[0].strokes === 4, 'a score tapped as the phone goes away is saved')

  // 7. A round left open from another day
  const d2 = await readData()
  d2.rounds.at(-1).startedAt = '2026-12-01T00:00:00Z'
  await writeData(d2)
  await page.reload({ waitUntil: 'networkidle0' })
  await tap('.tab', 'Caddie')
  check((await text()).includes('is still open'), 'a forgotten round is pointed out')

  // 8. A handicap typo can't get in, and damaged data doesn't take the rest with it
  await page.click('button[aria-label="Settings"]')
  await page.waitForSelector('input[name="handicap"]')
  await page.type('input[name="handicap"]', '144')
  await settle(500)
  check((await text()).includes('Has to be 54 or under') && (await readData()).profile.handicap === 14, 'a handicap of 144 is refused')
  const d3 = await readData()
  d3.profile.handicap = 144
  await writeData(d3)
  await page.reload({ waitUntil: 'networkidle0' })
  await page.waitForSelector('.banner')
  await settle(500)
  check((await text()).includes('Everything else is here') && (await readData()).rounds.length === 7, 'damaged data: all 7 rounds are still there')

  check(errors.length === 0, `no console errors${errors.length ? ': ' + errors.join(' | ') : ''}`)
} catch (e) {
  console.error(e)
  failures++
} finally {
  await browser.close()
  server.kill()
}
console.log(failures === 0 ? '\nAll stats checks passed.' : `\n${failures} stats check(s) failed.`)
process.exit(failures === 0 ? 0 : 1)
