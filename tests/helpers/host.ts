import { loggerOf } from '@chatluna/utils'
import { Context } from 'cordis'
import Fs from '@cordisjs/fs'
import NodeFs from '@cordisjs/fs-node'
import { installNamespace } from 'chatluna/namespace'
import { Session, h } from '@satorijs/core'
import Koishi from 'koishi'
import Database from '@cordisjs/database'
import Http from '@cordisjs/http'
import Permissions from '@chatluna/permission'
import Tools from '@chatluna/tool'
import Takumi, { Config as TakumiConfig } from 'chatluna-plugin-takumi'
import Routing from '@chatluna/routing'
import type { ActionInput } from '@chatluna/chat'
import { Config } from '../../src/config'
import * as plugin from '../../src/index'
import { backendFixture } from './backend'

/** `rules` loads the real routing service with those 对话设置 rules. */
export async function host(overrides: Partial<Config> = {}, options: { rules?: unknown[] } = {}) {
  const backend = await backendFixture()
  const ctx = installNamespace(new Context())
  await ctx.plugin(Fs)
  await ctx.plugin(NodeFs)
  await ctx.plugin(Permissions, {})
  await ctx.plugin(Database)
  await ctx.plugin(Koishi, { prefix: ['', '/'] })
  await ctx.plugin(Http)
  await ctx.plugin(Tools, {})
  await ctx.plugin(Takumi, TakumiConfig.parse({}))
  if (options.rules) await ctx.plugin(Routing, { rules: options.rules })
  const sent: string[] = []
  const bot = {
    ctx, platform: 'onebot', selfId: 'bot', user: { id: 'bot', name: '机器人' }, logger: loggerOf(ctx),
    async sendMessage(_channel: string, content: unknown) { sent.push(String(content)); return ['sent-id'] },
    async sendPrivateMessage(_user: string, content: unknown) { sent.push(String(content)); return ['sent-id'] },
    async getGuildMember(_guild: string, user: string) { return { nick: `群昵称-${user}`, user: { id: user, name: user } } },
    async getUser(user: string) { return { id: user, name: `昵称-${user}` } },
    async getLogin() { return { user: { id: 'bot', name: '机器人' } } }
  }
  const session = (content = '', guild = 'group') => {
    const value = new Session(bot, {
      type: 'message', selfId: 'bot', platform: 'onebot', user: { id: 'user', name: '测试用户' },
      guild: { id: guild }, channel: { id: guild, type: 0 }, message: { id: `message-${Math.random()}` }
    })
    value.content = content
    return value
  }
  let current = session()
  const actions = new Map<string, ActionInput>()
  ctx.provide('chat', {
    inbound: (route: string) => route === 'test-route' ? current : undefined,
    action(name: string, input: ActionInput) { actions.set(name, input); return () => actions.delete(name) }
  })
  const fiber = ctx.plugin(plugin, Config({
    baseUrl: backend.url, renderMemeListAsImage: false, sendMemeListAsForward: false,
    sendMemeSearchAsForward: false, enableDirectAliasWithoutPrefix: false, initLoadRetryTimes: 0,
    disableErrorReplyToPlatform: false, ...overrides
  }))
  await fiber
  return {
    ctx, backend, bot, sent, actions, session, fiber,
    setCurrent(value: Session) { current = value },
    async execute(input: string, guild = 'group') {
      const value = session(input, guild)
      current = value
      return (await value.execute(input, true)).map(String).join('')
    },
    async receive(input: string, guild = 'group') {
      const value = session(input, guild)
      current = value
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => { off(); reject(new Error('Middleware did not settle')) }, 5000)
        const off = ctx.on('middleware', (finished: Session) => {
          if (finished.id !== value.id) return
          clearTimeout(timer)
          off()
          resolve()
        })
        ctx.emit('message', value)
      })
      return value
    },
    async close() { await ctx.fiber.dispose(); await backend.close() }
  }
}
