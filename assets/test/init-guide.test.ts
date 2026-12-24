import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

// Checks assets/init-guide.json the way `paypal init` reads it (strict shape, caps, links), plus
// what only this repo can check: every key in init-features.json has a guide entry, and every
// reference inside the guide resolves. A guide the CLI can't use makes `init` fall back to its
// built-in steps, so this keeps a broken file from being merged.

const assets = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const raw = fs.readFileSync(path.join(assets, 'init-guide.json'), 'utf-8')
const guide = JSON.parse(raw) as Record<string, any>
const features = (JSON.parse(fs.readFileSync(path.join(assets, 'init-features.json'), 'utf-8')) as { features: string[] }).features

const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/
const HOSTS = new Set(['developer.paypal.com', 'www.paypal.com', 'sandbox.paypal.com', 'www.sandbox.paypal.com', 'localhost'])
const PLACEHOLDERS = new Set(['DIR', 'PORT', 'COUNT'])
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/

function strings(value: unknown, out: string[] = []): string[] {
    if (typeof value === 'string') out.push(value)
    else if (Array.isArray(value)) value.forEach((v) => strings(v, out))
    else if (value && typeof value === 'object') Object.values(value).forEach((v) => strings(v, out))
    return out
}

const all = strings(guide)
const stepIds = new Set<string>((guide['steps'] ?? []).map((s: { id: string }) => s.id))

describe('assets/init-guide.json', () => {
    it('is version 1 and at most 256 KiB', () => {
        assert.equal(guide['schemaVersion'], 1)
        assert.ok(Buffer.byteLength(raw) <= 256 * 1024)
    })

    it('has every string within 2000 characters and no control characters', () => {
        for (const s of all) {
            assert.ok(s.length <= 2000, `over 2000 characters: ${s.slice(0, 60)}`)
            assert.ok(!CONTROL.test(s), `control character in: ${s.slice(0, 60)}`)
        }
    })

    it('has kebab-case ids, unique within steps and groups', () => {
        for (const list of [guide['steps'], guide['groups']] as Array<Array<{ id: string }>>) {
            const ids = list.map((e) => e.id)
            ids.forEach((id) => assert.match(id, ID))
            assert.equal(new Set(ids).size, ids.length, 'duplicate id')
        }
        for (const key of [...Object.keys(guide['features']), ...Object.keys(guide['capabilities'])]) assert.match(key, ID)
    })

    it('has an entry for every feature in init-features.json', () => {
        for (const key of features) assert.ok(guide['features'][key], `no guide entry for ${key}`)
    })

    it('only requires capabilities it defines', () => {
        for (const [key, f] of Object.entries<any>(guide['features'])) {
            for (const need of f.requires ?? []) assert.ok(guide['capabilities'][need], `${key} requires unknown capability ${need}`)
        }
    })

    it('has at most three test groups, so the terminal stays short', () => {
        assert.ok(guide['groups'].length <= 3)
    })

    it('puts every selected feature in some group, so nothing falls to an automatic group', () => {
        for (const [key, f] of Object.entries<any>(guide['features'])) {
            const hit = guide['groups'].some((g: any) =>
                (g.match.tag === undefined || (f.tags ?? []).includes(g.match.tag))
                && (g.match.requires === undefined || (f.requires ?? []).includes(g.match.requires))
                && (g.match.tag !== undefined || g.match.requires !== undefined))
            assert.ok(hit, `${key} matches no group rule`)
        }
    })

    it('refers only to steps and placeholders that exist', () => {
        for (const s of all) {
            for (const m of s.matchAll(/\{\{([^{}]*)\}\}/g)) {
                const name = m[1] as string
                if (name.startsWith('STEP:')) assert.ok(stepIds.has(name.slice(5)), `unknown step reference {{${name}}}`)
                else assert.ok(PLACEHOLDERS.has(name), `unknown placeholder {{${name}}}`)
            }
        }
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

    it('has a title and a success text for every feature card', () => {
        for (const [key, f] of Object.entries<any>(guide['features'])) {
            assert.ok(f.title, `${key} has no title`)
            assert.ok(f.card?.success, `${key} has no success text`)
        }
    })

    it('conforms to the published schema file (required fields and enums)', () => {
        const schema = JSON.parse(fs.readFileSync(path.join(assets, 'init-guide.schema.json'), 'utf-8'))
        assert.deepEqual(schema.required, ['schemaVersion'])
        const sections = schema.$defs.step.properties.section.enum as string[]
        for (const s of guide['steps']) {
            for (const req of schema.$defs.step.required) assert.ok(s[req] !== undefined, `step ${s.id} lacks ${req}`)
            assert.ok(sections.includes(s.section), `step ${s.id} has section ${s.section}`)
        }
        for (const g of guide['groups']) for (const req of schema.$defs.group.required) assert.ok(g[req] !== undefined, `group ${g.id} lacks ${req}`)
    })
})
