import '@/styles/globals.css'

import type { Metadata, Viewport } from 'next'
import Layout from '@/layout'
import Head from '@/layout/head'
import siteContent from '@/config/site-content.json'
import { RSS_PATH, SITE_URL } from '@/lib/site-url'
import { DARK_THEME, paletteVars, themeInitScript } from '@/lib/dark-theme'
import { ThemeSync } from '@/hooks/use-theme'
import { TITLE_TEMPLATE } from '@/lib/metadata'

const {
	meta: { title, description },
	theme
} = siteContent

export const metadata: Metadata = {
	metadataBase: new URL(SITE_URL),
	title: {
		default: title,
		template: TITLE_TEMPLATE
	},
	description,
	alternates: {
		types: { 'application/rss+xml': [{ url: RSS_PATH, title }] }
	},
	openGraph: {
		type: 'website',
		siteName: title,
		locale: 'zh_CN',
		title,
		description
	},
	twitter: {
		card: 'summary',
		title,
		description
	}
}

export const viewport: Viewport = {
	width: 'device-width',
	initialScale: 1,
	colorScheme: 'light dark'
}

const htmlStyle = {
	cursor: 'url(/images/cursor.svg) 2 1, auto',
	...paletteVars('light', theme),
	...paletteVars('dark', DARK_THEME)
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
	return (
		<html lang='zh-CN' suppressHydrationWarning style={htmlStyle}>
			<Head />

			<body>
				<script
					dangerouslySetInnerHTML={{
						__html: `
					if (/windows|win32/i.test(navigator.userAgent)) {
						document.documentElement.classList.add('windows');
					}
					${themeInitScript}
					`
					}}
				/>

				<Layout>{children}</Layout>
				<ThemeSync />
			</body>
		</html>
	)
}
