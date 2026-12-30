// @vitest-environment jsdom
import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { InstallHint, _resetForTests } from '../src/ui/InstallHint'
const originalUserAgent = window.navigator.userAgent
const originalMaxTouchPoints = window.navigator.maxTouchPoints

function setUserAgent(userAgent: string): void {
  Object.defineProperty(window.navigator, 'userAgent', {
    configurable: true,
    value: userAgent,
  })
}

function setMaxTouchPoints(value: number): void {
  Object.defineProperty(window.navigator, 'maxTouchPoints', {
    configurable: true,
    value,
  })
}

function makeBeforeInstallPromptEvent(prompt: () => Promise<void>): Event & {
  prompt: () => Promise<void>
} {
  return Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt })
}

beforeEach(() => {
  _resetForTests()
  setMaxTouchPoints(0)
})

afterEach(() => {
  cleanup()
  _resetForTests()
  setUserAgent(originalUserAgent)
  setMaxTouchPoints(originalMaxTouchPoints)
})

it('shows Install Theo after beforeinstallprompt and calls prompt once on click', () => {
  setUserAgent('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36')
  const prompt = vi.fn().mockResolvedValue(undefined)
  const event = makeBeforeInstallPromptEvent(prompt)

  render(<InstallHint />)
  act(() => {
    window.dispatchEvent(event)
  })

  expect(event.defaultPrevented).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Install Theo' }))
  expect(prompt).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('button', { name: 'Install Theo' })).toBeNull()
})

it('retains beforeinstallprompt fired before mount', () => {
  setUserAgent('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36')
  const prompt = vi.fn().mockResolvedValue(undefined)
  const event = makeBeforeInstallPromptEvent(prompt)

  act(() => {
    window.dispatchEvent(event)
  })
  render(<InstallHint />)

  expect(event.defaultPrevented).toBe(true)
  expect(screen.getByRole('button', { name: 'Install Theo' })).toBeTruthy()
})

it('shows the Add to Home Screen instructions on iOS Safari', () => {
  setUserAgent(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  )

  render(<InstallHint />)

  expect(
    screen.getByText('Add Theo to your Home Screen: Share → Add to Home Screen'),
  ).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Install Theo' })).toBeNull()
})

it('shows the Add to Home Screen instructions on iPadOS with the default Mac UA', () => {
  setUserAgent(
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
  )
  setMaxTouchPoints(2)

  render(<InstallHint />)

  expect(
    screen.getByText('Add Theo to your Home Screen: Share → Add to Home Screen'),
  ).toBeTruthy()
})

it('hides Install Theo after appinstalled', () => {
  setUserAgent('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36')
  const prompt = vi.fn().mockResolvedValue(undefined)
  const event = makeBeforeInstallPromptEvent(prompt)

  render(<InstallHint />)
  act(() => {
    window.dispatchEvent(event)
  })
  expect(screen.getByRole('button', { name: 'Install Theo' })).toBeTruthy()

  act(() => {
    window.dispatchEvent(new Event('appinstalled'))
  })

  expect(screen.queryByRole('button', { name: 'Install Theo' })).toBeNull()
})

it('hides the button and contains a rejected prompt', async () => {
  setUserAgent('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36')
  const prompt = vi.fn().mockRejectedValue(new Error('Prompt already consumed'))
  const event = makeBeforeInstallPromptEvent(prompt)

  render(<InstallHint />)
  act(() => {
    window.dispatchEvent(event)
  })
  fireEvent.click(screen.getByRole('button', { name: 'Install Theo' }))

  await waitFor(() => {
    expect(screen.queryByRole('button', { name: 'Install Theo' })).toBeNull()
  })
  expect(prompt).toHaveBeenCalledTimes(1)
})

it('renders nothing on other browsers', () => {
  setUserAgent('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36')

  const { container } = render(<InstallHint />)

  expect(container.firstChild).toBeNull()
})
