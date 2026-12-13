/**
 * 用浏览器自带的 WebCrypto 签 GitHub App JWT（RS256）。
 * GitHub 下载的私钥是 PKCS#1（BEGIN RSA PRIVATE KEY），WebCrypto 只认 PKCS#8，需要先包一层。
 */

// SEQUENCE { OID 1.2.840.113549.1.1.1 (rsaEncryption), NULL }
const RSA_ALGORITHM_IDENTIFIER = [0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00]

function derLength(length: number): number[] {
	if (length < 0x80) return [length]
	const bytes: number[] = []
	for (let n = length; n > 0; n = Math.floor(n / 256)) bytes.unshift(n % 256)
	return [0x80 | bytes.length, ...bytes]
}

function derNode(tag: number, body: Uint8Array): Uint8Array<ArrayBuffer> {
	const head = [tag, ...derLength(body.length)]
	const out = new Uint8Array(head.length + body.length)
	out.set(head, 0)
	out.set(body, head.length)
	return out
}

function concatBytes(...parts: ArrayLike<number>[]): Uint8Array<ArrayBuffer> {
	const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
	let offset = 0
	for (const part of parts) {
		out.set(part, offset)
		offset += part.length
	}
	return out
}

/** PKCS#8 PrivateKeyInfo = SEQUENCE { INTEGER 0, AlgorithmIdentifier, OCTET STRING { PKCS#1 } } */
export function pkcs1ToPkcs8(pkcs1: Uint8Array): Uint8Array<ArrayBuffer> {
	const version = [0x02, 0x01, 0x00]
	return derNode(0x30, concatBytes(version, RSA_ALGORITHM_IDENTIFIER, derNode(0x04, pkcs1)))
}

function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
	const binary = atob(base64)
	const bytes = new Uint8Array(binary.length)
	for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
	return bytes
}

function bytesToBase64Url(bytes: Uint8Array): string {
	let binary = ''
	for (const byte of bytes) binary += String.fromCharCode(byte)
	return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function jsonToBase64Url(value: unknown): string {
	return bytesToBase64Url(new TextEncoder().encode(JSON.stringify(value)))
}

/** 支持 PKCS#1（GitHub 默认）和 PKCS#8 两种 PEM。 */
export function pemToPkcs8(pem: string): Uint8Array<ArrayBuffer> {
	const match = pem.match(/-----BEGIN (RSA )?PRIVATE KEY-----([\s\S]+?)-----END (?:RSA )?PRIVATE KEY-----/)
	if (!match) throw new Error('私钥格式不正确，请选择 GitHub App 下载的 .pem 文件')
	const der = base64ToBytes(match[2].replace(/\s+/g, ''))
	return match[1] ? pkcs1ToPkcs8(der) : der
}

export async function signAppJwt(appId: string, privateKeyPem: string, nowMs = Date.now()): Promise<string> {
	const now = Math.floor(nowMs / 1000)
	const header = { alg: 'RS256', typ: 'JWT' }
	// iat 往前拨 60 秒，容忍本机时钟偏差；GitHub 要求 exp 不超过 10 分钟
	const payload = { iat: now - 60, exp: now + 8 * 60, iss: appId }
	const signingInput = `${jsonToBase64Url(header)}.${jsonToBase64Url(payload)}`

	const key = await crypto.subtle.importKey('pkcs8', pemToPkcs8(privateKeyPem), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
	const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(signingInput))
	return `${signingInput}.${bytesToBase64Url(new Uint8Array(signature))}`
}
