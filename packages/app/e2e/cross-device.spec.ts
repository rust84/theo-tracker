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

test('a log on one phone appears on the other in both directions', async ({ browser }) => {
  const contexts: BrowserContext[] = []

  try {
    const alice = await openDevice(browser, 'alice', contexts)
    const bob = await openDevice(browser, 'bob', contexts)

    await logToilet(alice, 'Poo')
    await expectOutsideEntry(bob, 'Poo')

    await logToilet(bob, 'Pee')
    await expectOutsideEntry(bob, 'Pee')
    await alice.reload()
    await expectOutsideEntry(alice, 'Pee')
  } finally {
    await Promise.all(contexts.map((context) => context.close()))
  }
})
