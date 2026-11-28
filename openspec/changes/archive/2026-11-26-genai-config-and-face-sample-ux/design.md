# Design: GenAI 配置体验与人脸抓拍样本

## Context

本次变更包含四个独立的体验改进：

- 人脸库新建人脸时只能上传本地图片，无法直接使用摄像头当前画面。
- `objects.genai.prompt`（「字幕提示」）是纯文本域，缺少与「活动上下文提示词」一致的模型润色能力。
- review 的「首选语言」是自由文本输入，容易写错，也与设置里的语言列表不一致。
- 「回复风格」下拉在中文界面显示 `concise` 等原始枚举值。

现有可复用能力：`POST /faces/{name}/register` 已由后端负责人脸检测与裁剪；`POST /api/genai/polish` 与 `ActivityPromptTextareaWidget` 已实现润色预览/应用流程；`supportedLanguageKeys` 与 `menu.language.*` 已提供界面语言清单；`SelectWidget` 支持 `enumI18nPrefix`。

## Goals / Non-Goals

**Goals:**

- 新建人脸时可以选择一个摄像头，抓取当前画面作为样本，同时保留本地上传。
- 目标「字幕提示」获得与活动上下文提示词一致的润色体验。
- 「首选语言」改为下拉选择，选项与设置中的界面语言一致，名称随界面语言显示。
- 「回复风格」选项文案随界面语言本地化。

**Non-Goals:**

- 不新增人脸注册后端端点，不改人脸检测/裁剪逻辑。
- 不新增 GenAI role，不改变润色端点的鉴权与错误语义。
- 不改变任何配置键的存储格式，不做数据库迁移。
- 不支持从历史录像选择时间点抓拍，也不对人脸抓拍图做手动裁剪。
- 不为 `object_prompts`（目标提示）的每个条目单独加润色按钮。

## Decisions

### 1. 人脸抓拍放在新建人脸向导内，复用现有注册接口

`FaceCreateWizardDialog` 的「上传人脸」步骤改为来源选择：本地上传或从摄像头抓拍。抓拍来源按以下流程工作：

1. 从 `config.cameras` 中列出当前用户可访问的摄像头。
2. 选定摄像头后调用 `fetchCameraSnapshot(name)` 获取 `latest.jpg` 的 blob 与 dataUrl，并在向导中预览。
3. 用户确认后把 blob 包装成 `File`，走现有 `POST /faces/{name}/register`。

后端不做改动：`register` 会检测人脸并裁剪，未检测到人脸时返回错误。前端把该错误显示在向导内，保留用户输入与预览，允许重试或改用本地上传。抓拍是即时快照，不支持选择历史时间点。

理由：`register` 已经是唯一写入口，抓拍只是换了一个文件来源；新增后端端点会重复检测/裁剪逻辑，也会扩大鉴权面。

### 2. 润色 widget 参数化文案与提示词类型

继续复用 `ActivityPromptTextareaWidget`，但把两处硬编码改为 `ui:options`：

- `polishI18nPrefix`：文案键前缀，默认 `review.activityPromptPolish`。
- `polishPromptType`：传给 `POST /api/genai/polish` 的提示词类型，默认 `activity_context`。

`objects.genai.prompt` 的 uiSchema 改用同一 widget（`size: "full"`、`rows: 6`），文案前缀保持默认，提示词类型设为 `object_caption`。后端请求体新增可选字段 `prompt_type`，缺省为 `activity_context`，保持现有调用兼容；新增 `build_object_prompt_polish_prompt(language)`，要求模型保留原文意图与约束、只做结构化 Markdown 改写、不新增事实。

理由：预览、应用、取消、空内容与 chat 角色提示只维护一份；润色提示词按用途区分，避免把活动分级术语套到目标字幕上。

### 3. 「首选语言」枚举由前端注入，值存英文语言名

在 `section-special-cases.ts` 为 review 的 `preferred_language` 注入枚举：

- 选项值：`Intl.DisplayNames(["en"], { type: "language" })` 对规范化后的 BCP-47 code 求得的英文语言名，如 `Spanish`、`Simplified Chinese`。
- 选项显示名：复用 `menu.language.*` 的现有翻译，随当前界面语言变化。
- 若已保存值不在列表中，追加为额外选项并以原始文本显示，避免静默改写。

后端 `preferred_language` 保持 `str | None`，不新增校验，YAML 中已有的自由文本继续可用。`preferred_language` 会拼进提示词（`Provide your answer in {preferred_language}`），英文语言名与现有文档示例一致。

理由：存 locale code 需要后端翻译或新的映射表；存当前界面语言下的标签会让同一份配置随界面语言变化。英文语言名既稳定又可直接用于提示词。

### 4. 「回复风格」只补本地化文案

在 `review.ts` 为 `response_style` 增加 `enumI18nPrefix: "review.responseStyle"`，并在 `views/settings` 的 en/zh-CN 文案中补齐 `default`、`natural`、`concise`、`detailed` 四个键。配置值与后端枚举保持不变。

理由：`SelectWidget` 已支持该机制，改动最小且与其他枚举一致。

## Risks / Trade-offs

- `Intl.DisplayNames` 在旧浏览器可能缺失：实现需回退到已保存值或原始 code，不能因国际化能力缺失而阻塞表单。
- 抓拍画面可能无人脸或过暗：把后端错误原样呈现，保留预览与重试入口，不静默失败。
- 复用 `review.activityPromptPolish` 文案：若未来两类提示词的措辞需要分化，再拆命名空间；当前文案本身通用。
- 首选语言只接受列表值会限制 YAML 自由文本：因此保留额外选项与后端无校验。

## Migration Plan

无数据库迁移。已保存的 `preferred_language` 若不在语言列表中，会作为额外选项继续显示；`response_style` 的存储值不变，仅界面文案变化。人脸样本仍落在原 `faces` 目录，抓拍与上传结果无差别。

## Open Questions

无。
