import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { renderMarkdown } from '../src/lib/markdown-renderer.ts'
import { validateSlug } from '../src/lib/slug.ts'

// 预渲染中间文件只供 next build 读取。避免将 Shiki 全部语法和 WASM 一起打进 Worker。
const blogs = JSON.parse(await readFile('public/blogs/index.json', 'utf8'))
await mkdir('.blog-cache', { recursive: true })
for (const { slug } of blogs) {
	if (typeof slug !== 'string' || validateSlug(slug)) throw new Error(`无效文章目录：${slug}`)
	const source = await readFile(join('public/blogs', slug, 'index.md'), 'utf8')
	const result = await renderMarkdown(source)
	await writeFile(join('.blog-cache', `${slug}.json`), JSON.stringify(result))
}
console.log(`已生成 ${blogs.length} 篇文章的预渲染数据`)
