import type { ComponentType, GenerativeUiAction } from './schema'

export type GenerativeUiStateBinding = 'text' | 'checked' | 'value'

export type GenerativeUiCatalogEntry = {
  type: ComponentType
  description: string
  usage: string
  allowedChildren: boolean
  actions: readonly GenerativeUiAction['type'][]
  stateBindings: readonly GenerativeUiStateBinding[]
}

export const GENERATIVE_UI_CATALOG: Record<
  ComponentType,
  GenerativeUiCatalogEntry
> = {
  Stack: {
    type: 'Stack',
    description: 'Vertical group of child components.',
    usage: 'Stack(gap?: sm|md|lg)',
    allowedChildren: true,
    actions: [],
    stateBindings: [],
  },
  Row: {
    type: 'Row',
    description: 'Horizontal wrapping group of child components.',
    usage: 'Row(gap?: sm|md|lg)',
    allowedChildren: true,
    actions: [],
    stateBindings: [],
  },
  Grid: {
    type: 'Grid',
    description: 'Equal-width grid of child components.',
    usage: 'Grid(columns?: 1|2|3, gap?: sm|md|lg)',
    allowedChildren: true,
    actions: [],
    stateBindings: [],
  },
  Container: {
    type: 'Container',
    description: 'Bordered group for a single composed unit. Use sparingly.',
    usage: 'Container(gap?: sm|md|lg)',
    allowedChildren: true,
    actions: [],
    stateBindings: [],
  },
  Divider: {
    type: 'Divider',
    description: 'Horizontal hairline separator.',
    usage: 'Divider()',
    allowedChildren: false,
    actions: [],
    stateBindings: [],
  },
  Spacer: {
    type: 'Spacer',
    description: 'Vertical space between elements.',
    usage: 'Spacer(size?: sm|md|lg)',
    allowedChildren: false,
    actions: [],
    stateBindings: [],
  },
  Text: {
    type: 'Text',
    description: 'Body text. May bind to state.',
    usage: 'Text(text | {state}, tone?: default|muted)',
    allowedChildren: false,
    actions: [],
    stateBindings: ['text'],
  },
  Heading: {
    type: 'Heading',
    description: 'Section heading inside a component.',
    usage: 'Heading(text | {state}, level?: 2|3|4)',
    allowedChildren: false,
    actions: [],
    stateBindings: ['text'],
  },
  Caption: {
    type: 'Caption',
    description: 'Small muted helper text.',
    usage: 'Caption(text | {state})',
    allowedChildren: false,
    actions: [],
    stateBindings: ['text'],
  },
  Label: {
    type: 'Label',
    description: 'Short label above or beside a control.',
    usage: 'Label(text | {state})',
    allowedChildren: false,
    actions: [],
    stateBindings: ['text'],
  },
  Button: {
    type: 'Button',
    description: 'Triggers one allowlisted action.',
    usage: 'Button(label, action, variant?: primary|secondary|ghost)',
    allowedChildren: false,
    actions: ['setState', 'toggleState', 'resetState', 'copyText'],
    stateBindings: [],
  },
  Checkbox: {
    type: 'Checkbox',
    description: 'Boolean control bound to a boolean state key.',
    usage: 'Checkbox(label, bind: boolean state key)',
    allowedChildren: false,
    actions: ['toggleState'],
    stateBindings: ['checked'],
  },
  Input: {
    type: 'Input',
    description: 'Text control bound to a string state key.',
    usage:
      'Input(bind: string state key, label?, placeholder?, inputType?: text|number)',
    allowedChildren: false,
    actions: ['setState'],
    stateBindings: ['value'],
  },
}
