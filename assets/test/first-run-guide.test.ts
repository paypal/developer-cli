import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

// Checks assets/init-guide/init-guide.json (the page guide) the way `paypal init` reads it (strict shape, caps, links), plus
// what only this repo can check: every key in init-features.json has a guide entry, and every help a step names exists. A
// guide the CLI can't use leaves the page as a plain link list, so this keeps a broken file from being merged.

const assets = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const guideDir = path.join(assets, 'init-guide')
const raw = fs.readFileSync(path.join(guideDir, 'init-guide.json'), 'utf-8')
const guide = JSON.parse(raw) as Record<string, any>
const features = (JSON.parse(fs.readFileSync(path.join(assets, 'init-features.json'), 'utf-8')) as { features: string[] }).features

const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/
const HOSTS = new Set(['developer.paypal.com', 'www.paypal.com', 'sandbox.paypal.com', 'www.sandbox.paypal.com', 'localhost'])
// The CLI refuses the whole guide if any string has a control character (tab, newline and carriage return are fine) or a bidi
// control, so a single stray one would drop the guide page. Zero-width marks and a soft hyphen pasted from a document are
// allowed: the page escapes them.
const CONTROL = /(?![\t\n\r])\p{Cc}|[؜‎‏‪-‮⁦-⁩]/u

function strings(value: unknown, out: string[] = []): string[] {
    if (typeof value === 'string') out.push(value)
    else if (Array.isArray(value)) value.forEach((v) => strings(v, out))
    else if (value && typeof value === 'object') Object.values(value).forEach((v) => strings(v, out))
    return out
}

const all = strings(guide)

describe('assets/init-guide/init-guide.json', () => {
    it('is version 1 and at most 256 KiB', () => {
        assert.equal(guide['schemaVersion'], 1)
        assert.ok(Buffer.byteLength(raw) <= 256 * 1024)
    })

    it('has only the keys the CLI reads', () => {
        assert.deepEqual(Object.keys(guide).sort(), ['features', 'helps', 'schemaVersion', 'troubleshooting'])
        for (const [key, f] of Object.entries<any>(guide['features'])) {
            assert.deepEqual(Object.keys(f).filter((k) => !['title', 'chips', 'steps', 'result'].includes(k)), [], `${key} has an unused key`)
            for (const s of f.steps) assert.deepEqual(Object.keys(s).filter((k) => !['text', 'help'].includes(k)), [], `${key} has a step with an unused key`)
        }
        for (const [key, h] of Object.entries<any>(guide['helps'])) {
            assert.deepEqual(Object.keys(h).sort(), ['about', 'label', 'steps', 'title'], `help ${key}`)
        }
    })

    it('has every string within 2000 characters and no control or bidi characters', () => {
        for (const s of all) {
            assert.ok(s.length <= 2000, `over 2000 characters: ${s.slice(0, 60)}`)
            assert.ok(!CONTROL.test(s), `control character in: ${s.slice(0, 60)}`)
        }
    })

    it('has kebab-case keys', () => {
        for (const key of [...Object.keys(guide['features']), ...Object.keys(guide['helps'])]) assert.match(key, ID)
    })

    it('has an entry for every feature in init-features.json', () => {
        for (const key of features) assert.ok(guide['features'][key], `no guide entry for ${key}`)
    })

    it('only names helps it defines, and uses each help it defines', () => {
        const used = new Set<string>()
        for (const [key, f] of Object.entries<any>(guide['features'])) {
            for (const s of f.steps) {
                if (s.help === undefined) continue
                assert.ok(guide['helps'][s.help], `${key} names unknown help ${s.help}`)
                used.add(s.help)
            }
        }
        for (const name of Object.keys(guide['helps'])) assert.ok(used.has(name), `help ${name} is never used`)
    })

    it('links only to https URLs on the allowed hosts', () => {
        for (const s of all) {
            for (const m of s.matchAll(/\[[^\]]*\]\(([^)\s]*)\)/g)) {
                const url = new URL(m[1] as string)
                assert.equal(url.protocol, 'https:', `non-https link: ${m[1]}`)
                assert.ok(HOSTS.has(url.hostname), `link host not allowed: ${url.hostname}`)
            }
        }
    })

    it('has a title, at least one step and a result for every feature', () => {
        for (const [key, f] of Object.entries<any>(guide['features'])) {
            assert.ok(f.title, `${key} has no title`)
            assert.ok(f.steps.length > 0, `${key} has no steps`)
            assert.ok(f.result, `${key} has no result`)
        }
    })
})
