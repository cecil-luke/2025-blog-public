'use client'

import { useAuthStore } from '@/hooks/use-auth'
import { markPendingRedeploy } from '@/lib/stale-client'
import { toast } from 'sonner'

export const GH_API = 'https://api.github.com'

/** JWT 被拒：私钥或 App ID 不对，只能重新导入密钥。 */
function handleJwt401Error(): void {
	if (typeof sessionStorage === 'undefined') return
	try {
		useAuthStore.getState().clearAuth()
	} catch (error) {
		console.error('Failed to clear auth cache:', error)
	}
}

/** 安装令牌被拒：丢掉缓存的令牌；内存里还有私钥时，下次操作会自动重签。 */
function handle401Error(): void {
	if (typeof sessionStorage === 'undefined') return
	try {
		const { privateKey, invalidateToken, clearAuth } = useAuthStore.getState()
		if (privateKey) {
			invalidateToken()
			toast.error('GitHub 令牌已失效，请重试一次')
		} else {
			clearAuth()
		}
	} catch (error) {
		console.error('Failed to clear auth cache:', error)
	}
}

function handle422Error(): void {
	toast.error('操作太快了，请操作慢一点')
}

export function toBase64Utf8(input: string): string {
	return btoa(unescape(encodeURIComponent(input)))
}

export async function getInstallationId(jwt: string, owner: string, repo: string): Promise<number> {
	const res = await fetch(`${GH_API}/repos/${owner}/${repo}/installation`, {
		headers: {
			Authorization: `Bearer ${jwt}`,
			Accept: 'application/vnd.github+json',
			'X-GitHub-Api-Version': '2022-11-28'
		}
	})
	if (res.status === 401) handleJwt401Error()
	if (res.status === 422) handle422Error()
	if (!res.ok) throw new Error(`installation lookup failed: ${res.status}`)
	const data = await res.json()
	return data.id
}

export type InstallationToken = {
	token: string
	/** 毫秒时间戳；GitHub 安装令牌有效期 1 小时 */
	expiresAt: number
}

export async function createInstallationToken(jwt: string, installationId: number): Promise<InstallationToken> {
	const res = await fetch(`${GH_API}/app/installations/${installationId}/access_tokens`, {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${jwt}`,
			Accept: 'application/vnd.github+json',
			'X-GitHub-Api-Version': '2022-11-28'
		}
	})
	if (res.status === 401) handleJwt401Error()
	if (res.status === 422) handle422Error()
	if (!res.ok) throw new Error(`create token failed: ${res.status}`)
	const data = await res.json()
	const expiresAt = Date.parse(data.expires_at)
	return { token: data.token as string, expiresAt: Number.isFinite(expiresAt) ? expiresAt : Date.now() + 55 * 60 * 1000 }
}

// Batch commit APIs

export class GitFastForwardError extends Error {
	constructor(message = 'Update is not a fast forward') {
		super(message)
		this.name = 'GitFastForwardError'
	}
}

export function isGitFastForwardError(error: unknown): boolean {
	return error instanceof GitFastForwardError
}

export async function withGitFastForwardRetry<T>(run: () => Promise<T>, options?: { retries?: number; onRetry?: (attempt: number) => void }): Promise<T> {
	const retries = options?.retries ?? 3
	let lastError: unknown
	for (let attempt = 1; attempt <= retries; attempt++) {
		try {
			return await run()
		} catch (error) {
			lastError = error
			if (!isGitFastForwardError(error) || attempt === retries) throw error
			options?.onRetry?.(attempt + 1)
			await new Promise(resolve => setTimeout(resolve, 400 * attempt))
		}
	}
	throw lastError
}

export async function getRef(token: string, owner: string, repo: string, ref: string): Promise<{ sha: string }> {
	// GitHub CORS 不允许 Cache-Control；用 query 绕过中间代理/CDN 对 GET ref 的短缓存。
	const res = await fetch(`${GH_API}/repos/${owner}/${repo}/git/ref/${encodeURIComponent(ref)}?ts=${Date.now()}`, {
		cache: 'no-store',
		headers: {
			Authorization: `Bearer ${token}`,
			Accept: 'application/vnd.github+json',
			'X-GitHub-Api-Version': '2022-11-28'
		}
	})
	if (res.status === 401) handle401Error()
	if (res.status === 422) handle422Error()
	if (!res.ok) throw new Error(`get ref failed: ${res.status}`)
	const data = await res.json()
	return { sha: data.object.sha }
}

export type TreeItem = {
	path: string
	mode: '100644' | '100755' | '040000' | '160000' | '120000'
	type: 'blob' | 'tree' | 'commit'
	content?: string
	sha?: string | null
}

export async function createTree(token: string, owner: string, repo: string, tree: TreeItem[], baseTree?: string): Promise<{ sha: string }> {
	const res = await fetch(`${GH_API}/repos/${owner}/${repo}/git/trees`, {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${token}`,
			Accept: 'application/vnd.github+json',
			'X-GitHub-Api-Version': '2022-11-28',
			'Content-Type': 'application/json'
		},
		body: JSON.stringify({ tree, base_tree: baseTree })
	})
	if (res.status === 401) handle401Error()
	if (res.status === 422) handle422Error()
	if (!res.ok) throw new Error(`create tree failed: ${res.status}`)
	const data = await res.json()
	return { sha: data.sha }
}

