export type CachedToken = {
	token: string
	/** 毫秒时间戳；null 表示旧版本缓存，不知道何时过期 */
	expiresAt: number | null
}

/** 令牌剩余有效期不足这个时间就重签，避免一次发布做到一半过期 */
export const TOKEN_REFRESH_MARGIN_MS = 5 * 60 * 1000

export function serializeCachedToken(token: CachedToken): string {
	return JSON.stringify(token)
}

export function parseCachedToken(raw: string | null): CachedToken | null {
	if (!raw) return null
	if (!raw.startsWith('{')) return { token: raw, expiresAt: null }
	try {
		const parsed = JSON.parse(raw)
		if (parsed && typeof parsed.token === 'string' && (typeof parsed.expiresAt === 'number' || parsed.expiresAt === null)) {
			return { token: parsed.token, expiresAt: parsed.expiresAt }
		}
	} catch {
		// 损坏的缓存按没有处理
	}
	return null
}

export function isTokenUsable(cached: CachedToken | null, now = Date.now()): boolean {
	return !!cached && (cached.expiresAt === null || cached.expiresAt > now)
}

/**
 * use：直接用缓存的令牌；refresh：用内存里的私钥重签；missing：没有可用令牌，需要导入密钥。
 * 有私钥时宁可提前重签，没有私钥时尽量把剩下的有效期用完。
 */
export function decideTokenAction(cached: CachedToken | null, hasPrivateKey: boolean, now = Date.now()): 'use' | 'refresh' | 'missing' {
	if (cached && cached.expiresAt !== null && cached.expiresAt - now > TOKEN_REFRESH_MARGIN_MS) return 'use'
	if (hasPrivateKey) return 'refresh'
	return isTokenUsable(cached, now) ? 'use' : 'missing'
}
