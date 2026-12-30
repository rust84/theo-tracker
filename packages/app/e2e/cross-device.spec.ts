import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'

const appUrl = 'http://localhost:4173'
const syncTimeout = 5000

async function openDevice(
  browser: Browser,
  sub: 'alice' | 'bob',
  contexts: BrowserContext[],
): Promise<Page> {
  const context = await browser.newContext({ baseURL: appUrl })
  contexts.push(context)
  const page = await context.newPage()
  const response = await page.goto(`/auth/bypass?sub=${sub}`)
  if (response === null) throw new Error(`No response from bypass for ${sub}`)

  expect(response.status()).toBe(200)
  await expect(page).toHaveURL(`${appUrl}/`)
  await expect(page.getByRole('button', { name: 'Poo', exact: true })).toBeVisible()
  return page
}

async function logToilet(page: Page, kind: 'Pee' | 'Poo'): Promise<void> {
  await page.getByRole('button', { name: kind, exact: true }).click()
  await page.getByRole('button', { name: 'Outside', exact: true }).click()
}

async function expectOutsideEntry(page: Page, kind: 'Pee' | 'Poo'): Promise<void> {
  const entry = page
    .getByRole('region', { name: 'Timeline' })
    .getByRole('button', { name: new RegExp(kind) })
  await expect(entry).toBeVisible({ timeout: syncTimeout })

  const place = entry.getByText('Outside', { exact: true })
  await expect(place).toBeVisible()
  await expect(place).toHaveClass(/bg-green-600/)
}

test('poo propagation, pee propagation + reload, delete propagation, and re-login shell assertion', async ({ browser }) => {
  const contexts: BrowserContext[] = []

  try {
    const alice = await openDevice(browser, 'alice', contexts)
    const bob = await openDevice(browser, 'bob', contexts)

    await test.step('poo propagates from alice to bob', async () => {
      await logToilet(alice, 'Poo')
      await expectOutsideEntry(bob, 'Poo')
    })

    await test.step('pee propagates from bob to alice after reload', async () => {
      await logToilet(bob, 'Pee')
      await expectOutsideEntry(bob, 'Pee')
      await alice.reload()
      await expectOutsideEntry(alice, 'Pee')
    })

    await test.step('delete propagates to both timelines', async () => {
      const alicePooEntry = alice
        .getByRole('region', { name: 'Timeline' })
        .getByRole('button', { name: /Poo/ })
      await alicePooEntry.click()
      await alice.getByRole('button', { name: 'Delete', exact: true }).click()
      await alice.getByRole('button', { name: 'Confirm delete?', exact: true }).click()

      await expect(alicePooEntry).toHaveCount(0, { timeout: syncTimeout })
      const bobPooEntry = bob
        .getByRole('region', { name: 'Timeline' })
        .getByRole('button', { name: /Poo/ })
      await expect(bobPooEntry).toHaveCount(0, { timeout: syncTimeout })
    })

    await test.step('auth navigation is not served the app shell after cookies are cleared', async () => {
      await alice.context().clearCookies()
      const response = await alice.goto('/auth/login')

      expect(response?.status()).not.toBe(200)
      await expect(alice.getByRole('button', { name: 'Poo', exact: true })).not.toBeVisible({
        timeout: 1000,
      })
    })
  } finally {
    await Promise.all(contexts.map((context) => context.close()))
  }
})
