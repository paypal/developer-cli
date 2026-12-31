import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

// Checks assets/init-guide/layout-template.html the way `paypal init` reads it: a page shell plus fragments, each with
// the slots it may and must hold, and nothing that runs code or loads a resource. A template the CLI refuses leaves the
// page as a plain link list, so this keeps a broken file from being merged.

const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'init-guide', 'layout-template.html')
const raw = fs.readFileSync(file, 'utf-8')

const PARTS: Record<string, { required: string[]; optional: string[] }> = {
    shell: { required: ['cards'], optional: ['more', 'troubleshooting'] },
    'card-open': { required: ['id', 'title', 'body'], optional: ['chips'] },
    'card-closed': { required: ['id', 'title', 'body'], optional: ['chips'] },
    chips: { required: ['chips'], optional: [] },
    chip: { required: ['text'], optional: [] },
    body: { required: ['steps'], optional: ['result', 'open'] },
    step: { required: ['n', 'text'], optional: [] },
    'step-help': { required: ['n', 'text', 'label', 'title'], optional: ['about', 'helpsteps'] },
    'help-step': { required: ['text'], optional: [] },
    result: { required: ['text'], optional: [] },
    open: { required: ['href', 'label'], optional: [] },
    more: { required: ['links'], optional: [] },
    troubleshooting: { required: ['rows'], optional: [] },
    row: { required: ['symptom', 'fix'], optional: [] },
}
const FRAGMENT = /<!-- @fragment ([a-z-]+) -->\n?([\s\S]*?)<!-- @end -->\n?/g
const parts: Record<string, string> = { shell: raw.replace(FRAGMENT, '') }
for (const m of raw.matchAll(FRAGMENT)) {
    assert.ok(!(m[1] as string in parts), `fragment ${m[1]} appears twice`)
    parts[m[1] as string] = m[2] as string
}

describe('assets/init-guide/layout-template.html', () => {
    it('is at most 128 KiB, with no control characters', () => {
        assert.ok(Buffer.byteLength(raw) <= 128 * 1024)
        assert.ok(!/(?![\t\n\r])\p{Cc}/u.test(raw))
    })

    it('has the shell and exactly the known fragments', () => {
        assert.deepEqual(Object.keys(parts).sort(), Object.keys(PARTS).sort())
        assert.ok(!/<!-- @(fragment|end)/.test(parts['shell'] as string), 'a fragment is not closed')
    })

    it('holds only the slots each part allows, and every required one', () => {
        for (const [name, spec] of Object.entries(PARTS)) {
            const found = [...(parts[name] as string).matchAll(/\{\{([^{}]*)\}\}/g)].map((m) => m[1] as string)
            for (const slot of found) assert.ok([...spec.required, ...spec.optional].includes(slot), `${name} has the slot {{${slot}}}`)
            for (const slot of spec.required) assert.ok(found.includes(slot), `${name} lacks {{${slot}}}`)
        }
    })

    it('is static markup: no script, frame, form, image or other element that runs or loads something', () => {
        assert.ok(!/<\s*(script|iframe|frame|frameset|object|embed|applet|link|base|form|input|button|textarea|select|img|picture|source|track|audio|video|canvas|svg|math|portal|template|noscript)\b/i.test(raw))
        assert.ok(!/\bon[a-z]+\s*=/i.test(raw), 'event-handler attribute')
        assert.ok(!/\b(src|srcdoc|srcset|action|formaction|data|poster|background|ping|manifest)\s*=/i.test(raw), 'resource attribute')
        assert.ok(!/http-equiv/i.test(raw))
        assert.ok(!/javascript\s*:|data\s*:|vbscript\s*:/i.test(raw))
        assert.ok(!/\bhttps?\s*:|\/\/[a-z0-9.-]+\.[a-z]/i.test(raw), 'web address')
        assert.ok(!/url\s*\(|@import|expression\s*\(|behavior\s*:|-moz-binding/i.test(raw), 'CSS resource reference')
    })

    it('uses {{href}} only as href="{{href}}", and no slot inside <style>', () => {
        for (const text of Object.values(parts)) {
            assert.ok(!text.replace(/href="\{\{href\}\}"/g, '').includes('{{href}}'))
        }
        for (const m of raw.matchAll(/<style\b[\s\S]*?<\/style>/gi)) assert.ok(!m[0].includes('{{'))
    })
})
