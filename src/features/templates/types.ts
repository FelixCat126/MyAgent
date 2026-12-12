import type { WorkflowStep } from '../workflows/types';

export type PromptTemplateKnowledgeMode = 'off' | 'workspace' | 'vector';

export type PromptTemplateOutputFormat = 'markdown' | 'text' | 'json';

export interface PromptTemplateBinding {
  modelId?: string;
  knowledgeMode?: PromptTemplateKnowledgeMode;
  knowledgeRootPath?: string;
  outputFormat?: PromptTemplateOutputFormat;
}

export interface PromptTemplateVariable {
  name: string;
  /** 未显式配置时，占位符默认必填。 */
  required: boolean;
  defaultValue?: string;
}

/** 创建或更新时允许沿用旧数据中的字符串变量形式。 */
export type PromptTemplateVariableInput =
  | string
  | {
      name: string;
      required?: boolean;
      defaultValue?: string;
    };

export interface PromptTemplate {
  id: string;
  name: string;
  body: string;
  tags: string[];
  favorite: boolean;
  variables: PromptTemplateVariable[];
  binding: PromptTemplateBinding;
  steps?: WorkflowStep[];
  createdAt: number;
  updatedAt: number;
}

export interface CreatePromptTemplateInput {
  id?: string;
  name: string;
  body: string;
  tags?: readonly string[];
  favorite?: boolean;
  variables?: readonly PromptTemplateVariableInput[];
  binding?: PromptTemplateBinding;
  steps?: WorkflowStep[];
  createdAt?: number;
  updatedAt?: number;
}

export type UpdatePromptTemplateInput = Partial<
  Omit<CreatePromptTemplateInput, 'id' | 'createdAt' | 'updatedAt'>
>;

export type PromptTemplateValue = string | number | boolean | null | undefined;
export type PromptTemplateValues = Readonly<Record<string, PromptTemplateValue>>;

export interface PromptTemplateValidationResult {
  valid: boolean;
  missingVariables: string[];
}
