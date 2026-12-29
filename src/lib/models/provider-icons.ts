import { z } from 'zod'

export const PROVIDER_ICON_KEYS = [
  'openai',
  'anthropic',
  'xai',
  'gemini',
  'qwen',
  'deepseek',
  'meta',
  'mistral',
  'minimax',
  'xiaomi',
  'tencent',
  'zhipu',
  'nvidia',
  'inception',
  'poolside',
  'subq',
  'atria',
  'zona',
] as const

export type ProviderIconKey = (typeof PROVIDER_ICON_KEYS)[number]

export const providerIconKeySchema = z.enum(PROVIDER_ICON_KEYS)

export interface ProviderIconDefinition {
  key: ProviderIconKey
  label: string
  aliases: readonly string[]
  suggestedVendor: string
}

export const PROVIDER_ICON_REGISTRY: readonly ProviderIconDefinition[] = [
  {
    key: 'openai',
    label: 'OpenAI',
    aliases: ['openai', 'codex', 'chatgpt', 'gpt'],
    suggestedVendor: 'OpenAI',
  },
  {
    key: 'anthropic',
    label: 'Anthropic Claude',
    aliases: ['anthropic', 'claude'],
    suggestedVendor: 'Anthropic',
  },
  {
    key: 'xai',
    label: 'xAI Grok',
    aliases: ['xai', 'grok', 'gcli'],
    suggestedVendor: 'xAI',
  },
  {
    key: 'gemini',
    label: 'Google Gemini',
    aliases: ['google', 'gemini', 'antigravity', 'deepmind'],
    suggestedVendor: 'Google',
  },
  {
    key: 'qwen',
    label: 'Qwen',
    aliases: ['qwen', 'alibaba', 'aliyun', 'tongyi'],
    suggestedVendor: 'Alibaba',
  },
  {
    key: 'deepseek',
    label: 'DeepSeek',
    aliases: ['deepseek', 'cbai'],
    suggestedVendor: 'DeepSeek',
  },
  {
    key: 'meta',
    label: 'Meta',
    aliases: ['meta', 'muse', 'oc', 'spark'],
    suggestedVendor: 'Meta',
  },
  {
    key: 'mistral',
    label: 'Mistral AI',
    aliases: ['mistral', 'mistralai', 'mixtral', 'codestral'],
    suggestedVendor: 'Mistral AI',
  },
  {
    key: 'minimax',
    label: 'MiniMax',
    aliases: ['minimax', 'minimaxi', 'minimaxai'],
    suggestedVendor: 'MiniMax',
  },
  {
    key: 'xiaomi',
    label: 'Xiaomi MiMo',
    aliases: ['xiaomi', 'mimo'],
    suggestedVendor: 'Xiaomi',
  },
  {
    key: 'tencent',
    label: 'Tencent Hunyuan',
    aliases: ['tencent', 'hunyuan', 'hy'],
    suggestedVendor: 'Tencent',
  },
  {
    key: 'zhipu',
    label: 'Zhipu AI GLM',
    aliases: ['zhipu', 'glm', 'zhipuai', 'zhipu ai'],
    suggestedVendor: 'Zhipu AI',
  },
  {
    key: 'nvidia',
    label: 'NVIDIA',
    aliases: ['nvidia', 'nemotron'],
    suggestedVendor: 'NVIDIA',
  },
  {
    key: 'inception',
    label: 'Inception Labs',
    aliases: ['inception', 'inception labs', 'mercury'],
    suggestedVendor: 'Inception Labs',
  },
  {
    key: 'poolside',
    label: 'Poolside',
    aliases: ['poolside', 'laguna'],
    suggestedVendor: 'Poolside',
  },
  {
    key: 'subq',
    label: 'SubQ',
    aliases: ['subq', 'subq-prod', 'subquadratic', 'savant'],
    suggestedVendor: 'SubQ',
  },
  {
    key: 'atria',
    label: 'Atria / Shanghai AI Lab',
    aliases: ['atria', 'shanghai ai lab', 'shanghai-ai', 'atria-asi'],
    suggestedVendor: 'Shanghai AI Lab',
  },
  {
    key: 'zona',
    label: 'ZonaLLM',
    aliases: ['zona', 'zona-router', 'auto', 'zonallm'],
    suggestedVendor: 'Zona',
  },
]

export function isProviderIconKey(value: unknown): value is ProviderIconKey {
  return (
    typeof value === 'string' &&
    PROVIDER_ICON_REGISTRY.some((definition) => definition.key === value)
  )
}

export function getProviderIconDefinition(
  key: ProviderIconKey,
): ProviderIconDefinition {
  return (
    PROVIDER_ICON_REGISTRY.find((definition) => definition.key === key) ??
    PROVIDER_ICON_REGISTRY[0]
  )
}

