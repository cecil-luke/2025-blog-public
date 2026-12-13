'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import type { MenuItem, Widget } from '@lukias/l2d-cubism2'
import { hasLive2DSpace, isReadingPage, WIDGET_LEFT, WIDGET_SIZE } from '@/lib/live2d-space'
import { useConfigStore } from '@/app/(home)/stores/config-store'

// ============================================================
// 模型配置
// ============================================================

type Live2DModelConfig = {
	path: string
	name: string
}

const DEFAULT_MODELS: Live2DModelConfig[] = [
	{ path: '/live2d/models/rem/model.json', name: 'Rem' },
	{ path: '/live2d/models/Kar98k-normal/model.json', name: 'Kar98k' },
	{ path: '/live2d/models/HK416-1-normal/model.json', name: 'HK416' }
]

// 展示看板娘的路由：首页 + 下列路由前缀
const TARGET_ROUTE_PREFIXES = ['/blog', '/projects', '/about', '/share', '/bloggers', '/albums']

// 自动切换间隔（毫秒）—— 每五分钟
const AUTO_SWITCH_INTERVAL = 5 * 60 * 1000

// 自动切换前多久预取下一个模型。模型约 300–600 KB，大多数访客停留不到 5 分钟，不必一进页面就下载。
const PRELOAD_LEAD = 30 * 1000

// 看板娘垂直位置：七分之三，配合 translateY(-50%) 居中
const WIDGET_TOP = '42.857%'

// 本地 Cubism 2 专用包不支持 .model3.json，提前过滤避免加载失败。
let warnedAboutUnsupportedModels = false

function filterSupportedModels(list: Live2DModelConfig[]): Live2DModelConfig[] {
	const supported = list.filter(model => !model.path.endsWith('.model3.json'))
	if (!warnedAboutUnsupportedModels && supported.length !== list.length) {
		warnedAboutUnsupportedModels = true
		console.warn(
			'[Live2DWidget] 本地 Cubism 2 专用包不支持 model3.json，已忽略：',
			list.filter(model => model.path.endsWith('.model3.json')).map(model => model.name)
		)
	}
	return supported
}

function isTargetRoute(pathname: string): boolean {
	return pathname === '/' || TARGET_ROUTE_PREFIXES.some(prefix => pathname === prefix || pathname.startsWith(`${prefix}/`))
}

function scheduleIdle(callback: () => void, timeout: number): () => void {
	if (typeof window.requestIdleCallback === 'function') {
		const handle = window.requestIdleCallback(callback, { timeout })
		return () => window.cancelIdleCallback(handle)
	}

	const handle = window.setTimeout(callback, timeout)
	return () => window.clearTimeout(handle)
}

