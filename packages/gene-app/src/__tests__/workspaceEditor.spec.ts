/**
 * The workspace editor: the open workspace with its actions - and another
 * workspace file, read-only, with a way to open it.
 */
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import WorkspaceEditor from '../workspace/WorkspaceEditor.vue'
import type { OverviewSection, WorkspaceOverview } from '../services/workspaceOverview'

const connect = { id: 'connect', title: 'Verbinden', icon: 'pi pi-sync', run: () => {} }
/** A section as the Atlas plugin contributes it */
const atlasSection: OverviewSection = {
  id: 'atlas',
  title: 'Atlas',
  icon: 'pi pi-globe',
  emptyText: 'Keine Atlas-Verbindungen eingetragen.',
  entries: [{ key: 'a0', label: 'jena', location: 'https://atlas', status: 'disconnected' }],
  actions: () => [connect],
}

const base: WorkspaceOverview = {
  models: [
    { key: 'm0', label: 'university', location: 'uni/university.ecore', status: 'not-loaded' },
    { key: 'm1', label: 'gone', location: 'uni/gone.ecore', status: 'missing' },
  ],
  instances: [{ key: 'i0', label: 'a.xmi', location: 'uni/a.xmi', status: 'loaded' }],
  constraints: [],
  resolvers: [],
  sections: [atlasSection],
}

function editor(readonly: boolean, overview: WorkspaceOverview = base, path = 'uni/uni.wsp') {
  return mount(WorkspaceEditor, {
    props: { name: 'uni', path, dirty: false, overview, addableModels: [], addableInstances: [], readonly },
  })
}

describe('workspace editor', () => {
  it('the open workspace: save, add, open, remove, connect', () => {
    const wrapper = editor(false)
    expect(wrapper.find('[data-testid="gene.WorkspaceEditor.Save"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="gene.WorkspaceEditor.model.Add"]').exists()).toBe(true)
    expect(wrapper.findAll('.ws-icon-btn--danger')).toHaveLength(3)
    expect(wrapper.find('[title="Verbinden"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('nicht geladen')
  })

  it('the open workspace can be closed; a previewed one cannot', async () => {
    const wrapper = editor(false)
    await wrapper.find('[data-testid="gene.WorkspaceEditor.Close"]').trigger('click')
    expect(wrapper.emitted('close')).toHaveLength(1)
    expect(editor(true).find('[data-testid="gene.WorkspaceEditor.Close"]').exists()).toBe(false)
  })

  it('an EMF workspace lists its models and resolvers, a CWM workspace does not', () => {
    expect(editor(false).find('[data-testid="gene.WorkspaceEditor.model"]').exists()).toBe(true)
    const cwm = editor(false, base, 'uni/uni.cws')
    expect(cwm.find('[data-testid="gene.WorkspaceEditor.model"]').exists()).toBe(false)
    expect(cwm.find('[data-testid="gene.WorkspaceEditor.instance"]').exists()).toBe(true)
    // Resolvers find metamodels - a CWM workspace has them from the UI
    expect(cwm.find('[data-testid="gene.WorkspaceEditor.resolvers"]').exists()).toBe(false)
    expect(editor(false).find('[data-testid="gene.WorkspaceEditor.resolvers"]').exists()).toBe(true)
  })

  it('a template offers a new instance file at the instances: named, then created', async () => {
    const wrapper = mount(WorkspaceEditor, {
      props: {
        name: 'uni', path: 'uni/uni.cws', dirty: false, overview: base, addableModels: [], addableInstances: [],
        templates: [{ id: 'cwm-model', label: 'Neues CWM-Modell', icon: 'pi pi-map' }],
      },
    })
    expect(wrapper.find('[data-testid="gene.WorkspaceEditor.instance.New.cwm-model"]').exists()).toBe(false)
    await wrapper.find('[data-testid="gene.WorkspaceEditor.instance.Add"]').trigger('click')
    await wrapper.find('[data-testid="gene.WorkspaceEditor.instance.New.cwm-model"]').trigger('click')
    const input = wrapper.find('[data-testid="gene.WorkspaceEditor.instance.New.cwm-model.Name"]')
    await input.setValue('Schulwesen')
    await wrapper.find('form.ws-new-form').trigger('submit')
    expect(wrapper.emitted('create')).toEqual([['cwm-model', 'Schulwesen']])
  })

  it('a notice for the user is shown', () => {
    const wrapper = mount(WorkspaceEditor, {
      props: { name: 'uni', path: 'uni/uni.cws', dirty: false, overview: base, addableModels: [], addableInstances: [], notice: 'Das CWM-Metamodell ist nicht geladen.' },
    })
    expect(wrapper.find('[data-testid="gene.WorkspaceEditor.Notice"]').text()).toContain('nicht geladen')
  })

  it('a contributed action goes out as an event', async () => {
    const wrapper = editor(false)
    await wrapper.find('[data-testid="gene.WorkspaceEditor.atlas.connect"]').trigger('click')
    expect(wrapper.emitted('action')).toEqual([[connect]])
  })

  it('without the Atlas plugin no Atlas section, no Atlas wording', () => {
    const wrapper = editor(false, { ...base, sections: [] })
    expect(wrapper.find('[data-testid="gene.WorkspaceEditor.atlas"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Atlas')
    expect(wrapper.find('[title="Verbinden"]').exists()).toBe(false)
  })

  it('a model behind a URI scheme cannot be opened as a file', () => {
    const wrapper = editor(false, {
      ...base,
      models: [{ key: 'm', label: 'u', location: 'atlas://u.ecore', status: 'not-loaded' }],
    })
    expect(wrapper.find('[data-testid="gene.WorkspaceEditor.model"] [title="Öffnen"]').attributes('disabled')).toBeDefined()
  })

  it('another workspace: read-only, only missing files named, a button to open it', async () => {
    const wrapper = editor(true)
    expect(wrapper.text()).toContain('Vorschau')
    expect(wrapper.find('[data-testid="gene.WorkspaceEditor.Save"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="gene.WorkspaceEditor.model.Add"]').exists()).toBe(false)
    expect(wrapper.findAll('.ws-icon-btn')).toHaveLength(0)
    expect(wrapper.text()).toContain('nicht gefunden')
    expect(wrapper.text()).not.toContain('nicht geladen')
    expect(wrapper.text()).not.toContain('getrennt')

    await wrapper.find('[data-testid="gene.WorkspaceEditor.OpenWorkspace"]').trigger('click')
    expect(wrapper.emitted('openWorkspace')).toHaveLength(1)
  })
})