export function resolveProviderIconKey(input: {
  iconKey?: string | null
  vendor?: string | null
  provider?: string | null
  routerModelId?: string | null
}): ProviderIconKey | null {
  if (isProviderIconKey(input.iconKey)) return input.iconKey
  const brandKeys = [input.vendor, input.provider]
    .map((value) => value?.trim().toLowerCase())
    .filter((value): value is string => Boolean(value && value !== 'unknown'))
  for (const candidate of brandKeys) {
    for (const definition of PROVIDER_ICON_REGISTRY) {
      if (
        definition.key === candidate ||
        definition.aliases.some((alias) => alias === candidate)
      ) {
        return definition.key
      }
    }
  }
  const route = input.routerModelId?.trim().toLowerCase()
  if (route) {
    const tokens = route.split(/[/:_-]+/).filter(Boolean)
    for (const definition of PROVIDER_ICON_REGISTRY) {
      if (definition.key === 'zona') continue
      if (definition.aliases.some((alias) => tokens.includes(alias))) {
        return definition.key
      }
    }
  }
  return null
}

export function suggestProviderIconKey(input: {
  vendor?: string | null
  provider?: string | null
  routerModelId?: string | null
}): ProviderIconKey | null {
  return resolveProviderIconKey(input)
}

export function suggestVendorForIcon(key: ProviderIconKey): string {
  return getProviderIconDefinition(key).suggestedVendor
}

const DISPLAY_TOKEN_MAP: Record<string, string> = {
  ai: 'AI',
  gpt: 'GPT',
  glm: 'GLM',
  o1: 'o1',
  o3: 'o3',
  o4: 'o4',
}

const KNOWN_FAMILY_DISPLAY: readonly {
  token: string
  label: string
  vendor: string
  iconKey: ProviderIconKey
}[] = [
  { token: 'grok', label: 'Grok', vendor: 'xAI', iconKey: 'xai' },
  {
    token: 'claude',
    label: 'Claude',
    vendor: 'Anthropic',
    iconKey: 'anthropic',
  },
  { token: 'gemini', label: 'Gemini', vendor: 'Google', iconKey: 'gemini' },
  { token: 'gpt', label: 'GPT', vendor: 'OpenAI', iconKey: 'openai' },
  {
    token: 'deepseek',
    label: 'DeepSeek',
    vendor: 'DeepSeek',
    iconKey: 'deepseek',
  },
  { token: 'qwen', label: 'Qwen', vendor: 'Alibaba', iconKey: 'qwen' },
  { token: 'mimo', label: 'MiMo', vendor: 'Xiaomi', iconKey: 'xiaomi' },
  { token: 'hunyuan', label: 'Hunyuan', vendor: 'Tencent', iconKey: 'tencent' },
  { token: 'glm', label: 'GLM', vendor: 'Zhipu AI', iconKey: 'zhipu' },
  { token: 'minimax', label: 'MiniMax', vendor: 'MiniMax', iconKey: 'minimax' },
  {
    token: 'mistral',
    label: 'Mistral',
    vendor: 'Mistral AI',
    iconKey: 'mistral',
  },
  { token: 'nemotron', label: 'Nemotron', vendor: 'NVIDIA', iconKey: 'nvidia' },
  {
    token: 'mercury',
    label: 'Mercury',
    vendor: 'Inception Labs',
    iconKey: 'inception',
  },
  { token: 'laguna', label: 'Laguna', vendor: 'Poolside', iconKey: 'poolside' },
  { token: 'savant', label: 'Savant', vendor: 'SubQ', iconKey: 'subq' },
  { token: 'muse', label: 'Muse', vendor: 'Meta', iconKey: 'meta' },
]

function titleCaseToken(token: string): string {
  if (DISPLAY_TOKEN_MAP[token.toLowerCase()]) {
    return DISPLAY_TOKEN_MAP[token.toLowerCase()]
  }
  if (/^\d/.test(token)) return token
  return `${token.charAt(0).toUpperCase()}${token.slice(1)}`
}

export function deriveReadableModelName(routerModelId: string): string | null {
  const route = routerModelId.trim()
  if (!route) return null
  const basename = route.split('/').filter(Boolean).pop()
  if (!basename) return null
  const withoutSuffix = basename.replace(/:(?:free|batch)$/i, '')
  if (!/[a-z]/i.test(withoutSuffix)) return null
  const parts = withoutSuffix.split(/[-_]+/).filter(Boolean)
  if (parts.length === 0) return null
  return parts.map(titleCaseToken).join(' ')
}

export function suggestModelIdentity(routerModelId: string): {
  displayName: string | null
  vendor: string | null
  iconKey: ProviderIconKey | null
} {
  const route = routerModelId.trim().toLowerCase()
  const family = KNOWN_FAMILY_DISPLAY.find((entry) => {
    const pattern = new RegExp(`(^|[/:_-])${entry.token}([/:_-]|$)`)
    return pattern.test(route)
  })
  const readable = deriveReadableModelName(routerModelId)
  const inferredIcon = suggestProviderIconKey({ routerModelId })
  if (family) {
    const suffix = readable
      ?.toLowerCase()
      .startsWith(family.label.toLowerCase())
      ? readable.slice(family.label.length).trim()
      : ''
    const displayName = suffix ? `${family.label} ${suffix}` : family.label
    return {
      displayName,
      vendor: family.vendor,
      iconKey: family.iconKey,
    }
  }
  return {
    displayName: null,
    vendor: inferredIcon ? suggestVendorForIcon(inferredIcon) : null,
    iconKey: inferredIcon,
  }
}
