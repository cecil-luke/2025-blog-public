import { describe, expect, it } from 'vitest'
import blogIndex from '../../public/blogs/index.json'
import { SLUG_MAX_LENGTH, validateSlug } from './slug'

describe('validateSlug', () => {
	it('accepts every slug that is already published', () => {
		for (const { slug } of blogIndex) expect(validateSlug(slug), slug).toBeNull()
	})

	it.each(['my-first-post', 'Test', 'a_b-c1', 'plan-b'])('accepts %s', slug => {
		expect(validateSlug(slug)).toBeNull()
	})

	it.each(['', 'has space', '中文标题', 'a/b', '../etc', 'a.b', '-lead', 'trail-', 'double--dash', 'a?b'])('rejects %j', slug => {
		expect(validateSlug(slug)).not.toBeNull()
	})

	it('limits the length', () => {
		expect(validateSlug('a'.repeat(SLUG_MAX_LENGTH))).toBeNull()
		expect(validateSlug('a'.repeat(SLUG_MAX_LENGTH + 1))).not.toBeNull()
	})
})