export default function Live2DWidget() {
	const pathname = usePathname()
	const configModels = useConfigStore(state => state.siteContent.live2dModels)
	const enabled = useConfigStore(state => state.siteContent.enableLive2DWidget ?? true)
	const models = useMemo(() => filterSupportedModels(configModels ?? DEFAULT_MODELS), [configModels])
	const eligible = enabled && isTargetRoute(pathname) && models.length > 0
	const [hasSpace, setHasSpace] = useState(false)
	const shouldRender = eligible && hasSpace
	const widgetRef = useRef<Widget | null>(null)

	useLayoutEffect(() => {
		if (!eligible) return

		const viewport = window.visualViewport
		const main = isReadingPage(pathname) ? document.querySelector('main') : null
		let article: HTMLElement | undefined
		let frame: number | undefined

		const measure = () => {
			// 路由切换时旧页面可能仍在 DOM 中，但已被隐藏。
			const current = main ? Array.from(main.querySelectorAll('article')).find(node => node.getClientRects().length > 0) : undefined
			if (current !== article) {
				if (article) sizes?.unobserve(article)
				article = current
				if (article) sizes?.observe(article)
			}
			const visible = { width: viewport?.width ?? window.innerWidth, offsetLeft: viewport?.offsetLeft ?? 0 }
			setHasSpace(hasLive2DSpace(pathname, visible, article?.getBoundingClientRect().left))
		}
		const onResize = () => {
			if (frame !== undefined) return
			frame = requestAnimationFrame(() => {
				frame = undefined
				measure()
				// 浏览器缩放后按新的像素比重新适配 WebGL 画布。
				widgetRef.current?.l2d.resize()
			})
		}

		// 正文可能异步出现或被替换。只在阅读页观察 main，不监听 widget 自己的 DOM。
		const sizes = main ? new ResizeObserver(measure) : null
		const content = main
			? new MutationObserver(() => {
					if (!article?.isConnected) measure()
				})
			: null
		if (main) {
			sizes?.observe(main)
			content?.observe(main, { childList: true, subtree: true })
			viewport?.addEventListener('scroll', measure)
		}
		measure()
		window.addEventListener('resize', onResize)
		viewport?.addEventListener('resize', onResize)
		return () => {
			if (frame !== undefined) cancelAnimationFrame(frame)
			sizes?.disconnect()
			content?.disconnect()
			viewport?.removeEventListener('scroll', measure)
			window.removeEventListener('resize', onResize)
			viewport?.removeEventListener('resize', onResize)
		}
	}, [eligible, pathname])

	// 页面切到后台时暂停 WebGL 渲染，回来后继续，降低 CPU/GPU 和电量消耗。
	useEffect(() => {
		const handleVisibilityChange = () => {
			if (document.hidden) widgetRef.current?.l2d.pause()
			else widgetRef.current?.l2d.resume()
		}

		document.addEventListener('visibilitychange', handleVisibilityChange)
		return () => document.removeEventListener('visibilitychange', handleVisibilityChange)
	}, [])

	useLayoutEffect(() => {
		if (!shouldRender) return

		let cancelled = false
		let currentModelIndex = 0
		let autoSwitchTimer: number | undefined
		let cancelPreload: (() => void) | null = null

		async function initWidget() {
			try {
				// 动态 import 避免 SSR 问题
				const { createWidget, preloadModel } = await import('@lukias/l2d-cubism2')

				if (cancelled) return

				// 每次切换后重新计时：5 分钟后自动换下一个，提前 PRELOAD_LEAD 预取它
				const scheduleNextSwitch = () => {
					if (cancelled || models.length < 2) return
					cancelPreload?.()
					window.clearTimeout(autoSwitchTimer)

					const preloadTimer = window.setTimeout(() => {
						cancelPreload = scheduleIdle(() => {
							const next = models[(currentModelIndex + 1) % models.length]
							if (next) void preloadModel(next.path).catch(() => undefined)
						}, 5000)
					}, AUTO_SWITCH_INTERVAL - PRELOAD_LEAD)
					cancelPreload = () => window.clearTimeout(preloadTimer)

					autoSwitchTimer = window.setTimeout(() => switchTo(currentModelIndex + 1), AUTO_SWITCH_INTERVAL)
				}

				// 统一切换入口：菜单按钮与定时器都走这里，保证索引一致
				const switchTo = (index: number) => {
					const next = ((index % models.length) + models.length) % models.length
					currentModelIndex = next
					scheduleNextSwitch()
					widget.switchModel(next).catch(err => {
						console.error('[Live2DWidget] 切换模型失败:', err)
					})
				}

				// 只保留“切换模型”和“休息”，去掉默认的 About（详细信息）
				const switchItems: MenuItem[] =
					models.length > 1
						? [
								{
									icon: 'mdi:shuffle-variant',
									label: '切换模型',
									onClick: () => switchTo(currentModelIndex + 1)
								}
							]
						: []
				const menuItems: MenuItem[] = [
					...switchItems,
					{
						icon: 'mdi:bed',
						label: '休息',
						onClick: (widget: Widget) => widget.sleep()
					}
				]

				// 创建 widget——使用 fade 过渡避免 slide 动画干扰定位
				const widget = createWidget({
					model: models.map(m => ({
						path: m.path,
						tips: {
							welcomeMessage: ['欢迎来访！', '好久不见，欢迎回来！', '你来啦～'],
							messages: ['记得多休息哦～', '有什么可以帮你的吗？', '今天也要开心哦！', '看累了记得站起来走走~', '这篇文章写得不错呢！'],
							duration: 4000,
							interval: 10000
						}
					})),
					position: 'bottom-left',
					size: WIDGET_SIZE,
					transitionType: 'fade',
					transitionDuration: 800,
					primaryColor: 'rgba(111, 209, 66, 0.9)',
					menus: { items: menuItems }
				})

				widgetRef.current = widget
				const container = widget.l2d.getCanvas().parentElement
				if (container) {
					Object.assign(container.style, {
						top: WIDGET_TOP,
						left: `${WIDGET_LEFT}px`,
						bottom: 'auto',
						transform: 'translateY(-50%)',
						zIndex: '40'
					})
				}
				scheduleNextSwitch()
			} catch (err) {
				console.error('[Live2DWidget] 初始化失败:', err)
			}
		}

		// 等首屏渲染完再初始化模型，避免下载模型资源阻塞页面出现。
		const cancelInit = scheduleIdle(() => {
			void initWidget()
		}, 1200)

		return () => {
			cancelled = true
			cancelInit()
			cancelPreload?.()
			window.clearTimeout(autoSwitchTimer)
			if (widgetRef.current) {
				// destroy 会等待 800ms 退场动画，先隐藏整个容器，避免遮挡或拦截正文点击。
				const container = widgetRef.current.l2d.getCanvas().parentElement
				if (container) container.style.display = 'none'
				void widgetRef.current.destroy()
				widgetRef.current = null
			}
		}
	}, [shouldRender, models])

	return null
}
