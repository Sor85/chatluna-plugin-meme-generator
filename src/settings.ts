import type { Context } from 'cordis'
import type { Session } from '@satorijs/core'
import type { Schema } from '@chatluna/schema'
import { routeIdOf } from '@chatluna/satori'
import { assignDefined, isPlainObject } from '@chatluna/utils/object'
import type { Resolution } from '@chatluna/routing'
import { type Config, type RouteSettings, pickRouteSettings, routeSchema } from './config'
import { normalizeGroupId, normalizeMemeKey, resolveSessionGroupId } from './command/register/exclusion'

export const ROUTE_NAMESPACE = 'meme-generator'

/** The PromptEnvironment fields that place a model prompt in a conversation. */
export interface PromptScene {
  readonly platform?: string
  readonly selfId?: string
  readonly isDirect?: boolean
  readonly guildId?: string
  readonly channelId?: string
  readonly userId?: string
}

/**
 * Per-conversation settings: with 按会话设置 on, the routing rules' `meme-generator` namespace over the plugin config,
 * whose conversation fields act as the namespace defaults; with it off, the plugin config alone for every conversation.
 */
export class MemeSettings {
  readonly schema: Schema<RouteSettings>
  private readonly groups = new Map<string, string[]>()
  private readonly sessions = new WeakMap<Session, Config>()

  constructor(private ctx: Context, readonly config: Config) {
    this.schema = routeSchema(pickRouteSettings(config))
    for (const rule of config.groupExcludedMemeKeys) {
      const groupId = normalizeGroupId(rule.groupId)
      if (groupId) this.groups.set(groupId, [...(this.groups.get(groupId) ?? []), ...rule.excludedMemeKeys])
    }
  }

  /** Shows the namespace under 对话设置 → 插件; the owner's disposal removes it. */
  register(ctx: Context) {
    ctx.chatluna.routing.define(ROUTE_NAMESPACE, {
      schema: this.schema.label('表情包生成'),
      applies: 'live',
      ui: { tab: 'rules.plugins' }
    })
  }

  /** The settings in effect for a platform message; without one, those of the rules that match everywhere. */
  of(session: Session | undefined): Config {
    if (!session) return this.resolve(this.routing()?.resolve({ platform: '', selfId: '', isDirect: false }), '')
    let settings = this.sessions.get(session)
    if (!settings) {
      const routing = this.routing()
      settings = this.resolve(routing?.resolve(routing.matchInput(session)), resolveSessionGroupId(session))
      this.sessions.set(session, settings)
    }
    return settings
  }

  /** The settings in effect for a model prompt's conversation. */
  at(scene: PromptScene): Config {
    const identity = assignDefined(
      { platform: scene.platform ?? '', selfId: scene.selfId ?? '', isDirect: scene.isDirect ?? false },
      { guildId: scene.guildId, channelId: scene.channelId }
    )
    // The same route `Session.routeId` derives; a direct chat's route needs its user, so skip it rather than guess.
    const routeId =
      identity.platform && identity.selfId && (!identity.isDirect || scene.userId)
        ? routeIdOf({ ...identity, userId: scene.userId ?? '' })
        : undefined
    const input = assignDefined(identity, { userId: scene.userId, routeId })
    return this.resolve(this.routing()?.resolve(input), scene.isDirect ? '' : normalizeGroupId(scene.guildId))
  }

  /** Rules only apply while 按会话设置 is on; values saved meanwhile stay in the rules for when it is turned back on. */
  private routing() {
    return this.config.enableConversationSettings ? this.ctx.get('chatluna:routing') : undefined
  }

  private resolve(resolution: Resolution | undefined, groupId: string): Config {
    // `get` throws while the namespace is unregistered; read `values` so that window falls back to the plugin config.
    const values = resolution?.values[ROUTE_NAMESPACE]
    const settings = this.schema.parse(structuredClone(isPlainObject(values) ? values : {}))
    // The old per-group list adds to the excluded templates until a rule sets that field for the conversation.
    const legacy = this.groups.get(groupId)
    if (legacy && !Object.hasOwn(resolution?.sources ?? {}, `${ROUTE_NAMESPACE}.excludedMemeKeys`))
      settings.excludedMemeKeys = [...settings.excludedMemeKeys, ...legacy]
    return { ...this.config, ...settings }
  }
}

/** Normalized template keys a conversation excludes by key; category exclusion needs template info and is applied by callers. */
export function excludedKeys(settings: Config): Set<string> {
  return new Set(settings.excludedMemeKeys.map(normalizeMemeKey).filter(Boolean))
}

declare module '@chatluna/routing' {
  interface RuleValueMap {
    'meme-generator': Partial<RouteSettings> | undefined
  }
}
