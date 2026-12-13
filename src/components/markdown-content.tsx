import parse, { Element } from 'html-react-parser'
import { isPlayerIframe } from '@/lib/markdown-embed'
import type { MarkdownRenderResult } from '@/lib/markdown-renderer'
import { MarkdownImage } from './markdown-image'
import { MarkdownPlayer } from './markdown-player'
import { CodeBlock } from './code-block'

/** 文章在构建期、编辑预览在浏览器执行同一套节点转换。 */
export function MarkdownContent({ html, codeBlocks }: Pick<MarkdownRenderResult, 'html' | 'codeBlocks'>) {
	return parse(html, {
		replace(node) {
			if (!(node instanceof Element)) return
			const attrs = node.attribs
			for (const key of Object.keys(attrs)) {
				if (/^on[a-z]/i.test(key)) delete attrs[key]
			}
			if (node.name === 'img') return <MarkdownImage src={attrs.src} alt={attrs.alt} title={attrs.title} />
			if (node.name === 'pre' && attrs['data-code-index'] !== undefined) {
				const block = codeBlocks[Number(attrs['data-code-index'])]
				// 仅使用 Shiki 生成或已转义的代码，避免把每个高亮 span 序列化成 RSC 节点。
				if (block) {
					return (
						<CodeBlock code={block.code} lang={block.lang}>
							<div className='code-block-body' dangerouslySetInnerHTML={{ __html: block.html }} />
						</CodeBlock>
					)
				}
			}
			if (node.name === 'iframe' && isPlayerIframe(attrs)) {
				const { src, width, height, title, allow, allowfullscreen } = attrs
				return (
					<MarkdownPlayer
						src={src}
						width={width}
						height={height}
						title={title}
						allow={allow}
						allowFullScreen={allowfullscreen !== undefined && allowfullscreen !== 'false'}
					/>
				)
			}
		}
	})
}
