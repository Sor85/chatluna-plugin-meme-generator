// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { SchemaForm } from '@chatluna/ui-schema-form/client'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { Config } from '../src/config'

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
vi.stubGlobal('ResizeObserver', class {
  observe() {}
  unobserve() {}
  disconnect() {}
})
afterAll(() => vi.unstubAllGlobals())

let root: Root | undefined
let container: HTMLDivElement

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  container?.remove()
})

/** The plugin settings page as the host renders it: the whole `Config` in one SchemaForm. */
async function mount(value: Record<string, unknown>) {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root?.render(<SchemaForm schema={Config} value={value} initial={value} onChange={() => {}} />))
  return container.textContent ?? ''
}

// The 按会话设置 description names some groups itself, so check titles and fields it does not mention.
const conversation = ['触发方式', '模型调用', '列表输出', '文案与头像补全', '随机触发', '错误回复', '生成命令', '排除纯文字模板']
const plugin = ['基础设置', '后端地址', '按会话设置', '动作排队与缓存设置', '运行设置', '开发者模式']

describe('插件设置表单', () => {
  it('按会话设置关闭时显示会话级分组，每组只有一个标题', async () => {
    const text = await mount({})
    for (const title of [...plugin, ...conversation]) expect(text).toContain(title)
    for (const title of ['触发方式', '随机触发', '错误回复']) expect(text.split(title)).toHaveLength(2)
  })

  it('按会话设置开启时不再显示会话级分组与字段', async () => {
    const text = await mount({ enableConversationSettings: true })
    for (const title of plugin) expect(text).toContain(title)
    for (const title of conversation) expect(text).not.toContain(title)
  })
})
