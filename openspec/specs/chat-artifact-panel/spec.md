# chat-artifact-panel Specification

## Purpose

定义聊天产物的呈现与交互：助手消息下的产物链接条、点击后打开的右侧可关闭预览面板、正文链接拦截、各类型预览、下载与删除，以及刷新恢复、移动端与国际化行为。

## Requirements

### Requirement: 助手消息下的产物链接条

前端 SHALL 消费响应流中的 `artifact` chunk，并在对应的助手消息下渲染产物链接条。每个链接 MUST 显示产物名称与状态：queued 显示加载中且不可打开，ready 可点击，failed 显示失败且不可打开。同一条消息的多个产物 MUST 按登记顺序排列。

#### Scenario: 流式产物出现

- **WHEN** 客户端收到 `artifact` chunk
- **THEN** 对应助手消息下新增一个链接，名称与状态来自 chunk，不写入答案正文

#### Scenario: 排队中的产物

- **WHEN** 产物状态为 queued
- **THEN** 链接显示加载状态，点击不打开面板

#### Scenario: 失败产物

- **WHEN** 产物状态为 failed
- **THEN** 链接显示失败状态，点击不打开面板，并给出可读原因

### Requirement: 点击链接打开右侧面板

点击 ready 的产物链接 SHALL 在聊天页右侧打开预览面板。桌面端 MUST 使用右侧 Sheet，且 MUST NOT 遮挡整页或卸载聊天内容。面板 MUST 提供可见的关闭按钮，并 MUST 支持 Esc 关闭。切换会话或开始新会话时面板 MUST 关闭并清空当前产物。

#### Scenario: 打开面板

- **WHEN** 用户点击一个 ready 的视频链接
- **THEN** 右侧面板打开并加载该产物，聊天消息仍留在左侧可见

#### Scenario: 关闭面板

- **WHEN** 用户点击关闭按钮或按下 Esc
- **THEN** 面板关闭，聊天页保持当前滚动位置

#### Scenario: 切换会话

- **WHEN** 面板打开时用户切换到另一个会话
- **THEN** 面板关闭，不显示上一个会话的产物

### Requirement: 正文链接拦截

`ChatMessage` 渲染的 Markdown 链接若指向本系统产物（同源 `/chat/artifacts/<id>` 或 `artifact://<id>`），点击 MUST 改为打开预览面板，并 MUST NOT 跳转页面。站外链接与普通同源链接 MUST 保持现有行为：站外新标签打开，普通同源链接直接跳转。

#### Scenario: 点击产物链接

- **WHEN** 用户点击答案正文中指向产物的同源链接
- **THEN** 阻止默认跳转并打开右侧面板

#### Scenario: 站外链接不变

- **WHEN** 用户点击一个站外链接
- **THEN** 仍以新标签打开，并带有 `noopener noreferrer`

### Requirement: 面板按类型渲染

面板 MUST 按产物类型选择预览方式：视频用 `<video controls>`，图片用 `<img>`，PDF 用同源 `<iframe>` 内联，Markdown、YAML、JSON 用等宽文本，Word 用结构化段落与表格，Excel 用结构化表格。预览 MUST 使用随产物登记的结构化数据，MUST NOT 引入新的前端解析库。无法预览的类型 MUST 显示下载入口。

#### Scenario: PDF 内联

- **WHEN** 打开 PDF 产物
- **THEN** 面板内嵌同源 iframe 并显示 PDF，浏览器原生分页与缩放可用

#### Scenario: Word 预览

- **WHEN** 打开 Word 产物
- **THEN** 面板按登记的段落与表格数据渲染内容，不请求第三方解析库

#### Scenario: 文本预览

- **WHEN** 打开 Markdown、YAML 或 JSON 产物
- **THEN** 面板以等宽文本显示内容，并保留换行

#### Scenario: 未知类型降级

- **WHEN** 打开一个没有专用预览的类型
- **THEN** 面板显示文件信息与下载按钮

### Requirement: 下载与删除

面板 SHALL 提供下载按钮，通过 `GET /chat/artifacts/{id}/content?download=1` 获取原始文件。产物所有者或 admin MUST 能在面板中删除产物；删除前 MUST 要求确认，删除成功后 MUST 关闭面板并从链接条移除该链接。

#### Scenario: 下载原始文件

- **WHEN** 用户点击下载
- **THEN** 浏览器以登记的文件名下载原始文件

#### Scenario: 删除产物

- **WHEN** 所有者确认删除
- **THEN** 服务端删除产物，面板关闭，当前消息下的链接消失

#### Scenario: 删除失败

- **WHEN** 删除请求失败
- **THEN** 面板保持打开并显示可读错误，不提前移除链接

### Requirement: 移动端布局

移动端点击产物链接 SHALL 打开全屏页面而非侧边 Sheet。全屏页 MUST 提供返回操作，并能关闭回到聊天；视频与图片 MUST 自适应屏幕宽度。

#### Scenario: 移动端打开产物

- **WHEN** 移动端用户点击产物链接
- **THEN** 打开全屏产物页，内容自适应宽度

#### Scenario: 移动端返回

- **WHEN** 用户使用返回按钮或页面返回操作
- **THEN** 回到聊天页，面板状态清空

### Requirement: 刷新恢复与消息归组

`GET /chat/conversations/{id}` 返回的产物列表 SHALL 用于恢复链接条。带 `message_id` 的产物 MUST 归到对应消息下；没有 `message_id` 的产物 MUST 显示在最后一条助手消息之后。刷新后 MUST NOT 产生重复链接。

#### Scenario: 刷新后链接仍在

- **WHEN** 用户刷新一个包含产物的会话
- **THEN** 产物链接条按原消息位置恢复，链接可继续打开面板

#### Scenario: 未绑定消息的产物

- **WHEN** 产物没有 `message_id`
- **THEN** 链接显示在会话末尾，且只显示一次

### Requirement: 国际化与可访问性

面板与链接条的所有用户可见文案 MUST 通过 `t()` 读取，并 MUST 在 `views/chat` 命名空间提供英文键。关闭、下载、删除与状态文案 MUST 有可访问名称，面板 MUST 在打开时把焦点移入，关闭后把焦点还给触发链接。

#### Scenario: 文案可翻译

- **WHEN** 切换到其他语言
- **THEN** 链接条、面板标题、按钮与状态文案都使用对应翻译

#### Scenario: 键盘操作

- **WHEN** 用户用键盘打开面板并关闭
- **THEN** 焦点先进入面板，关闭后回到原来的产物链接
