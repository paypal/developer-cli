import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const assetsDir = path.resolve(import.meta.dirname, '..')
const readJson = (rel: string): any => JSON.parse(fs.readFileSync(path.join(assetsDir, rel), 'utf-8'))

const KEY = /^[a-z0-9]+(-[a-z0-9]+)*$/
const PLACEHOLDERS = new Set(['outDir', 'port'])

const categoriesDoc = readJson('init-guide/basic-steps-categories.json')
const mappingDoc = readJson('init-guide/basic-steps-mapping.json')
const features: string[] = readJson('init-features.json').features
const categories: Record<string, Array<{ text?: string, include?: string }>> = categoriesDoc.categories

test('both files declare schemaVersion 1', () => {
    assert.equal(categoriesDoc.schemaVersion, 1)
    assert.equal(mappingDoc.schemaVersion, 1)
})

test('there is a common category', () => {
    assert.ok(Array.isArray(categories.common) && categories.common.length > 0)
})

test('category names are kebab-case and every step is exactly one of text or include', () => {
    for (const [name, steps] of Object.entries(categories)) {
        assert.match(name, KEY)
        assert.ok(Array.isArray(steps), `${name} is a list`)
        for (const step of steps) {
            const keys = Object.keys(step)
            assert.equal(keys.length, 1, `${name}: a step has one key`)
            assert.ok(keys[0] === 'text' || keys[0] === 'include', `${name}: unknown key ${keys[0]}`)
            const value = (step as Record<string, unknown>)[keys[0]]
            assert.equal(typeof value, 'string')
            assert.ok((value as string).length > 0)
        }
    }
})

test('includes point to existing categories and never form a cycle', () => {
    const visit = (name: string, trail: string[]): void => {
        assert.ok(categories[name], `unknown category ${name} (via ${trail.join(' > ')})`)
        assert.ok(!trail.includes(name), `cycle: ${[...trail, name].join(' > ')}`)
        for (const step of categories[name]) if (step.include) visit(step.include, [...trail, name])
    }
    for (const name of Object.keys(categories)) visit(name, [])
})

test('step text only uses known placeholders', () => {
    for (const steps of Object.values(categories)) {
        for (const step of steps) {
            for (const m of (step.text ?? '').matchAll(/\{\{(\w+)\}\}/g)) {
                assert.ok(PLACEHOLDERS.has(m[1]), `unknown placeholder ${m[1]}`)
            }
        }
    }
})

test('the mapping only names allowlisted features and existing categories', () => {
    for (const [feature, entry] of Object.entries<any>(mappingDoc.features)) {
        assert.ok(features.includes(feature), `${feature} is not in init-features.json`)
        for (const c of entry.categories ?? []) assert.ok(categories[c], `${feature}: unknown category ${c}`)
    }
})

// The CLI refuses a basic-steps file whose step holds a control or format character (zero-width joiner, soft hyphen,
// bidi override, ESC, …), a tab or newline, or text that tells the user to run a `paypal` command (`paypal init`, `paypal webhook`, …): it then prints no steps at all.
const REFUSED = /[\p{Cc}\p{Cf}]/u
const PAYPAL_COMMAND = /(^|[\s`'"(])paypal\s+(init|update|version|project|webhook|events|dev|skill|help)\b/

test('step text has no control or format characters and names no paypal command', () => {
    for (const [name, steps] of Object.entries(categories)) {
        for (const step of steps) {
            if (step.text === undefined) continue
            assert.ok(!REFUSED.test(step.text), `${name}: control or format character in: ${step.text.slice(0, 60)}`)
            assert.ok(!PAYPAL_COMMAND.test(step.text), `${name}: names a paypal command: ${step.text.slice(0, 60)}`)
        }
    }
})
