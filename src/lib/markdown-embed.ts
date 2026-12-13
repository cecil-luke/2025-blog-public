export function parsePx(value?: string): number | undefined {
	if (!value) return
	const n = Number(value.replace(/px$/i, '').trim())
	return Number.isFinite(n) && n > 0 ? n : undefined
}

export function embedUrl(src: string): URL | null {
	try {
		return new URL(src.startsWith('//') ? `https:${src}` : src)
	} catch {
		return null
	}
}

export function isPlayerIframe({ src, width, height }: Record<string, string>): boolean {
	const w = parsePx(width)
	const h = parsePx(height)
	if (!src || (w && h && w <= 160 && h <= 40)) return false
	const host = embedUrl(src)?.hostname || ''
	return (
		host.endsWith('music.163.com') ||
		host.endsWith('player.bilibili.com') ||
		host.includes('youtube') ||
		host.endsWith('youtu.be') ||
		host.endsWith('vimeo.com') ||
		host.includes('youku.com') ||
		host.endsWith('y.qq.com') ||
		Boolean(w && h && w >= 200 && h >= 70)
	)
}
