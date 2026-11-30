import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { Schema } from '@chatluna/schema'
import { Config, ROUTE_KEYS, defaultConfig, pickRouteSettings, routeSchema } from '../src/config'

/** The plugin settings groups shown for a 按会话设置 value: each conversation group is a union picked by that switch. */
function visibleGroups(enableConversationSettings: boolean): Schema[] {
  return (Config.list ?? []).flatMap((group) => {
    if (group.type !== 'union') return group.meta.hidden ? [] : [group]
    const branch = (group.list ?? []).find((item) => item.dict?.enableConversationSettings.value === enableConversationSettings)
    return branch && fieldsOf(branch).some(([, field]) => !field.meta.hidden) ? [branch] : []
  })
}
function fieldsOf(group: Schema): [string, Schema][] {
  return Object.entries(group.dict ?? {}).filter(([, field]) => field.type !== 'const')
}

describe('配置与项目说明', () => {
  it('按会话设置默认关闭，会话级分组随开关在插件设置中显示或隐藏', () => {
    expect(defaultConfig.enableConversationSettings).toBe(false)
    const off = visibleGroups(false)
    expect(off.map((group) => [group.meta.description, group.meta.collapse === true])).toEqual([
      ['基础设置', false], ['触发方式', false], ['模板筛选', false], ['模型调用', false], ['列表输出', true],
      ['文案与头像补全', true], ['随机触发', true], ['错误回复', true], ['动作排队与缓存设置', true], ['运行设置', true], ['开发者模式', true]
    ])
    expect(visibleGroups(true).map((group) => group.meta.description)).toEqual(['基础设置', '动作排队与缓存设置', '运行设置', '开发者模式'])
    // One heading per group: the host draws a heading for every titled or collapse-declared node, and a collapse header whenever `collapse` is set.
    for (const group of off) {
      expect(group.type).toBe('object')
      expect(group.meta.collapse === undefined || group.meta.collapse === true).toBe(true)
      for (const [, field] of fieldsOf(group)) expect(field.meta.description === undefined || field.type !== 'object' || field.meta.collapse === undefined).toBe(true)
    }
    const global = visibleGroups(true).flatMap(fieldsOf).map(([key]) => key)
    const route = (routeSchema(pickRouteSettings(defaultConfig)).list ?? []).flatMap((group) => Object.keys(group.dict ?? {}))
    expect(new Set(route).size).toBe(route.length)
    expect(route.sort()).toEqual([...ROUTE_KEYS].sort())
    expect(global.filter((key) => route.includes(key))).toEqual([])
    expect(off.flatMap(fieldsOf).map(([key]) => key).sort()).toEqual([...global, ...route].sort())
    expect([...global, ...route, 'groupExcludedMemeKeys'].sort()).toEqual(Object.keys(defaultConfig).sort())
  })
  it('切换开关保留会话级取值，开启后作为对话设置的默认值', () => {
    const fields = { enableQuotedTextTrigger: true, excludedMemeKeys: ['hello'], groupExcludedMemeKeys: [{ groupId: '1', excludedMemeKeys: ['x'] }] }
    for (const enableConversationSettings of [false, true]) {
      const saved = Config({ ...fields, enableConversationSettings })
      expect(saved).toMatchObject(fields)
      const route = routeSchema(pickRouteSettings(saved))
      expect(route({})).toMatchObject({ enableQuotedTextTrigger: true, excludedMemeKeys: ['hello'] })
      expect(route({ enableQuotedTextTrigger: false }).enableQuotedTextTrigger).toBe(false)
      expect(route({})).not.toHaveProperty('groupExcludedMemeKeys')
      expect(() => Config({ enableConversationSettings, randomDedupeWindowHours: 721 })).toThrow()
    }
    const hidden = (Config.list ?? []).filter((group) => group.meta.hidden)
    expect(hidden.flatMap((group) => Object.values(group.dict ?? {})).every((field) => field.meta.hidden)).toBe(true)
  })
  it('默认配置一致，所有可见字段有中文标签和陈述式说明', () => {
    expect(Config({})).toEqual(defaultConfig)
    const route = routeSchema(pickRouteSettings(defaultConfig))
    expect((route.list ?? []).map((group) => [group.meta.description, group.meta.collapse === true])).toEqual([
      ['触发方式', false], ['模板筛选', false], ['模型调用', false], ['列表输出', true], ['文案与头像补全', true], ['随机触发', true], ['错误回复', true]
    ])
    for (const group of visibleGroups(false)) {
      for (const [, field] of fieldsOf(group)) {
        expect(field.meta.label).toBeTruthy()
        expect(typeof field.meta.description).toBe('string')
        expect(field.meta.description).not.toContain('是否')
      }
    }
    expect(defaultConfig.randomDedupeWindowHours).toBe(24)
    expect(defaultConfig.emptyTextAutoFillRules.map((rule) => rule.weight)).toEqual([100, 100])
    expect(defaultConfig.randomMemeBucketWeightRules).toHaveLength(5)
  })
  it('权重数组与模板 key 数组使用插件专属角色', () => {
    const fields = Object.fromEntries(visibleGroups(false).flatMap(fieldsOf))
    expect(fields.randomMemeBucketWeightRules.meta.role).toBe('meme-generator:weights')
    expect(fields.emptyTextAutoFillRules.meta.role).toBe('meme-generator:weights')
    expect(fields.excludedMemeKeys.meta.role).toBe('meme-generator:excluded-templates')
    expect(fields.promptMemeKeys.meta.role).toBe('meme-generator:templates')
  })
  it('保留宿主识别客户端构建所需的依赖声明', () => {
    const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
    expect(manifest.devDependencies['@chatluna/ui-client']).toBe('workspace:*')
  })
  it('无前缀模板键默认开启，显式关闭值保持不变', () => {
    const fields = Object.fromEntries((routeSchema(pickRouteSettings(defaultConfig)).list ?? []).flatMap((group) => Object.entries(group.dict ?? {})))
    expect(defaultConfig.allowKeyWithoutPrefixTrigger).toBe(true)
    expect(fields.allowKeyWithoutPrefixTrigger.meta.default).toBe(true)
    expect(Config({}).allowKeyWithoutPrefixTrigger).toBe(true)
    expect(Config({ allowKeyWithoutPrefixTrigger: false }).allowKeyWithoutPrefixTrigger).toBe(false)
  })
  it('不提供旧版工具回复兼容项或动作参考提示词', () => {
    const fields = Object.fromEntries(visibleGroups(false).flatMap(fieldsOf))
    for (const name of ['injectMemeXmlToolAsReplyTool', 'memeXmlReferencePrompt', 'enableMemeXmlTool']) {
      expect(fields).not.toHaveProperty(name)
      expect(defaultConfig).not.toHaveProperty(name)
      expect(Config({})).not.toHaveProperty(name)
    }
    expect(fields.baseUrl).toBeDefined()
  })
  it('仅保留关键词检索缓存配置，不提供嵌入模型或阈值选项', () => {
    const fields = Object.fromEntries(visibleGroups(false).flatMap(fieldsOf))
    for (const name of ['memeSearchEmbeddingModel', 'memeSearchSemanticThreshold']) {
      expect(fields).not.toHaveProperty(name)
      expect(defaultConfig).not.toHaveProperty(name)
      expect(Config({})).not.toHaveProperty(name)
    }
    expect(Config({}).memeSearchCacheMinutes).toBe(30)
    expect(() => Config({ memeSearchCacheMinutes: 0 })).toThrow()
    expect(() => Config({ memeSearchCacheMinutes: 1441 })).toThrow()
  })
  it('动作跨会话并发默认为 4，仅接受 1–16 的整数', () => {
    expect(Config({}).memeActionConcurrency).toBe(4)
    expect(Config({ memeActionConcurrency: 1 }).memeActionConcurrency).toBe(1)
    expect(Config({ memeActionConcurrency: 16 }).memeActionConcurrency).toBe(16)
    for (const value of [0, 17, 1.5]) expect(() => Config({ memeActionConcurrency: value })).toThrow()
  })
  it('动作排队期限和数量具有独立默认值及范围', () => {
    expect(Config({}).memeActionQueueTimeoutSeconds).toBe(30)
    expect(Config({}).memeActionQueueLimit).toBe(5)
    for (const value of [0, 301, 1.5]) expect(() => Config({ memeActionQueueTimeoutSeconds: value })).toThrow()
    for (const value of [0, 21, 1.5]) expect(() => Config({ memeActionQueueLimit: value })).toThrow()
  })
  it('规则数组整体替换，拒绝非法范围', () => {
    expect(Config({ emptyTextAutoFillRules: [] }).emptyTextAutoFillRules).toEqual([])
    expect(Config({ randomMemeBucketWeightRules: [] }).randomMemeBucketWeightRules).toEqual([])
    expect(() => Config({ timeoutMs: 1 })).toThrow()
    expect(() => Config({ randomDedupeWindowHours: 721 })).toThrow()
    expect(() => Config({ randomMemeBucketWeightRules: [{ category: 'other', enabled: true, weight: -1 }] })).toThrow()
  })
  it('根说明登记全部子目录说明且没有失效路径', () => {
    const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
    const entry = readFileSync(join(root, 'AGENTS.md'), 'utf8')
    const listed = [...entry.matchAll(/`([^`]+\/AGENTS\.md)`/g)].map((match) => match[1]).sort()
    const actual: string[] = []
    const skip = new Set(['node_modules', 'lib', 'dist', '.git', '.claude', 'coverage', 'data'])
    function scan(directory: string) {
      for (const item of readdirSync(directory, { withFileTypes: true })) {
        if (skip.has(item.name)) continue
        const full = join(directory, item.name)
        if (item.isDirectory()) scan(full)
        else if (item.name === 'AGENTS.md' && directory !== root) actual.push(relative(root, full).replaceAll('\\', '/'))
      }
    }
    scan(root)
    expect(listed).toEqual(actual.sort())
  })
})
