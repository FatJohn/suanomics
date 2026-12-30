import { describe, expect, it } from 'vitest'
import { pageTitle } from './title'

describe('pageTitle', () => {
  it('puts the site name first and says what the site is on the home page', () => {
    expect(pageTitle()).toBe('掐指連總經｜台股開盤前總經重點講義')
  })

  it('prefixes the page name', () => {
    expect(pageTitle('關於')).toBe('關於｜掐指連總經')
  })
})
