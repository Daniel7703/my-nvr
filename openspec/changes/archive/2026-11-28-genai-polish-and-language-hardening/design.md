# Design: genai-polish-and-language-hardening

## Context

润色组件 `ActivityPromptTextareaWidget` 目前把 `i18n.language`（例如 `zh-CN`）直接作为 `language` 发送给 `/genai/polish`，而后端提示词要求「用 {language} 重写」，传语言代码会得到不自然的指令。同时：

- `genai/roles` 请求失败时 `genaiRoles` 为空，按钮被禁用，用户无法区分「加载中」「请求失败」和「未配置 chat 角色」。
- 组件内所有文案硬编码 `ns: "views/settings"`，无法在其他命名空间复用。
- 语言英文名依赖 `Intl.DisplayNames` 的运行时数据，浏览器差异可能改变保存值；34 个语言标签、菜单键映射和英文名映射分散维护，缺少一致性检查。

## Goals / Non-Goals

**Goals:**

- 润色请求始终发送稳定的英文语言名。
- 加载中、请求失败、未配置 chat 角色三种状态都有可读反馈，失败后可重试。
- 润色文案命名空间可通过 `ui:options` 覆盖。
- 语言英文名、设置页标签、`menu.language` 键和受支持语言列表由自动检查保持一致。

**Non-Goals:**

- 不修改 `/genai/polish` 的请求/响应结构或后端提示词。
- 不改变 `preferred_language` 的存储值格式和配置字段。
- 不引入新的运行时依赖或翻译框架。

## Decisions

### 1. 用静态英文名映射作为唯一来源

新增 `web/src/lib/preferredLanguages.json`，为 `supportedLanguageKeys` 的 34 个语言提供 `code`、`menuKey`、`name`。`languageUtil.ts` 从该文件读取：

- `getLanguageMenuKey` 使用 `menuKey`。
- `getPreferredLanguageName` 先查静态 `name`，未知代码再尝试 `Intl.DisplayNames(["en"])`，最终回退原始代码。
- `getSupportedPreferredLanguageNames` 仍去重。

`zh-CN`、`zh-Hant`、`nb-NO` 的特殊名称直接写入 JSON，不再保留单独的 overrides。静态映射保证同一语言在任何浏览器都保存相同英文名。

### 2. 润色请求发送英文名

组件内计算 `resolvedLanguage = getPreferredLanguageName(i18n.language)`，请求体改为：

```ts
{ text, language: resolvedLanguage, prompt_type: polishPromptType }
```

未知语言仍回退原始代码，保证字段非空且不改变已有后端契约。

### 3. 区分离线、加载、失败与未配置

使用 `useSWR` 的 `isLoading`、`error` 与 `mutate`：

- `isLoading`：按钮禁用，标题/说明使用 `polishRolesLoading`。
- `error`：按钮可点击，点击时提示 `polishRolesFailed`，并提供 `polishRetry` 操作调用 `mutate()`；不误报为「未配置」。
- `data` 有值但无 `chat`：沿用 `noChatRole` 提示。
- 正常且有 chat：执行润色。

按钮 `disabled` 条件改为 `isPolishing || isLoading`，避免请求失败后永久禁用。

### 4. 命名空间可配置

新增 `ui:options.polishI18nNamespace`，默认 `"views/settings"`。组件内所有 `t(...)` 使用该变量，前缀仍由 `polishI18nPrefix` 控制。现有活动上下文和目标字幕提示无需改动，后续复用时可切换到自己的命名空间。

### 5. 一致性检查脚本

新增 `web/scripts/check-language-labels.mjs`，通过 npm 脚本 `i18n:check-languages` 运行：

- 读取 `preferredLanguages.json`，确认 34 个 code 与 `src/lib/const.ts` 的 `supportedLanguageKeys` 完全一致。
- 确认每个 `menuKey` 在 `public/locales/en/common.json` 与 `zh-CN/common.json` 的 `menu.language` 下存在。
- 确认每个 `name` 在 `public/locales/{en,zh-CN}/views/settings.json` 的 `review.preferredLanguage` 下存在。
- 失败时输出缺失的 code、键或语言文件路径，并以非零码退出。

脚本只读取文件，不修改翻译；CI 或本地检查可直接运行。

### 6. 测试与文案

在 `views/settings` 增加 `polishRolesLoading`、`polishRolesFailed`、`polishRetry` 的中英文案。Playwright 覆盖：

- 中文界面下拦截 `/genai/polish`，断言 `language` 为 `Simplified Chinese`，活动上下文与目标字幕两种 `prompt_type` 都适用。
- `genai/roles` 延迟返回时按钮禁用且有加载说明；返回 500 时点击出现失败提示和重试，重试成功后可以润色。
- `polishI18nNamespace` 覆盖时从指定命名空间取文案。

## Risks / Trade-offs

- **静态 JSON 与语言列表漂移**：一致性脚本会在缺失或多余时失败，属于预期保护。
- **未知语言依赖 `Intl`**：仅用于列表外的代码，失败时回退代码，不阻塞润色。
- **失败状态按钮可点击**：点击只展示错误与重试，不会发出润色请求，避免在未知角色状态下浪费模型调用。
- **多一个 JSON 文件**：换取可被 Node 脚本和前端同时读取的单一来源，避免脚本解析 TS。

## Migration Plan

无数据迁移。已保存的 `preferred_language` 值保持不变；新请求只改变发送给润色的语言字段，后端无需修改。

## Open Questions

无。
