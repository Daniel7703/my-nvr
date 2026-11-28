# Design: language-menu-coverage

## Context

`languageUtil.ts` 已经从 `preferredLanguages.json` 读取受支持语言的菜单键，但 `GeneralSettings.tsx` 仍保留一份 `specialKeyMap`，语言切换器没有使用共享映射。另一方面，`check-language-labels.mjs` 只检查 `en` 和 `zh-CN`，而 `supportedLanguageKeys` 有 34 项，`web/public/locales` 下有 60 个目录。多数受支持语言的 `menu.language` 缺少部分键，i18next 会回退到英文，导致切换器在不同界面语言下显示不一致。

检查发现 `review.preferredLanguage` 只有 `en` 和 `zh-CN` 提供完整标签，其余语言依赖英文回退。该回退本身可以接受，但需要被显式报告，不能和菜单缺键混为一谈。

## Goals / Non-Goals

**Goals:**

- 语言切换器只使用共享映射，不再维护第二份特殊键表。
- 一致性检查覆盖全部 34 个受支持语言的 `menu.language` 键。
- 明确报告设置页语言标签的英文回退，而不是静默通过。
- 补齐缺失的菜单标签，避免切换器混用语言。

**Non-Goals:**

- 不改变 `supportedLanguageKeys` 的语言集合。
- 不要求 34 种语言都完成设置页语言标签的本土化翻译。
- 不改变 `preferred_language` 的存储格式或语言选择逻辑。

## Decisions

### 1. 语言切换器改用 `getLanguageMenuKey`

`GeneralSettings.tsx` 删除本地 `specialKeyMap`，改为：

```ts
import { getLanguageMenuKey } from "@/utils/languageUtil";

label: t(`menu.language.${getLanguageMenuKey(key)}`),
```

特殊键映射继续由 `preferredLanguages.json` 提供唯一来源。这样新增语言只改数据文件，切换器和设置页共用同一映射。

### 2. 一致性脚本按受支持语言遍历

`check-language-labels.mjs` 保持只读，读取：

- `src/lib/const.ts` 的 `supportedLanguageKeys`。
- `src/lib/preferredLanguages.json` 的 `code`、`menuKey`、`name`。
- 每个受支持语言的 `public/locales/<code>/common.json`。
- `en` 和 `zh-CN` 的 `public/locales/<lang>/views/settings.json`。

检查规则：

1. JSON 的 34 个 code 与 `supportedLanguageKeys` 完全一致，缺少或多出都失败。
2. 每个受支持语言的 `menu.language.<menuKey>` 必须存在，失败时输出语言代码、键和文件路径。
3. `en` 与 `zh-CN` 的 `review.preferredLanguage.<name>` 必须存在，失败时输出缺失名称。
4. 其他语言缺少 `review.preferredLanguage.<name>` 时记录为英文回退，并在输出中列出语言数量与代码，但不让检查失败。
5. `GeneralSettings.tsx` 必须导入 `getLanguageMenuKey`，且不得再出现 `specialKeyMap` 定义；否则以失败退出。

### 3. 菜单标签优先补本土化，缺译文时保留英文

对每个缺失的 `menu.language` 键，优先补该语言的本土化名称；暂时没有可靠译文时写入英文名称，保证键存在且切换器不会回退到其他语言文件。任务清单按语言分组，避免一次提交过多翻译改动。

### 4. 设置页标签保持回退策略

`review.preferredLanguage` 在非 `en`/`zh-CN` 语言下继续使用英文语言名。脚本只报告回退，不要求补齐，避免把语言菜单修复扩大成 30 多种语言的全量翻译工程。若后续需要完整本土化，可单独开变更。

## Risks / Trade-offs

- **英文占位标签**：部分语言可能暂时显示英文菜单名。比缺键回退更可控，且脚本会持续暴露缺口。
- **静态源码检查**：检查 `GeneralSettings.tsx` 是否含 `specialKeyMap` 属于文本约束，可能对重构敏感；用明确的导入与标识符检查，失败信息指出文件。
- **语言目录数量多**：脚本遍历 34 个目录，读取 JSON 成本很低，适合本地和 CI 运行。
- **翻译质量**：非母语补译可能不准确。优先使用已有 locale 文案或英文占位，并在任务中标注需要母语复核的条目。

## Migration Plan

无数据迁移。语言菜单行为随版本发布生效，已保存的 `preferred_language` 不受影响。回滚时恢复组件内映射和旧检查范围即可。

## Open Questions

无。
