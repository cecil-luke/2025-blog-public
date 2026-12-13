import { expect, it, vi } from 'vitest'
import { useAuthStore } from '@/hooks/use-auth'
import { getAuthToken } from './auth'

vi.mock('./github-client', () => ({ getInstallationId: vi.fn(), createInstallationToken: vi.fn() }))

it('returns the editor to import mode if the login expires after reload without an in-memory key', async () => {
	const storage = new Map([['github_token', JSON.stringify({ token: 'test', expiresAt: 1 })]])
	vi.stubGlobal('sessionStorage', { getItem: (key: string) => storage.get(key) ?? null, removeItem: (key: string) => storage.delete(key) })
	try {
		useAuthStore.setState({ isAuth: true, privateKey: null })
		await expect(getAuthToken()).rejects.toThrow('重新导入')
		expect(useAuthStore.getState().isAuth).toBe(false)
		expect(storage.has('github_token')).toBe(false)
	} finally {
		vi.unstubAllGlobals()
		useAuthStore.setState(useAuthStore.getInitialState())
	}
})
