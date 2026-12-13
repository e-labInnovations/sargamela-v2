import { describe, expect, it } from 'vitest'

import { assertTestDatabase, getDatabaseName } from '../e2e/helpers/testDatabase'

const url = (name: string, suffix = '') =>
  `postgres://postgres:password@127.0.0.1:5432/${name}${suffix}`

describe('e2e database guard', () => {
  it('allows test and scratch databases', () => {
    expect(assertTestDatabase(url('sargamela_test'))).toBe('sargamela_test')
    expect(assertTestDatabase(url('sargamela_scratch_e2e'))).toBe('sargamela_scratch_e2e')
  })

  it('refuses sargamela_v2 and other names', () => {
    expect(() => assertTestDatabase(url('sargamela_v2'))).toThrow(/sargamela_v2/)
    expect(() => assertTestDatabase(url('sargamela'))).toThrow(/refusing/)
    expect(() => assertTestDatabase(url('x_sargamela_test'))).toThrow(/refusing/)
  })

  it('parses the name from a URL with a query string', () => {
    expect(getDatabaseName(url('sargamela_test', '?sslmode=disable'))).toBe('sargamela_test')
    expect(assertTestDatabase(url('sargamela_scratch_a', '?sslmode=disable'))).toBe(
      'sargamela_scratch_a',
    )
    expect(() => assertTestDatabase(url('sargamela_v2', '?x=sargamela_test'))).toThrow(
      /sargamela_v2/,
    )
  })

  it('refuses a missing or malformed URL', () => {
    expect(() => assertTestDatabase(undefined)).toThrow(/not set/)
    expect(() => assertTestDatabase('not a url')).toThrow(/valid URL/)
  })
})
