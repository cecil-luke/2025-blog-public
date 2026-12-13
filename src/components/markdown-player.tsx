'use client'

import { useEffect, useRef, useState } from 'react'
import { embedUrl, parsePx } from '@/lib/markdown-embed'

type MarkdownPlayerProps = {
	src: string
	width?: string
	height?: string
	title?: string
	allow?: string
	allowFullScreen?: boolean
}

function absoluteEmbedSrc(src: string): string {
	return src.startsWith('//') ? `https:${src}` : src
}

type EmbedLayout = { kind: 'bar'; w: number; h: number } | { kind: 'video'; ratio: string }

function embedLayout(src: string, width?: string, height?: string): EmbedLayout {
	const attrW = parsePx(width)
	const attrH = parsePx(height)
	const url = embedUrl(src)
	const host = url?.hostname || ''

	if (host.endsWith('music.163.com') || host.endsWith('y.qq.com')) {
		const type = url?.searchParams.get('type')
		if (type === '0' || type === '1') {
			return { kind: 'bar', w: attrW || 330, h: Math.max(attrH || 450, 450) }
		}
		// Browser/Typora default iframe is 300×150 and shows the full single-track chrome
		// (cover, transport, footer). Official 330×86 crops the bottom controls.
		return { kind: 'bar', w: attrW || 330, h: Math.max(attrH || 150, 150) }
	}

	if (attrW && attrH) {
		return { kind: 'video', ratio: `${attrW} / ${attrH}` }
	}

	return { kind: 'video', ratio: '16 / 9' }
}

export function MarkdownPlayer({ src, width, height, title, allow, allowFullScreen }: MarkdownPlayerProps) {
	const boxRef = useRef<HTMLSpanElement>(null)
	const layout = embedLayout(src, width, height)
	const [scale, setScale] = useState(1)
	const embedSrc = absoluteEmbedSrc(src)

	const barWidth = layout.kind === 'bar' ? layout.w : 0
	const barHeight = layout.kind === 'bar' ? layout.h : 0

	useEffect(() => {
		if (!barWidth) return
		const box = boxRef.current
		if (!box) return

		const update = () => {
			const next = box.clientWidth / barWidth
			setScale(Number.isFinite(next) && next > 0 ? next : 1)
		}

		update()
		const observer = new ResizeObserver(update)
		observer.observe(box)
		return () => observer.disconnect()
	}, [barWidth])

	if (layout.kind === 'video') {
		return (
			<span className='md-player md-player-video' style={{ aspectRatio: layout.ratio }}>
				<iframe src={embedSrc} title={title || 'embedded player'} allow={allow} allowFullScreen={allowFullScreen} />
			</span>
		)
	}

	return (
		<span ref={boxRef} className='md-player md-player-bar' style={{ height: Math.ceil(layout.h * scale) }}>
			<iframe
				src={embedSrc}
				title={title || 'embedded player'}
				width={layout.w}
				height={layout.h}
				allow={allow}
				allowFullScreen={allowFullScreen}
				style={{ width: layout.w, height: layout.h, transform: `scale(${scale})` }}
			/>
		</span>
	)
}
