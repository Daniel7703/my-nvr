# product-branding Specification

## Purpose

定义 myVision 产品在所有用户可见界面中的名称、页签标题、界面文案、外部服务称呼与品牌图形，并明确品牌刷新不得改变内部标识或外部地址，确保视觉统一且升级兼容。

## Requirements

### Requirement: 用户可见产品名统一为 myVision

所有用户可见的产品名称 SHALL 使用精确大小写 `myVision`。界面、页签、按钮、提示、错误、空状态和辅助标签中独立出现的 `Frigate` 品牌文字 MUST 替换为 `myVision`，但 URL、内部标识、运行日志、代码注释和项目文档不在替换范围。

#### Scenario: 通用界面不再显示旧品牌

- **WHEN** 用户浏览实时页、设置页、事件页、系统页、对话框或空状态
- **THEN** 所有产品名称均显示为 `myVision`，且不出现独立的 `Frigate` 品牌文字

#### Scenario: 品牌出现在完整句子中

- **WHEN** 界面显示欢迎语、重启提示或操作说明
- **THEN** 句子使用 `myVision`，例如 `Welcome to myVision` 与 `Restart myVision to apply your changes`

#### Scenario: 外部地址保持原样

- **WHEN** 界面展示文档、GitHub 或服务链接
- **THEN** 链接文字可以使用 myVision，但链接目标 URL 保持原有主机名和路径不变

### Requirement: 外部服务称呼统一为 myVision+

所有用户可见的 `Frigate+` 与 `Frigate Plus` SHALL 替换为 `myVision+`，包括设置页、模型选择、过滤器、提示与后端返回给界面的消息。myVision+ 的服务地址和 API 契约 MUST 保持不变。

#### Scenario: 设置界面显示 myVision+

- **WHEN** 用户打开与 Frigate+ 相关的设置、模型选择或事件过滤器
- **THEN** 所有可见称呼均为 `myVision+`，且不出现 `Frigate+` 或 `Frigate Plus`

#### Scenario: 服务限流提示使用新称呼

- **WHEN** myVision+ 服务返回限流错误并在界面显示
- **THEN** 错误消息使用 `myVision+` 作为产品称呼

#### Scenario: 服务地址不变

- **WHEN** 用户点击 myVision+ 相关链接
- **THEN** 请求仍发往原有服务地址，接口路径与认证方式不变

### Requirement: 浏览器页签与静态入口标题使用 myVision

每个页面的浏览器页签标题 SHALL 使用 myVision。通用标题 MUST 为 `myVision`，带上下文的标题 MUST 使用 `<页面名> - myVision` 形式。登录页和手机摄像头静态入口 MUST 使用 myVision 标题及可见品牌名。

#### Scenario: 首次加载显示通用标题

- **WHEN** 用户首次打开应用且尚未进入具体页面
- **THEN** 浏览器页签显示 `myVision`

#### Scenario: 页面切换更新标题

- **WHEN** 用户进入实时页、回放页、系统页或设置页
- **THEN** 页签分别显示对应标题，例如 `Live - myVision`、`Replay - myVision`、`System - myVision` 与 `Settings - myVision`

#### Scenario: 登录页与手机摄像头入口

- **WHEN** 用户打开登录页或手机摄像头页面
- **THEN** 页签与页面内品牌文案使用 `myVision`，手机摄像头标题使用 `myVision Phone Camera`

### Requirement: 左上角品牌图形表达镜头之眼与循环动势

左上角品牌图形 SHALL 替换原有鸟形图标，并由抽象眼睛与摄像头镜头融合的主体、以及表示连续监看与循环回看的环形或循环线条组成。图形 MUST 为可缩放矢量，使用 `currentColor`，不依赖位图或外部图片，并在 32px 与 64px 尺寸、明暗主题下保持清晰且不变形。

#### Scenario: 侧边栏显示新图形

- **WHEN** 用户查看桌面端或移动端侧边栏左上角
- **THEN** 显示镜头之眼与循环动势图形，图形完整、无裁切，并随主题前景色变化

#### Scenario: 大尺寸品牌展示

- **WHEN** 用户查看登录页或设置向导欢迎页
- **THEN** 使用与侧边栏相同的图形，在 64px 尺寸下仍保持清晰几何结构

#### Scenario: 所有 Logo 使用点同步更新

- **WHEN** 用户查看侧边栏、登录页、设置向导、设置页或空状态中的品牌位置
- **THEN** 均显示新图形，不再出现原有鸟形轮廓

### Requirement: 品牌刷新不得改变内部标识与外部地址

品牌刷新 MUST 保持现有内部标识与兼容边界不变，包括程序化类型名、模块与包路径、API 路径、配置键、环境变量、MQTT 主题、数据库名、Docker 与服务名、认证 Cookie、本地存储键和外部 URL。

#### Scenario: 配置与 API 继续兼容

- **WHEN** 用户升级到品牌刷新后的版本
- **THEN** 原有配置文件、API 请求、WebSocket 主题和 MQTT 主题继续有效，无需迁移

#### Scenario: 本地偏好不丢失

- **WHEN** 用户升级后重新打开界面
- **THEN** 主题、语言和其他本地偏好仍然保留，不被重置

#### Scenario: 内部代码标识不变

- **WHEN** 开发者导入现有模块、类型或工具函数
- **THEN** 导入路径与公开名称保持原样，品牌刷新不引入重命名

### Requirement: 品牌文案覆盖全部受支持语言

品牌替换 SHALL 覆盖所有受支持语言的用户可见语言资源，并保持语言键集合不变。英文与 zh-CN MUST 作为完整基准，其他语言按字面替换品牌名，不得因替换新增或删除翻译键。

#### Scenario: 切换语言后不出现旧品牌

- **WHEN** 用户在任一受支持语言下浏览主要界面与设置
- **THEN** 产品名称显示为 myVision，且不出现独立的 Frigate 品牌文字

#### Scenario: 语言资源保持同步

- **WHEN** 维护者运行语言提取与一致性检查
- **THEN** 所有语言键集合保持同步，检查通过

### Requirement: 配置说明与后端用户可见消息同步换品牌

配置编辑器展示的字段标题与说明、后端返回给界面的错误消息，以及 Web Push 测试通知 SHALL 使用 myVision。英文配置翻译 MUST 由模型定义重新生成，zh-CN 配置翻译 MUST 同步更新；运行日志、注释和内部异常文本不受影响。

#### Scenario: 配置编辑器显示新品牌

- **WHEN** 用户打开设置页查看全局配置或摄像头配置的字段说明
- **THEN** 说明中的产品名称显示为 myVision

#### Scenario: 后端错误消息显示新品牌

- **WHEN** 用户触发分类、摄像头创建或 myVision+ 限流等会返回消息的操作
- **THEN** 界面显示的消息使用 myVision 或 myVision+，不使用旧品牌

#### Scenario: 测试通知显示新品牌

- **WHEN** 用户发送 Web Push 测试通知
- **THEN** 通知正文使用 myVision 作为产品名称
