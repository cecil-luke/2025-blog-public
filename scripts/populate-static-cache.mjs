/**
 * 把 OpenNext 预渲染缓存拷进 Workers 静态资源目录，供 staticAssetsIncrementalCache 读取。
 * 等同于 `opennextjs-cloudflare populateCache` 对静态资源缓存做的事，但不需要启动 wrangler，
 * 这样无论部署命令是 `wrangler deploy` 还是 `opennextjs-cloudflare deploy`，产物里都带着缓存。
 */
import { cpSync, existsSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { CACHE_DIR } from '@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache'

const outputDir = '.open-next'
const source = join(outputDir, 'cache')
const target = join(outputDir, 'assets', CACHE_DIR)

if (!existsSync(source)) {
	console.error(`[populate-static-cache] 找不到 ${source}，请先运行 opennextjs-cloudflare build`)
	process.exit(1)
}

rmSync(target, { recursive: true, force: true })
cpSync(source, target, { recursive: true })

const count = readdirSync(target, { recursive: true }).filter(name => String(name).endsWith('.cache')).length
console.log(`[populate-static-cache] 已拷贝 ${count} 个预渲染缓存到 ${target}`)
