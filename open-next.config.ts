// open-next.config.ts
import { defineCloudflareConfig } from '@opennextjs/cloudflare'
import staticAssetsIncrementalCache from '@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache'

// 内容随 git 推送重新部署，没有 ISR / revalidate，所以用只读的静态资源缓存。
// 缓存文件由 scripts/populate-static-cache.mjs 在 build:cf 末尾拷进 assets。
export default defineCloudflareConfig({
	incrementalCache: staticAssetsIncrementalCache,
	enableCacheInterception: true
})
