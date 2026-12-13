const DEFAULT_HEADERS = {
	'X-Content-Type-Options': 'nosniff',
	'Referrer-Policy': 'strict-origin-when-cross-origin',
	'X-Frame-Options': 'SAMEORIGIN'
}

function etagMatches(condition: string | null, etag: string | null): boolean {
	if (!condition) return false
	if (condition.trim() === '*') return true
	if (!etag) return false
	// If-None-Match 使用弱比较，且标签自身允许包含逗号。
	const target = etag.trim().replace(/^W\//, '')
	return (condition.match(/"[^"]*"/g) ?? []).some(tag => tag === target)
}

export async function prepareResponse(request: Request, response: Response): Promise<Response> {
	const headers = new Headers(response.headers)
	for (const [key, value] of Object.entries(DEFAULT_HEADERS)) {
		if (!headers.has(key)) headers.set(key, value)
	}
	const policy = headers.get('Cache-Control') ?? ''
	if (response.status === 404) {
		// 刚上传、尚未部署的图片会暂时 404。
		headers.set('Cache-Control', 'no-store')
	} else if (/\bs-maxage\b/i.test(policy) && !/\b(private|no-store|no-cache)\b/i.test(policy)) {
		// 内容随部署更新，避免浏览器按 Next 的 stale-while-revalidate 返回旧版本。
		headers.set('Cache-Control', 'public, max-age=0, must-revalidate')
	}

	// OpenNext 的缓存拦截层不处理条件请求。
	if (
		(request.method === 'GET' || request.method === 'HEAD') &&
		response.status === 200 &&
		etagMatches(request.headers.get('If-None-Match'), headers.get('ETag'))
	) {
		await response.body?.cancel()
		headers.delete('Content-Length')
		headers.delete('Content-Encoding')
		return new Response(null, { status: 304, headers })
	}
	return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}
