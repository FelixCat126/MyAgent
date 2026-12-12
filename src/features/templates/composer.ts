import { create } from 'zustand';
import { renderPromptTemplate } from './template';
import type {
  PromptTemplate,
  PromptTemplateBinding,
  PromptTemplateValues,
} from './types';

export const PROMPT_TEMPLATE_APPLY_EVENT = 'myagent-apply-prompt-template' as const;

/** 套用时的模板与绑定快照；后续编辑模板不会悄悄改变已有草稿。 */
export interface ActivePromptTemplateBinding {
  templateId: string;
  templateName: string;
  binding: PromptTemplateBinding;
}

/** ChatComposer 发给 ChatWindow 的单次发送绑定接口。 */
export interface PromptTemplateSendBinding extends PromptTemplateBinding {
  templateId: string;
}

export interface PromptTemplateApplication {
  sessionId: string;
  text: string;
  active: ActivePromptTemplateBinding;
}

interface PromptTemplateComposerStore {
  bindings: Record<string, ActivePromptTemplateBinding>;
  setBinding: (sessionId: string, binding: ActivePromptTemplateBinding | null) => void;
}

/** 非持久化会话草稿绑定，生命周期与当前 ChatWindow 的草稿一致。 */
export const usePromptTemplateComposerStore = create<PromptTemplateComposerStore>((set) => ({
  bindings: {},
  setBinding: (sessionId, binding) =>
    set((state) => {
      const bindings = { ...state.bindings };
      if (binding) bindings[sessionId] = binding;
      else delete bindings[sessionId];
      return { bindings };
    }),
}));

export function toPromptTemplateSendBinding(
  active: ActivePromptTemplateBinding,
): PromptTemplateSendBinding {
  return { templateId: active.templateId, ...active.binding };
}

/**
 * 渲染并套用模板：只保存会话绑定和广播填稿事件，不调用发送。
 * ChatComposer 接收事件后把 text 写入当前会话输入框。
 */
export function applyPromptTemplateToSession(
  sessionId: string,
  template: PromptTemplate,
  values: PromptTemplateValues = {},
): PromptTemplateApplication {
  const application: PromptTemplateApplication = {
    sessionId,
    text: renderPromptTemplate(template, values),
    active: {
      templateId: template.id,
      templateName: template.name,
      binding: { ...template.binding },
    },
  };
  usePromptTemplateComposerStore.getState().setBinding(sessionId, application.active);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent<PromptTemplateApplication>(PROMPT_TEMPLATE_APPLY_EVENT, {
        detail: application,
      }),
    );
  }
  return application;
}
