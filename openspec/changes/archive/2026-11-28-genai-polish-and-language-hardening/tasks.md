# Tasks: genai-polish-and-language-hardening

## 1. 稳定英文语言名

- [x] 1.1 新增 `web/src/lib/preferredLanguages.json`，覆盖 34 个受支持语言的 `code`、`menuKey`、英文 `name`
- [x] 1.2 `languageUtil.ts` 改为从 JSON 读取菜单键与英文名，`Intl.DisplayNames` 仅用于未知代码，最终回退原始代码
- [x] 1.3 `ActivityPromptTextareaWidget` 请求体发送 `getPreferredLanguageName(i18n.language)`，覆盖两种 `prompt_type`

## 2. chat 角色状态

- [x] 2.1 使用 `useSWR` 的 `isLoading`、`error`、`mutate` 区分加载、失败、未配置和正常状态
- [x] 2.2 加载时禁用按钮并显示 `polishRolesLoading`；失败时点击提示 `polishRolesFailed` 并提供 `polishRetry` 重试；未配置仍使用 `noChatRole`
- [x] 2.3 调整按钮禁用条件，避免请求失败后永久不可用，并保持润色进行中的重复点击保护

## 3. 可配置命名空间

- [x] 3.1 从 `ui:options` 读取 `polishI18nNamespace`，默认 `views/settings`
- [x] 3.2 将组件内所有文案查找改为使用该命名空间，前缀仍由 `polishI18nPrefix` 控制
- [x] 3.3 确认活动上下文与目标字幕提示的现有展示不因默认值改变

## 4. 一致性检查

- [x] 4.1 新增 `web/scripts/check-language-labels.mjs`，校验语言代码、`menu.language` 键、`review.preferredLanguage` 标签三者一致，失败时指出缺失项
- [x] 4.2 在 `web/package.json` 增加 `i18n:check-languages` 脚本
- [x] 4.3 运行脚本确认当前 34 个语言全部通过

## 5. 文案、测试与文档

- [x] 5.1 在 `views/settings` 中英文案补充 `polishRolesLoading`、`polishRolesFailed`、`polishRetry`
- [x] 5.2 更新 `object-caption-polish.spec.ts`，覆盖中文界面的英文语言名和两种 `prompt_type`
- [x] 5.3 增加 `genai/roles` 加载、失败、重试成功的 Playwright 覆盖
- [x] 5.4 增加命名空间覆盖的测试或可验证的组件级检查
- [x] 5.5 更新 `docs/docs/configuration/genai/config.md` 与 `review_summaries.md`，说明稳定语言名、角色状态反馈和重试
- [x] 5.6 运行 `npx tsc --noEmit`、`npm run lint`、`npm run i18n:extract:ci`、`npm run i18n:check-languages`、`npm run e2e:build`
- [x] 5.7 运行相关 Playwright 用例并执行 `openspec validate genai-polish-and-language-hardening --strict`
