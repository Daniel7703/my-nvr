## ADDED Requirements

### Requirement: 新建人脸时支持从摄像头抓拍样本

Face Library 的新建人脸流程 SHALL 在保留本地图片上传的同时，允许用户选择一个可访问的摄像头，抓取该摄像头当前画面作为人脸样本。抓拍结果 MUST 通过现有 `POST /faces/{name}/register` 提交，由后端负责人脸检测与裁剪；前端 MUST NOT 自行裁剪或伪造检测结果。抓拍失败或画面中没有人脸时 MUST 提示用户并允许重试，MUST NOT 创建空样本。

#### Scenario: 从摄像头抓拍并保存样本

- **WHEN** 用户在新建人脸向导中输入名称并选择「从摄像头抓拍」，然后选择一个已配置的摄像头
- **THEN** 界面 MUST 拉取该摄像头的最新画面并显示预览
- **AND** 用户确认后 MUST 把该画面作为文件提交到 `POST /faces/{name}/register`
- **AND** 保存成功后该样本 MUST 出现在这个人的样本列表中

#### Scenario: 抓拍画面中没有人脸

- **WHEN** 提交的抓拍画面中没有检测到人脸
- **THEN** 界面 MUST 显示可读的错误提示
- **AND** MUST NOT 为这个人创建空样本
- **AND** 既有样本 MUST 保持不变

#### Scenario: 保留本地图片上传

- **WHEN** 用户在新建人脸向导中选择上传本地图片
- **THEN** 原有的文件选择与保存流程 MUST 保持可用
- **AND** 抓拍功能 MUST NOT 改变本地上传的请求格式或保存结果

#### Scenario: 没有可用摄像头或抓取失败

- **WHEN** 用户选择抓拍但没有可访问的摄像头，或快照请求失败
- **THEN** 界面 MUST 显示可读的错误提示
- **AND** 用户 MUST 能重试抓拍或改用本地图片上传

#### Scenario: 只显示有权限的摄像头

- **WHEN** 当前用户只能访问部分摄像头
- **THEN** 抓拍时的摄像头选项 MUST 只包含该用户可访问的摄像头
