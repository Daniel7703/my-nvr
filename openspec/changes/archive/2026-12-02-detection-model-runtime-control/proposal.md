# Proposal

## Why

当前 Detection models 页面已经可以导入、校验和分配模型，但模型生命周期仍完全绑定在 Frigate 启动过程：`FrigateApp.start_detectors()` 在启动时为每个 scene/device 创建 detector 进程，运行期间没有任何入口停止或重新启动某个模型。用户想释放 GPU/加速器、暂时停用某个模型或排查模型加载问题时，只能修改配置并重启整个 Frigate。这会中断所有相机的检测，也会影响正在进行的录像和事件处理。

模型被相机引用时也不能简单删除。停止模型必须让相关相机安全暂停目标检测，而不是让每个 region 空等 5 秒推理超时并堆积检测队列。停止状态还需要跨 Frigate 重启保留，否则一次配置保存或进程重启就会悄悄恢复模型，违背管理员的意图。

## What Changes

- 在模型目录的每个已配置模型行增加 Start/Stop 操作；导入但未配置的资产不显示启停。
- 新增模型运行时状态机：`starting`、`running`、`stopping`、`stopped`、`error`。
- Stop 真正结束该模型的全部 detector 进程并释放设备；Start 按原设备重建进程并等待模型加载完成。
- 同一模型的多个 detector 进程原子启停；启动失败时回滚已启动进程并进入 error。
- 停止被相机引用的模型时弹出确认框，列出受影响相机；停止后这些相机自动暂停目标检测，启动成功后自动恢复。
- 暂停检测时保留运动检测、跟踪状态更新、录像和相机本身运行；暂停期间 `detection_fps` 归零，避免 UI 显示旧值。
- 停止状态持久化到 config 目录的运行时状态文件；Frigate 重启后仍保持停止，相关相机从启动第一帧起就暂停检测。
- 持久化条目带模型配置指纹；模型路径、设备或输入参数变化后，旧停止状态自动失效并在重启时恢复运行。
- watchdog 跳过 `starting`、`stopping`、`stopped`、`error`，避免用户停止模型导致整个 Frigate 被重启。
- stats 增加每个 detector 的运行时状态；停止后不再显示旧推理速度、旧 PID 和旧 `detection_start`。
- 新增管理员 API `POST /models/{scene}/start` 和 `POST /models/{scene}/stop`。
- 增加前端 Stop 确认弹窗、状态 badge、过渡状态轮询、错误提示和 en/zh-CN 文案。
- 更新模型文档、API 文档和测试。

**不在本次范围**

- 不实现模型文件热切换；修改 `models` 配置仍然需要重启。
- 不自动把受影响相机改分配到其他模型，只在确认框中建议用户手动处理。
- 不实现按相机粒度的模型暂停；暂停以 scene 为单位。
- 不实现 MQTT 或其他外部协议控制模型启停。
- 不改变模型导入、校验、删除和分配流程。
- 不实现运行中替换模型文件或重新读取 labelmap。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `detection-model-manager`：模型目录增加运行时 Start/Stop、状态展示、相机暂停与恢复，以及停止状态持久化。

## Impact

- 前端：`ModelCatalogTable`、`DetectionModelsView`、`detection-models/utils.ts`、API client、类型定义、新增 Stop 弹窗和 i18n 文案。
- 后端：`ObjectDetectProcess`、`DetectorRunner`、`AsyncDetectorRunner`、新增生命周期管理器、持久化类、watchdog、stats、`FrigateApp` 启动与停止流程、FastAPI app 装配。
- 配置：不新增 `models` 配置字段；新增 `.model_runtime_state.json` 运行时文件，位于 config 目录，已被 `config/*` gitignore。
- 进程模型：detector 进程增加局部停止事件和 ready 事件；相机进程通过 `SyncManager` 共享的暂停字典感知模型状态。
- API：新增两个管理员端点，需重新生成 `docs/static/frigate-api.yaml`。
- 文档：更新 `docs/docs/configuration/object_detectors.md`。
- 测试：新增生命周期、持久化、watchdog、stats、相机暂停和 API 权限测试，并更新前端 E2E。
- 依赖：不新增 Python 或前端依赖。
