// @ts-ignore `.open-next/worker.js` 由 opennextjs-cloudflare build 生成
import { default as handler } from './.open-next/worker.js'
import { prepareResponse } from './src/lib/worker-response'

type FetchHandler = (request: Request, env: unknown, ctx: unknown) => Promise<Response>

export default {
	async fetch(request: Request, env: unknown, ctx: unknown): Promise<Response> {
		const response = await (handler.fetch as FetchHandler)(request, env, ctx)
		return prepareResponse(request, response)
	}
}