export async function createCommit(token: string, owner: string, repo: string, message: string, tree: string, parents: string[]): Promise<{ sha: string }> {
	const res = await fetch(`${GH_API}/repos/${owner}/${repo}/git/commits`, {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${token}`,
			Accept: 'application/vnd.github+json',
			'X-GitHub-Api-Version': '2022-11-28',
			'Content-Type': 'application/json'
		},
		body: JSON.stringify({ message, tree, parents })
	})
	if (res.status === 401) handle401Error()
	if (res.status === 422) handle422Error()
	if (!res.ok) throw new Error(`create commit failed: ${res.status}`)
	const data = await res.json()
	return { sha: data.sha }
}

export async function updateRef(token: string, owner: string, repo: string, ref: string, sha: string, force = false): Promise<void> {
	const res = await fetch(`${GH_API}/repos/${owner}/${repo}/git/refs/${encodeURIComponent(ref)}`, {
		method: 'PATCH',
		headers: {
			Authorization: `Bearer ${token}`,
			Accept: 'application/vnd.github+json',
			'X-GitHub-Api-Version': '2022-11-28',
			'Content-Type': 'application/json'
		},
		body: JSON.stringify({ sha, force })
	})
	if (res.status === 401) handle401Error()
	if (res.status === 422) {
		const body = await res.json().catch(() => null)
		const message = body && typeof body === 'object' && 'message' in body ? String((body as { message?: string }).message || '') : ''
		if (message.toLowerCase().includes('fast forward')) {
			throw new GitFastForwardError(message)
		}
		handle422Error()
		throw new Error(`update ref failed: 422 ${message}`.trim())
	}
	if (!res.ok) throw new Error(`update ref failed: ${res.status}`)
	markPendingRedeploy()
}

export async function readTextFileFromRepo(token: string, owner: string, repo: string, path: string, ref: string): Promise<string | null> {
	const res = await fetch(`${GH_API}/repos/${owner}/${repo}/contents/${encodeURIComponent(path)}?ref=${encodeURIComponent(ref)}&ts=${Date.now()}`, {
		cache: 'no-store',
		headers: {
			Authorization: `Bearer ${token}`,
			Accept: 'application/vnd.github+json',
			'X-GitHub-Api-Version': '2022-11-28'
		}
	})
	if (res.status === 401) handle401Error()
	if (res.status === 422) handle422Error()
	if (res.status === 404) return null
	if (!res.ok) throw new Error(`read file failed: ${res.status}`)
	// 只有 404 表示不存在。目录、超出 Contents API 限制的文件和损坏的响应不能当作空文件。
	const data = await res.json()
	if (data?.type !== 'file' || data.encoding !== 'base64') throw new Error(`${path} 不是可读取的 Base64 文件`)
	if (typeof data.content !== 'string') throw new Error(`${path} 响应缺少文件内容`)
	if (!data.content.trim()) throw new Error(`${path} 文件内容为空`)
	try {
		const bytes = Uint8Array.from(atob(data.content), char => char.charCodeAt(0))
		if (data.size !== undefined && bytes.length !== data.size) throw new Error('size mismatch')
		return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
	} catch {
		throw new Error(`${path} 文件不完整或 Base64 / UTF-8 编码异常`)
	}
}

export async function listRepoFilesRecursive(token: string, owner: string, repo: string, path: string, ref: string): Promise<string[]> {
	async function fetchPath(targetPath: string): Promise<string[]> {
		const res = await fetch(`${GH_API}/repos/${owner}/${repo}/contents/${encodeURIComponent(targetPath)}?ref=${encodeURIComponent(ref)}`, {
			headers: {
				Authorization: `Bearer ${token}`,
				Accept: 'application/vnd.github+json',
				'X-GitHub-Api-Version': '2022-11-28'
			}
		})
		if (res.status === 401) handle401Error()
		if (res.status === 422) handle422Error()
		if (res.status === 404) return []
		if (!res.ok) throw new Error(`read directory failed: ${res.status}`)
		const data: any = await res.json()
		if (Array.isArray(data)) {
			const files: string[] = []
			for (const item of data) {
				if (item.type === 'file') {
					files.push(item.path)
				} else if (item.type === 'dir') {
					const nested = await fetchPath(item.path)
					files.push(...nested)
				}
			}
			return files
		}
		if (data?.type === 'file') return [data.path]
		if (data?.type === 'dir') return fetchPath(data.path)
		return []
	}

	return fetchPath(path)
}

export async function createBlob(
	token: string,
	owner: string,
	repo: string,
	content: string,
	encoding: 'utf-8' | 'base64' = 'base64'
): Promise<{ sha: string }> {
	const res = await fetch(`${GH_API}/repos/${owner}/${repo}/git/blobs`, {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${token}`,
			Accept: 'application/vnd.github+json',
			'X-GitHub-Api-Version': '2022-11-28',
			'Content-Type': 'application/json'
		},
		body: JSON.stringify({ content, encoding })
	})
	if (res.status === 401) handle401Error()
	if (res.status === 422) handle422Error()
	if (!res.ok) throw new Error(`create blob failed: ${res.status}`)
	const data = await res.json()
	return { sha: data.sha }
}
