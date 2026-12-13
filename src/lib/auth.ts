import { createInstallationToken, getInstallationId } from './github-client'
import { signAppJwt } from './github-app-jwt'
import { type CachedToken, decideTokenAction, isTokenUsable, parseCachedToken, serializeCachedToken } from './token-cache'
import { GITHUB_CONFIG } from '@/consts'
import { useAuthStore } from '@/hooks/use-auth'
import { decrypt, encrypt } from './aes256-util'

const GITHUB_TOKEN_CACHE_KEY = 'github_token'
const GITHUB_PEM_CACHE_KEY = 'p_info'

function getTokenFromCache(): CachedToken | null {
	if (typeof sessionStorage === 'undefined') return null
	try {
		return parseCachedToken(sessionStorage.getItem(GITHUB_TOKEN_CACHE_KEY))
	} catch {
		return null
	}
}

function saveTokenToCache(token: CachedToken): void {
	if (typeof sessionStorage === 'undefined') return
	try {
		sessionStorage.setItem(GITHUB_TOKEN_CACHE_KEY, serializeCachedToken(token))
	} catch (error) {
		console.error('Failed to save token to cache:', error)
	}
}

export function clearTokenCache(): void {
	if (typeof sessionStorage === 'undefined') return
	try {
		sessionStorage.removeItem(GITHUB_TOKEN_CACHE_KEY)
	} catch (error) {
		console.error('Failed to clear token cache:', error)
	}
}

export async function getPemFromCache(): Promise<string | null> {
	if (typeof sessionStorage === 'undefined') return null
	try {
		// 解密缓存中的 pem
		const encryptedPem = sessionStorage.getItem(GITHUB_PEM_CACHE_KEY)
		if (!encryptedPem) return null
		return await decrypt(encryptedPem, GITHUB_CONFIG.ENCRYPT_KEY)
	} catch {
		return null
	}
}

export async function savePemToCache(pem: string): Promise<void> {
	if (typeof sessionStorage === 'undefined') return
	try {
		// 加密 pem 后存储
		const encryptedPem = await encrypt(pem, GITHUB_CONFIG.ENCRYPT_KEY)
		sessionStorage.setItem(GITHUB_PEM_CACHE_KEY, encryptedPem)
	} catch (error) {
		console.error('Failed to save pem to cache:', error)
	}
}

function clearPemCache(): void {
	if (typeof sessionStorage === 'undefined') return
	try {
		sessionStorage.removeItem(GITHUB_PEM_CACHE_KEY)
	} catch (error) {
		console.error('Failed to clear pem cache:', error)
	}
}

export function clearAllAuthCache(): void {
	clearTokenCache()
	clearPemCache()
}

export async function hasAuth(): Promise<boolean> {
	return isTokenUsable(getTokenFromCache()) || !!(await getPemFromCache())
}

/**
 * 统一的认证 Token 获取
 * 缓存的令牌快过期时，用内存里的私钥自动重签
 * @returns GitHub Installation Token
 */
export async function getAuthToken(): Promise<string> {
	const cached = getTokenFromCache()
	const privateKey = useAuthStore.getState().privateKey
	const action = decideTokenAction(cached, !!privateKey)

	if (action === 'use' && cached) return cached.token
	if (action === 'missing' || !privateKey) {
		// 页面停留期间令牌可能已到期；同步按钮状态，让下一次点击可以重新导入。
		useAuthStore.getState().clearAuth()
		throw new Error('登录已过期，请重新导入密钥')
	}

	const jwt = await signAppJwt(GITHUB_CONFIG.APP_ID, privateKey)
	const installationId = await getInstallationId(jwt, GITHUB_CONFIG.OWNER, GITHUB_CONFIG.REPO)
	const token = await createInstallationToken(jwt, installationId)
	saveTokenToCache(token)
	return token.token
}
