import { describe, expect, it } from 'vitest'
import { renderMarkdown } from './markdown-renderer'

describe('renderMarkdown', () => {
	it('waits for the same formula renderer across concurrent builds', async () => {
		const pages = await Promise.all(['$x^2$', '$y^2$'].map(renderMarkdown))
		for (const page of pages) expect(page.html).toContain('class="katex"')
	})

	it('renders inline markdown inside headings and keeps TOC text plain', async () => {
		const { html, toc } = await renderMarkdown('## Hello **world** and `code`')
		expect(html).toContain('<h2 id="hello-world-and-code">Hello <strong>world</strong> and <code>code</code></h2>')
		expect(toc).toEqual([{ id: 'hello-world-and-code', text: 'Hello world and code', level: 2 }])
	})

	it('keeps heading ids stable for plain-text headings', async () => {
		const { toc } = await renderMarkdown('### 循环 10 ** 3 次\n\n### 循环 10 ** 3 次')
		expect(toc.map(item => item.id)).toEqual(['循环-10-3-次', '循环-10-3-次-1'])
		expect(toc[0].text).toBe('循环 10 ** 3 次')
	})

	it('highlights code fences nested in lists and blockquotes', async () => {
		const md = ['- item', '', '  ```js', '  const a = 1', '  ```', '', '> ```ts', '> let b = 2', '> ```'].join('\n')
		const { html, codeBlocks } = await renderMarkdown(md)
		expect(codeBlocks.map(block => block.code)).toEqual(['const a = 1', 'let b = 2'])
		for (const block of codeBlocks) expect(block.html).toContain('class="shiki')
		expect(html).toContain('<pre data-code-index="0">')
		expect(html).toContain('<pre data-code-index="1">')
	})

	it('does not treat currency amounts as inline math', async () => {
		const { html } = await renderMarkdown('票价 $5 到 $10 不等，原价$5，现价$3')
		expect(html).not.toContain('katex')
		expect(html).toContain('票价 $5 到 $10 不等，原价$5，现价$3')
	})

	it('still renders inline and block math', async () => {
		const { html } = await renderMarkdown('质能方程 $E=mc^2$ 很有名\n\n$$\na^2+b^2=c^2\n$$')
		expect(html.match(/class="katex"/g)?.length).toBe(2)
		expect(html).toContain('katex-display')
	})
})
