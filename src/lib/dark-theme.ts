import type siteContent from '@/config/site-content.json'

export type ThemeMode = 'light' | 'dark' | 'auto'
export type EffectiveTheme = Exclude<ThemeMode, 'auto'>
type Palette = typeof siteContent.theme

export const THEME_STORAGE_KEY = 'blog-theme-mode'
export const DARK_MEDIA_QUERY = '(prefers-color-scheme: dark)'

export const DARK_THEME: Palette = {
	colorPrimary: '#e6e8e8',
	colorSecondary: '#acadae',
	colorBg: '#0a051f',
	colorBorder: '#8a8a8a5e',
	colorCard: '#ffffff0e',
	colorArticle: '#1a1a2e66',
	colorBrand: '#35bfab',
	colorBrandSecondary: '#1fc9e7'
}

export function parseThemeMode(value: string | null): ThemeMode {
	return value === 'dark' || value === 'auto' ? value : 'light'
}

export function resolveTheme(mode: ThemeMode, systemDark: boolean): EffectiveTheme {
	return mode === 'dark' || (mode === 'auto' && systemDark) ? 'dark' : 'light'
}

// 两套变量同时存在，切换时只改 data-theme，不从当前显示的颜色反推亮色。
export function paletteVars(name: EffectiveTheme, palette: Palette) {
	return {
		[`--${name}-primary`]: palette.colorPrimary,
		[`--${name}-secondary`]: palette.colorSecondary,
		[`--${name}-bg`]: palette.colorBg,
		[`--${name}-border`]: palette.colorBorder,
		[`--${name}-card`]: palette.colorCard,
		[`--${name}-article`]: palette.colorArticle,
		[`--${name}-brand`]: palette.colorBrand,
		[`--${name}-brand-secondary`]: palette.colorBrandSecondary
	}
}

export function applyTheme(effective: EffectiveTheme, palette: Palette) {
	const root = document.documentElement
	// 预览、取消、保存都更新站点配色；暗色下也不会覆盖当前显示的变量。
	for (const [key, value] of Object.entries(paletteVars('light', palette))) root.style.setProperty(key, value)
	root.dataset.theme = effective
	const meta = document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]') ?? document.createElement('meta')
	meta.name = 'theme-color'
	meta.content = (effective === 'dark' ? DARK_THEME : palette).colorBg
	if (!meta.parentNode) document.head.appendChild(meta)
}

// 在首屏内容前同步运行。theme-color 不交给 React 渲染，避免水合时重复插入。
export const themeInitScript = `
	(function () {
		var root = document.documentElement;
		var mode;
		try { mode = localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)}); } catch (e) {}
		var dark = mode === 'dark' || (mode === 'auto' && window.matchMedia && window.matchMedia(${JSON.stringify(DARK_MEDIA_QUERY)}).matches);
		root.dataset.theme = dark ? 'dark' : 'light';
		var meta = document.head.querySelector('meta[name="theme-color"]') || document.createElement('meta');
		meta.name = 'theme-color';
		meta.content = root.style.getPropertyValue('--' + root.dataset.theme + '-bg').trim();
		if (!meta.parentNode) document.head.appendChild(meta);
	})();
`
