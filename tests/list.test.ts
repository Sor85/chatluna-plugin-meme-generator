import { loggerOf } from '@chatluna/utils'
import { h } from '@satorijs/core'
import { Context } from 'cordis'
import { installNamespace } from 'chatluna/namespace'
import Takumi, { Config as TakumiConfig } from 'chatluna-plugin-takumi'
import { describe, expect, it, vi } from 'vitest'
import { defaultConfig } from '../src/config'
import { categoryExcludedKeys, fetchCategoryParams, buildListImages, buildMemeListEntries, buildMemeListSections, formatMemeListImageMessage, searchMemeInfos, sendMemeListForwardMessage, splitMemeListMessages } from '../src/command/register/meme-list'
import { MemeBackendClient } from '../src/backend'
import { resolveRandomMemeBucket } from '../src/command/random'
import { backendFixture, meme } from './helpers/backend'

describe('列表、分页与转发', () => {
  it('列表按类别去重排序，信息失败仍展示 key，搜索精确命中优先', () => {
    const entries = [{ key: 'hello', info: meme('hello', {}, ['你好']) }, { key: 'world', info: meme('world', {}, ['你好世界']) }, { key: 'failed' }]
    expect(buildMemeListSections(buildMemeListEntries(entries, true))).toEqual([
      { title: '仅需文字', aliases: ['你好（hello）', '你好世界（world）'] }, { title: '信息获取失败', aliases: ['failed'] }
    ])
    expect(searchMemeInfos(entries, '你好')).toEqual([{ alias: '你好' }, { alias: '你好世界' }])
  })
  it('文本按 UTF-8 3000 字节拆分，不破坏超长 Unicode 单词', () => {
    const aliases = ['文'.repeat(4000)]
    const chunks = splitMemeListMessages([{ title: '文字模板', aliases }])
    expect(chunks.every((chunk) => Buffer.byteLength(chunk) <= 3000)).toBe(true)
    expect(chunks.join('').replace('文字模板', '').replaceAll(/\s/g, '')).toBe(aliases[0])
  })
  it('分类排除和随机桶不是同一套规则', async () => {
    const multi = meme('multi', { min_images: 3, max_images: 3, min_texts: 0, max_texts: 0, default_texts: [] })
    const backend = await backendFixture([multi])
    try {
      const config = { ...defaultConfig, baseUrl: backend.url, excludeTwoImageOnlyMemes: true }
      const result = categoryExcludedKeys(await fetchCategoryParams(new MemeBackendClient(config), ['multi'], config), config)
      expect(result.has('multi')).toBe(true)
      expect(resolveRandomMemeBucket(multi.params_type)).toBe('other')
    } finally { await backend.close() }
  })
  it('OneBot 业务失败尝试通用转发，再失败回退普通文本', async () => {
    const ctx = installNamespace(new Context())
    try {
      const request = vi.fn().mockResolvedValueOnce({ status: 'failed', retcode: 100 }).mockResolvedValueOnce({ status: 'ok', retcode: 0 })
      const session = { platform: 'onebot', guildId: '123', selfId: 'bot', bot: { internal: { _request: request } } }
      expect(await sendMemeListForwardMessage(session, [{ title: '标题', aliases: ['你好'] }], loggerOf(ctx))).toBe(true)
      expect(request.mock.calls.map((call) => call[0])).toEqual(['send_group_forward_msg', 'send_forward_msg'])
      request.mockResolvedValue({ status: 'failed', retcode: 100 })
      expect(await sendMemeListForwardMessage(session, [{ title: '标题', aliases: ['你好'] }], loggerOf(ctx))).toBe(false)
    } finally { await ctx.fiber.dispose() }
  })
  it('列表图片由标准 Satori 元素序列化，保留全部图片内容', () => {
    const images = [Buffer.from([1, 2, 3]), Buffer.from([4, 5, 6])]
    const elements = h.parse(formatMemeListImageMessage(images))
    expect(elements.map((element) => element.type)).toEqual(['img', 'img'])
    expect(elements.map((element) => element.attrs.src)).toEqual([
      'data:image/png;base64,AQID', 'data:image/png;base64,BAUG'
    ])
  })
  it.each([
    { user: { id: 'bot', name: '标准名称', nick: '标准昵称' }, expected: '标准名称' },
    { user: { id: 'bot', nick: '标准昵称' }, expected: '标准昵称' },
    { user: { id: 'bot', nickname: '旧昵称', username: '旧用户名' }, expected: 'meme.list' }
  ])('转发发送者只使用标准用户名称：$expected', async ({ user, expected }) => {
    const ctx = installNamespace(new Context())
    try {
      const request = vi.fn().mockResolvedValue({ status: 'ok', retcode: 0 })
      const session = { platform: 'onebot', guildId: '123', bot: { user, internal: { _request: request } } }
      expect(await sendMemeListForwardMessage(session, [{ title: '标题', aliases: ['你好'] }], loggerOf(ctx))).toBe(true)
      expect(request).toHaveBeenCalledWith('send_group_forward_msg', expect.objectContaining({
        messages: [
          expect.objectContaining({ data: expect.objectContaining({ name: expected, content: '标题' }) }),
          expect.objectContaining({ data: expect.objectContaining({ name: expected, content: '你好' }) })
        ]
      }))
    } finally { await ctx.fiber.dispose() }
  })
  it('Takumi 服务实际渲染中韩文字，单图及多图均为 2400 像素宽', async () => {
    const ctx = installNamespace(new Context())
    try {
      await ctx.plugin(Takumi, TakumiConfig.parse({}))
      const sections = [{ title: '文字与图片', aliases: Array.from({ length: 210 }, (_, index) => `模板${index} 안녕하세요`) }]
      const single = await buildListImages(sections, 'single', loggerOf(ctx), ctx.takumi)
      const multiple = await buildListImages(sections, 'multiple', loggerOf(ctx), ctx.takumi)
      expect(single).toHaveLength(1)
      expect(multiple?.length).toBeGreaterThan(1)
      for (const image of [...single ?? [], ...multiple ?? []]) {
        expect(image.subarray(1, 4).toString()).toBe('PNG')
        expect(image.readUInt32BE(16)).toBe(2400)
      }
      expect(multiple?.every((image) => image.readUInt32BE(20) <= 3200)).toBe(true)
    } finally { await ctx.fiber.dispose() }
  })
  it('emoji 只经传入的下载函数，measure 与 render 共用下载结果', async () => {
    const ctx = installNamespace(new Context())
    try {
      await ctx.plugin(Takumi, TakumiConfig.parse({}))
      const requested: string[] = []
      const images = await buildListImages([{ title: '表情', aliases: ['开心 😀'] }], 'multiple', loggerOf(ctx), ctx.takumi, async (url) => {
        requested.push(url)
        throw new Error('offline')
      })
      expect(images).toHaveLength(1)
      // measure 与 render 共用同一次构建的下载结果
      expect(requested).toEqual([expect.stringMatching(/\/twemoji@[^/]+\/assets\/svg\/1f600\.svg$/)])
    } finally { await ctx.fiber.dispose() }
  })
})
