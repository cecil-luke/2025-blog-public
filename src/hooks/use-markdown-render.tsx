import { useEffect, useState } from 'react'
import type { MarkdownRenderResult } from '@/lib/markdown-renderer'
import { MarkdownContent } from '@/components/markdown-content'

export function useMarkdownRender(markdown: string) {
	const [result, setResult] = useState<MarkdownRenderResult | null>()

	useEffect(() => {
		if (typeof window === 'undefined') return
		let cancelled = false

		setResult(undefined)
		import('@/lib/markdown-renderer')
			.then(({ renderMarkdown }) => renderMarkdown(markdown))
			.then(value => {
				if (!cancelled) setResult(value)
			})
			.catch(error => {
				console.error('Markdown render error:', error)
				if (!cancelled) setResult(null)
			})

		return () => {
			cancelled = true
		}
	}, [markdown])

	return {
		content: result ? <MarkdownContent html={result.html} codeBlocks={result.codeBlocks} /> : null,
		toc: result?.toc ?? [],
		loading: result === undefined
	}
}
