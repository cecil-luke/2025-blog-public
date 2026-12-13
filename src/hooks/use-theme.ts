'use client'

import { useEffect, useLayoutEffect } from 'react'
import { create } from 'zustand'
import { useConfigStore } from '@/app/(home)/stores/config-store'
import { applyTheme, DARK_MEDIA_QUERY, parseThemeMode, resolveTheme, THEME_STORAGE_KEY, type EffectiveTheme, type ThemeMode } from '@/lib/dark-theme'

export type { ThemeMode }

type ThemeState = {
	ready: boolean
	mode: ThemeMode
	effective: EffectiveTheme
	setThemeMode: (mode: ThemeMode) => void
	toggle: () => void
}

const nextMode = { light: 'dark', dark: 'auto', auto: 'light' } as const

export const useTheme = create<ThemeState>((set, get) => ({
	ready: false,
	mode: 'light',
	effective: 'light',
	setThemeMode(mode) {
		try {
			localStorage.setItem(THEME_STORAGE_KEY, mode)
		} catch {
			// 禁用存储时仍允许在本页切换。
		}
		set({ mode, effective: resolveTheme(mode, window.matchMedia?.(DARK_MEDIA_QUERY).matches ?? false) })
	},
	toggle() {
		get().setThemeMode(nextMode[get().mode])
	}
}))

// 只在根布局挂载一次，桌面和移动按钮都只订阅同一个 store。
export function ThemeSync() {
	const { ready, effective } = useTheme()
	const palette = useConfigStore(state => state.siteContent.theme)

	useLayoutEffect(() => {
		const media = window.matchMedia?.(DARK_MEDIA_QUERY)
		const sync = (mode: ThemeMode) => useTheme.setState({ ready: true, mode, effective: resolveTheme(mode, media?.matches ?? false) })
		const onSystemChange = () => {
			if (useTheme.getState().mode === 'auto') sync('auto')
		}
		const onStorage = (event: StorageEvent) => {
			if (event.key === THEME_STORAGE_KEY || event.key === null) sync(parseThemeMode(event.newValue))
		}
		try {
			sync(parseThemeMode(localStorage.getItem(THEME_STORAGE_KEY)))
		} catch {
			sync('light')
		}
		media?.addEventListener('change', onSystemChange)
		window.addEventListener('storage', onStorage)
		return () => {
			media?.removeEventListener('change', onSystemChange)
			window.removeEventListener('storage', onStorage)
		}
	}, [])

	useLayoutEffect(() => {
		if (ready) applyTheme(effective, palette)
	}, [ready, effective, palette])

	useEffect(() => {
		if (ready) window.dispatchEvent(new CustomEvent('blog-theme-change', { detail: effective }))
	}, [ready, effective])

	return null
}
