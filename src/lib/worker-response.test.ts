import { expect, it } from 'vitest'
import { prepareResponse } from './worker-response'

const request = (condition: string, method = 'GET') => new Request('https://example.org/blog/test', { method, headers: { 'If-None-Match': condition } })
const page = (status = 200) =>
	new Response('html', {
		status,
		headers: {
			'Cache-Control': 's-maxage=3600, stale-while-revalidate=86400',
			ETag: 'W/"v1"',
			'Content-Length': '4',
			'Content-Encoding': 'gzip',
			Vary: 'RSC'
		}
	})

it.each(['"v1"', 'W/"v1"', '"other", W/"v1"', '*'])('revalidates %s without a response body', async condition => {
	const result = await prepareResponse(request(condition), page())
	expect(result.status).toBe(304)
	expect(result.body).toBeNull()
	expect(result.headers.has('Content-Encoding')).toBe(false)
	expect(result.headers.has('Content-Length')).toBe(false)
	expect(result.headers.get('Vary')).toBe('RSC')
	expect(result.headers.get('ETag')).toBe('W/"v1"')
	expect(result.headers.get('Cache-Control')).toBe('public, max-age=0, must-revalidate')
})

it('keeps changed content, never caches a 404 and only returns 304 for GET or HEAD', async () => {
	const changed = await prepareResponse(request('"v2"'), page())
	expect(await changed.text()).toBe('html')
	expect(changed.headers.get('X-Content-Type-Options')).toBe('nosniff')
	expect((await prepareResponse(request('*', 'HEAD'), page())).status).toBe(304)
	expect((await prepareResponse(request('*', 'POST'), page())).status).toBe(200)
	const missing = await prepareResponse(request('*'), page(404))
	expect(missing.status).toBe(404)
	expect(missing.headers.get('Cache-Control')).toBe('no-store')
})

it.each(['private, s-maxage=60', 'no-store', 'public, max-age=31536000, immutable'])('preserves %s', async policy => {
	const response = new Response(null, { headers: { 'Cache-Control': policy } })
	expect((await prepareResponse(request('"v1"'), response)).headers.get('Cache-Control')).toBe(policy)
})
