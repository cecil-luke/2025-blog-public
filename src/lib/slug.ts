export const SLUG_MAX_LENGTH = 80

const SLUG_PATTERN = /^[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)*$/

/** slug 会直接成为 URL 和仓库目录名，只允许字母、数字，用 - 或 _ 连接。合法时返回 null，否则返回提示文案。 */
export function validateSlug(slug: string): string | null {
	if (!slug) return '请填写 slug'
	if (slug.length > SLUG_MAX_LENGTH) return `slug 不能超过 ${SLUG_MAX_LENGTH} 个字符`
	if (!SLUG_PATTERN.test(slug)) return 'slug 只能用英文字母和数字，用 - 或 _ 连接，例如 my-first-post'
	return null
}
