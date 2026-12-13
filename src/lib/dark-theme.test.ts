import { runInNewContext } from 'node:vm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import siteContent from '@/config/site-content.json'
import { useTheme } from '@/hooks/use-theme'
import { applyTheme, DARK_THEME, paletteVars, parseThemeMode, resolveTheme, themeInitScript, THEME_STORAGE_KEY } from './dark-theme'

const { theme } = siteContent

// 用首屏真实脚本和水合后的 applyTheme 操作同一组根变量和 meta。
function renderTheme(mode: string | null, systemDark: boolean) {
	const vars = { ...paletteVars('light', theme), ...paletteVars('dark', DARK_THEME) }
	const dataset: Record<string, string> = {}
	const metas: { name: string; content: string; parentNode?: object }[] = []
	const head = {
		querySelector: (selector: string) => metas.find(meta => selector === `meta[name="${meta.name}"]`),
		appendChild(meta: (typeof metas)[number]) {
			metas.push(meta)
			meta.parentNode = head
		}
	}
	const style = {
		getPropertyValue: (key: string) => vars[key] ?? '',
		setProperty: (key: string, value: string) => {
			vars[key] = value
		}
	}
	const document = { documentElement: { dataset, style }, head, createElement: () => ({}) }
	vi.stubGlobal('document', document)
	runInNewContext(themeInitScript, {
		document,
		window: { matchMedia: () => ({ matches: systemDark }) },
		localStorage: { getItem: (key: string) => (key === THEME_STORAGE_KEY ? mode : null) }
	})
	return { dataset, vars, metas }
}

afterEach(() => {
	useTheme.setState(useTheme.getInitialState())
	vi.unstubAllGlobals()
})

describe('主题初始化与切换', () => {
	it.each([
		['dark', false, 'dark'],
		['light', true, 'light'],
		['auto', true, 'dark'],
		['auto', false, 'light'],
		['unknown', true, 'light'],
		[null, true, 'light']
	] as const)('首屏与水合计算一致：存储 %s、系统暗色 %s', (mode, systemDark, expected) => {
		const { dataset, metas } = renderTheme(mode, systemDark)
		expect(resolveTheme(parseThemeMode(mode), systemDark)).toBe(expected)
		expect(dataset.theme).toBe(expected)
		expect(metas).toHaveLength(1)
		expect(metas[0].content).toBe((expected === 'dark' ? DARK_THEME : theme).colorBg)
	})

	it('暗色首屏切回亮色时恢复所有站点颜色，复用原有 theme-color', () => {
		const { vars, dataset, metas } = renderTheme('dark', false)
		applyTheme('dark', theme)
		applyTheme('light', theme)
		expect(dataset.theme).toBe('light')
		expect(vars).toEqual({ ...paletteVars('light', theme), ...paletteVars('dark', DARK_THEME) })
		expect(metas).toHaveLength(1)
		expect(metas[0].content).toBe(theme.colorBg)
	})

	it('两个按钮轮流切换时基于共享状态，禁用存储也能跟随系统', () => {
		vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) })
		vi.stubGlobal('localStorage', undefined)
		const desktop = useTheme.getState().toggle
		const mobile = useTheme.getState().toggle
		desktop()
		expect(useTheme.getState()).toMatchObject({ mode: 'dark', effective: 'dark' })
		mobile()
		expect(useTheme.getState()).toMatchObject({ mode: 'auto', effective: 'dark' })
		desktop()
		expect(useTheme.getState()).toMatchObject({ mode: 'light', effective: 'light' })
	})

	it('暗色下预览只更新站点配色，切回亮色使用最新值，取消后恢复', () => {
		const { vars, metas } = renderTheme('auto', true)
		const preview = { ...theme, colorBg: '#abc123', colorPrimary: '#123abc' }
		applyTheme('dark', preview)
		expect(vars['--dark-primary']).toBe(DARK_THEME.colorPrimary)
		expect(metas[0].content).toBe(DARK_THEME.colorBg)
		applyTheme('light', preview)
		expect(vars['--light-primary']).toBe(preview.colorPrimary)
		expect(metas[0].content).toBe(preview.colorBg)
		applyTheme('light', theme)
		expect(vars['--light-primary']).toBe(theme.colorPrimary)
		expect(metas[0].content).toBe(theme.colorBg)
		expect(metas).toHaveLength(1)
	})
})
