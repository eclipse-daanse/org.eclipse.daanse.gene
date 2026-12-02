/**
 * The package resolver kinds of the workspace settings come from the plugins.
 *
 * Without the Atlas plugin the settings know the local registry only: no
 * "Model Atlas" to choose, and an Atlas resolver the workspace still carries
 * is not shown. With the plugin, the kind and its form are back as before.
 */
import { describe, it, expect, afterEach, beforeAll } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { ref } from 'vue'

import type { ResolverKind } from 'gene-contracts'
import { knownResolverKinds, resolverKinds } from '../resolverKinds'

/** As the Atlas plugin contributes it */
const ATLAS: ResolverKind = {
  kind: 'MODEL_ATLAS',
  label: 'Model Atlas',
  icon: 'pi pi-globe',
  defaultName: 'Atlas Server',
  fields: [
    { name: 'baseUrl', label: 'Server URL', required: true },
    { name: 'scopeName', label: 'Scope', required: true },
    { name: 'stage', label: 'Stage', initial: 'release' },
  ],
  describe: (v) => `${v.baseUrl} / ${v.scopeName} @ ${v.stage}`,
}

/*
 * PrimeVue's Button comes through `tsm:primevue` and does not bootstrap in
 * tests; a plain button stands in for it, everything else stays.
 */
let WorkspaceSettingsDialog: any
beforeAll(async () => {
  const vue = await import('vue')
  const tsm = (globalThis as any).__tsm__
  const previous = tsm?.require?.bind(tsm)
  const Button = vue.defineComponent({
    name: 'Button',
    props: { label: String, icon: String, disabled: Boolean },
    emits: ['click'],
    setup: (props, { emit }) => () =>
      vue.h('button', { disabled: props.disabled || undefined, onClick: () => emit('click') }, props.label ?? ''),
  })
  ;(globalThis as any).__tsm__ = {
    ...tsm,
    require: (id: string) => {
      const found = previous?.(id) ?? (id === 'vue' ? vue : {})
      return id === 'primevue' ? { ...found, Button } : found
    },
    register: tsm?.register ?? (() => {}),
  }
  WorkspaceSettingsDialog = (await import('../components/WorkspaceSettingsDialog.vue')).default
})

function settingsWith(resolvers: Array<Record<string, unknown>>) {
  const added: unknown[] = []
  const editorConfig = {
    initialized: ref(true),
    dirty: ref(false),
    workspaceFileEntry: ref(null),
    packageResolverChain: ref({ resolvers }),
    addPackageResolver: (options: unknown) => added.push(options),
  }
  const tsm = { getService: (id: string) => (id === 'gene.editor.config' ? editorConfig : undefined) }
  const wrapper = mount(WorkspaceSettingsDialog, {
    props: { visible: true, initialSection: 'resolvers' },
    global: { provide: { tsm }, stubs: { teleport: true }, directives: { tooltip: {} } },
  })
  return { wrapper, added }
}

/** The category renders after two frames and a task */
async function rendered() {
  for (let i = 0; i < 3; i++) {
    await new Promise((r) => setTimeout(r, 20))
    await flushPromises()
  }
}

const RESOLVERS = [
  { name: 'Local', kind: 'LOCAL', enabled: true },
  { name: 'Company', kind: 'MODEL_ATLAS', enabled: true, baseUrl: 'https://atlas', scopeName: 'jena', stage: 'release' },
]

describe('package resolver kinds', () => {
  afterEach(() => resolverKinds.unregister('MODEL_ATLAS'))

  it('the local registry is always there; others only while registered', () => {
    expect(knownResolverKinds().map((k) => k.kind)).toEqual(['LOCAL'])
    const unregister = resolverKinds.register(ATLAS)
    expect(knownResolverKinds().map((k) => k.kind)).toEqual(['LOCAL', 'MODEL_ATLAS'])
    unregister()
    expect(knownResolverKinds().map((k) => k.kind)).toEqual(['LOCAL'])
  })

  it('without the Atlas plugin: no Atlas kind, the Atlas resolver of the workspace hidden', async () => {
    const { wrapper } = settingsWith(RESOLVERS)
    await rendered()
    const text = wrapper.text()
    expect(text).toContain('Local')
    expect(text).not.toContain('Atlas')
    expect(text).not.toContain('Company')
    expect(text).not.toContain('Server URL')
    expect(wrapper.findAll('.resolver-item')).toHaveLength(1)
  })

  it('with the Atlas plugin: kind, form and details as before', async () => {
    resolverKinds.register(ATLAS)
    const { wrapper, added } = settingsWith(RESOLVERS)
    await rendered()
    const text = wrapper.text()
    expect(wrapper.findAll('.resolver-item')).toHaveLength(2)
    expect(text).toContain('Company')
    expect(text).toContain('Model Atlas')
    expect(text).toContain('https://atlas / jena @ release')
    // The Atlas kind is preselected, with its fields
    expect(text).toContain('Server URL')
    const inputs = wrapper.findAll('input.resolver-input')
    // name, baseUrl, scopeName, stage
    expect(inputs).toHaveLength(4)
    expect((inputs[3]!.element as HTMLInputElement).value).toBe('release')

    await inputs[1]!.setValue('https://other')
    await inputs[2]!.setValue('main')
    const add = wrapper.findAll('button').find((b) => b.text().includes('Add Resolver'))!
    await add.trigger('click')
    expect(added).toEqual([
      { name: 'Atlas Server', kind: 'MODEL_ATLAS', enabled: true, baseUrl: 'https://other', scopeName: 'main', stage: 'release' },
    ])
  })
})
