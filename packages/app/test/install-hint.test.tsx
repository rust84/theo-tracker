// @vitest-environment jsdom
import React from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { InstallHint } from '../src/ui/InstallHint'

const originalUserAgent = window.navigator.userAgent

function setUserAgent(userAgent: string): void {
  Object.defineProperty(window.navigator, 'userAgent', {
    configurable: true,
    value: userAgent,
  })
}

afterEach(() => {
  cleanup()
  setUserAgent(originalUserAgent)
})

it('shows Install Theo after beforeinstallprompt and calls prompt on click', () => {
  setUserAgent('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36')
  const prompt = vi.fn().mockResolvedValue(undefined)
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt })

  render(<InstallHint />)
  act(() => {
    window.dispatchEvent(event)
  })

  fireEvent.click(screen.getByRole('button', { name: 'Install Theo' }))
  expect(prompt).toHaveBeenCalledTimes(1)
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

it('renders nothing on other browsers', () => {
  setUserAgent('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36')

  const { container } = render(<InstallHint />)

  expect(container.firstChild).toBeNull()
})
