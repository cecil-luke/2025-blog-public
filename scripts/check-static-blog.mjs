import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

// 验证真正交给浏览器的 HTML，不把 RSC 内嵌数据误认为可直接阅读的正文。
const app = join(process.env.NEXT_DIST_DIR || '.next', 'server', 'app')
const text = path => readFile(path, 'utf8')
const blogs = JSON.parse(await text('public/blogs/index.json'))
const search = JSON.parse(await text('public/search-index.json'))
const rss = await text(join(app, 'rss.xml.body'))
const sitemap = await text(join(app, 'sitemap.xml.body'))
let highlighted = 0
let formulas = 0
for (const { slug, hidden } of blogs) {
	const html = (await text(join(app, 'blog', `${slug}.html`))).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
	const body = html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/)?.[1]
	assert.ok(body && /<h1\b/.test(body) && /<div class="prose\b[^>]*>(?!\s*<\/div>)/.test(body), `没有静态正文：${slug}`)
	assert.ok(!body.includes('data-code-index='), `未替换代码块：${slug}`)
	highlighted += (body.match(/<pre class="shiki\b/g) ?? []).length
	formulas += (body.match(/class="katex"/g) ?? []).length
	assert.equal(
		search.some(item => item.slug === slug),
		!hidden,
		`搜索：${slug}`
	)
	assert.equal(rss.includes(`/blog/${slug}</link>`), !hidden, `RSS：${slug}`)
	assert.equal(sitemap.includes(`/blog/${slug}</loc>`), !hidden, `站点地图：${slug}`)
	if (hidden) assert.match(html, /name="robots" content="noindex/)
}
console.log(`预渲染验证通过：${blogs.length} 篇文章，${highlighted} 个高亮代码块，${formulas} 个公式，${search.length} 篇可搜索`)
