import { generateKeyPairSync, verify } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { pemToPkcs8, signAppJwt } from './github-app-jwt'

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const pkcs1Pem = privateKey.export({ type: 'pkcs1', format: 'pem' }).toString()
const pkcs8Pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()

function decodeSegment(segment: string) {
	return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'))
}

describe('signAppJwt', () => {
	it.each([
		['PKCS#1', pkcs1Pem],
		['PKCS#8', pkcs8Pem],
		['PKCS#1 with CRLF', pkcs1Pem.replace(/\n/g, '\r\n')]
	])('signs an RS256 JWT that verifies with the public key (%s)', async (_, pem) => {
		const now = Date.UTC(2026, 10, 15)
		const jwt = await signAppJwt('12345', pem, now)
		const [header, payload, signature] = jwt.split('.')

		const seconds = Math.floor(now / 1000)
		expect(decodeSegment(header)).toEqual({ alg: 'RS256', typ: 'JWT' })
		expect(decodeSegment(payload)).toEqual({ iat: seconds - 60, exp: seconds + 8 * 60, iss: '12345' })
		expect(verify('RSA-SHA256', Buffer.from(`${header}.${payload}`), publicKey, Buffer.from(signature, 'base64url'))).toBe(true)
	})

	it('rejects a file that is not a PEM private key', async () => {
		await expect(signAppJwt('1', 'not a key')).rejects.toThrow('私钥格式不正确')
	})
})

describe('pemToPkcs8', () => {
	it('wraps PKCS#1 into the same DER that Node exports as PKCS#8', () => {
		expect(Buffer.from(pemToPkcs8(pkcs1Pem))).toEqual(privateKey.export({ type: 'pkcs8', format: 'der' }))
	})
})
