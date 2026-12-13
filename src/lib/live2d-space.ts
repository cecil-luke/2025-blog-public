export const WIDGET_SIZE = { width: 350, height: 400 }
export const WIDGET_LEFT = 24
const ARTICLE_GAP = 16

export function isReadingPage(pathname: string) {
	return /^\/blog\/[^/]/.test(pathname)
}

type Viewport = {
	width: number
	offsetLeft: number
}

/** 使用 CSS 像素。正文尚未挂载时先收起，不能假设它会在某个固定位置。 */
export function hasLive2DSpace(pathname: string, viewport: Viewport, articleLeft?: number) {
	if (viewport.width < 640) return false
	if (!isReadingPage(pathname)) return true
	if (articleLeft === undefined) return false
	return articleLeft - viewport.offsetLeft >= WIDGET_LEFT + WIDGET_SIZE.width + ARTICLE_GAP
}
