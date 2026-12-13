import { describe, expect, it } from 'vitest'
import { TOKEN_REFRESH_MARGIN_MS, decideTokenAction, isTokenUsable, parseCachedToken, serializeCachedToken } from './token-cache'

const NOW = 1_800_000_000_000

describe('parseCachedToken', () => {
	it('round-trips the JSON format', () => {
		const token = { token: 'ghs_abc', expiresAt: NOW + 3_600_000 }
		expect(parseCachedToken(serializeCachedToken(token))).toEqual(token)
	})

	it('reads a bare token string cached by older versions', () => {
		expect(parseCachedToken('ghs_legacy')).toEqual({ token: 'ghs_legacy', expiresAt: null })
	})

	it('ignores empty or corrupted values', () => {
		expect(parseCachedToken(null)).toBeNull()
		expect(parseCachedToken('')).toBeNull()
		expect(parseCachedToken('{oops')).toBeNull()
		expect(parseCachedToken('{"token":1,"expiresAt":2}')).toBeNull()
	})
})

describe('decideTokenAction', () => {
	const fresh = { token: 't', expiresAt: NOW + TOKEN_REFRESH_MARGIN_MS + 1000 }
	const nearlyExpired = { token: 't', expiresAt: NOW + 60_000 }
	const expired = { token: 't', expiresAt: NOW - 1 }
	const legacy = { token: 't', expiresAt: null }

	it('uses a token that is comfortably valid', () => {
		expect(decideTokenAction(fresh, true, NOW)).toBe('use')
		expect(decideTokenAction(fresh, false, NOW)).toBe('use')
	})

	it('re-signs early when the private key is in memory', () => {
		expect(decideTokenAction(nearlyExpired, true, NOW)).toBe('refresh')
		expect(decideTokenAction(expired, true, NOW)).toBe('refresh')
		expect(decideTokenAction(legacy, true, NOW)).toBe('refresh')
		expect(decideTokenAction(null, true, NOW)).toBe('refresh')
	})

	it('uses up the remaining lifetime when there is no private key', () => {
		expect(decideTokenAction(nearlyExpired, false, NOW)).toBe('use')
		expect(decideTokenAction(legacy, false, NOW)).toBe('use')
	})

	it('asks for the key once nothing usable is left', () => {
		expect(decideTokenAction(expired, false, NOW)).toBe('missing')
		expect(decideTokenAction(null, false, NOW)).toBe('missing')
	})

	it('isTokenUsable only rejects expired or missing tokens', () => {
		expect(isTokenUsable(nearlyExpired, NOW)).toBe(true)
		expect(isTokenUsable(legacy, NOW)).toBe(true)
		expect(isTokenUsable(expired, NOW)).toBe(false)
		expect(isTokenUsable(null, NOW)).toBe(false)
	})
})
