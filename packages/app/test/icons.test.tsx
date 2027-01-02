// @vitest-environment jsdom
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AteIcon, PeeIcon, PooIcon, SleepIcon, WokeIcon } from '../src/ui/icons'

describe('warm icon set', () => {
  it('renders the icon set as decorative svg', () => {
    for (const Icon of [PeeIcon, PooIcon, AteIcon, WokeIcon, SleepIcon]) {
      const { container, unmount } = render(<Icon />)
      const svg = container.querySelector('svg')
      expect(svg).not.toBeNull()
      expect(svg?.getAttribute('aria-hidden')).toBe('true')
      expect(svg?.getAttribute('focusable')).toBe('false')
      unmount()
    }
  })

  it('accepts a size override', () => {
    const { container } = render(<PeeIcon size={17} />)
    const svg = container.querySelector('svg')
    expect(svg?.getAttribute('width')).toBe('17')
    expect(svg?.getAttribute('height')).toBe('17')
  })
})
