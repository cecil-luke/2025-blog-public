import { describe, expect, it } from 'vitest'
import { hasLive2DSpace, WIDGET_LEFT, WIDGET_SIZE } from './live2d-space'

const post = '/blog/hello'
const desktop = { width: 1920, offsetLeft: 0 }

describe('Live2D 左侧可用空间', () => {
	it('正文未就绪时先收起，挂载或替换后按左边界判断', () => {
		expect(hasLive2DSpace(post, desktop)).toBe(false)
		expect(hasLive2DSpace(post, desktop, 414)).toBe(true)
		expect(hasLive2DSpace(post, desktop, 290)).toBe(false)
	})

	it('保留左边距、整个画布和 16px 正文间隔，不对亚像素取整', () => {
		const left = WIDGET_LEFT + WIDGET_SIZE.width + 16
		expect(hasLive2DSpace(post, desktop, left)).toBe(true)
		expect(hasLive2DSpace(post, desktop, left - 0.1)).toBe(false)
	})

	it.each([768, 1024, 1440, 1680])('宽度 %i 时，居中的 1140px 阅读区没有足够空间', width => {
		const left = Math.max(0, (width - 1140) / 2) + 24
		expect(hasLive2DSpace(post, { width, offsetLeft: 0 }, left)).toBe(false)
	})

	it('缩放和平移按可视视口计算，不依赖物理像素数', () => {
		expect(hasLive2DSpace(post, { width: 960, offsetLeft: 60 }, 414)).toBe(false)
		expect(hasLive2DSpace(post, { width: 630, offsetLeft: 0 }, 414)).toBe(false)
	})

	it.each(['/', '/blog', '/blog/', '/bloggers', '/projects'])('%s 不等待正文，保持移动端收起', path => {
		expect(hasLive2DSpace(path, { width: 640, offsetLeft: 0 })).toBe(true)
		expect(hasLive2DSpace(path, { width: 639, offsetLeft: 0 })).toBe(false)
	})
})
