import { afterEach, describe, expect, it, vi } from 'vitest'
import { readTextFileFromRepo } from './github-client'

vi.mock('@/hooks/use-auth', () => ({ useAuthStore: {} }))

afterEach(() => vi.unstubAllGlobals())

describe('readTextFileFromRepo', () => {
	const read = () => readTextFileFromRepo('token', 'owner', 'repo', 'public/blogs/index.json', 'commit')
	const file = { type: 'file', encoding: 'base64' }

	it('returns null only on HTTP 404', async () => {
		const fetch = vi
			.fn()
			.mockResolvedValueOnce(new Response(null, { status: 404 }))
			.mockResolvedValueOnce(new Response(null, { status: 503 }))
		vi.stubGlobal('fetch', fetch)
		await expect(read()).resolves.toBeNull()
		await expect(read()).rejects.toThrow('503')
	})

	it('decodes UTF-8 even when GitHub wraps Base64 across lines', async () => {
		const text = '文章📚'
		const content = Buffer.from(text)
			.toString('base64')
			.replace(/(.{4})/g, '$1\n')
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ ...file, content, size: Buffer.byteLength(text) })))
		await expect(read()).resolves.toBe(text)
	})

	it.each([
		{ data: [], error: 'Base64' },
		{ data: null, error: 'Base64' },
		{ data: { ...file, encoding: 'none', content: '' }, error: 'Base64' },
		{ data: file, error: '缺少文件内容' },
		{ data: { ...file, content: '' }, error: '为空' },
		{ data: { ...file, content: '!!!' }, error: '编码异常' },
		{ data: { ...file, content: '/w==' }, error: '编码异常' },
		{ data: { ...file, content: 'W10=', size: 12 }, error: '不完整' }
	])('rejects invalid file response $data', async ({ data, error }) => {
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(data)))
		await expect(read()).rejects.toThrow(error)
	})
})
