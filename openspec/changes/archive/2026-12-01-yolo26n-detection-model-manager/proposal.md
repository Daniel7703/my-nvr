# Proposal

## Why

当前 Frigate 默认使用 2020 年的 SSDLite MobileDet（`/cpu_model.tflite`，320x320，COCO mAP 约 27），在远距离、小目标和遮挡场景下召回有限。YOLO26n 在 640x640 输入下报告 COCO mAP 40.9，参数量 2.4M，是更合适的通用替换候选。

但现有 Detection models 页面只是一个通用配置表单：用户必须手工把权重放进 `model_cache`，手写 `path`、`labelmap_path`、输入尺寸、颜色格式和 `model_type`，也无法在 UI 中导入、校验、查看模型状态或按相机分配。直接让用户编辑 YAML 容易配错 labelmap 或输出头，尤其是 YOLO26 的 80 类 COCO 与当前 91 类 labelmap 不兼容。把模型管理做成独立页面，可以降低 YOLO26n 的试用门槛，同时保留 MobileDet 作为默认回滚路径。

## What Changes

- 新增 Settings > System > Detection models 独立管理页，替代当前直接把 `models` 配置表单作为页面的做法。
- 模型列表展示已配置模型的 scene、文件、硬件、使用该模型的相机、加载状态和最近推理速度。
- 新增模型导入向导，支持管理员上传 ONNX 文件、OpenVINO IR（`.xml` + `.bin`）或从 HTTPS URL 导入，文件保存到 `model_cache`，不进入 Git。
- 导入时填写或自动识别模型元数据：输入尺寸、输入布局、像素格式、数据类型、`model_type` 和 labelmap；对 YOLO26n 自动套用 640x640、`yolo-generic`、NCHW、RGB、float 和 COCO-80 labelmap。
- 提供模型兼容性校验：拒绝缺失的 OpenVINO `.bin`、路径穿越、超大文件、错误扩展名、labelmap 类别数与模型输出不匹配，以及当前 `post_process_yolo` 不支持的端到端 `(1, 300, 6)` 输出头。
- 提供每相机模型分配表：每路相机通过 `detect.scene` 选择模型，未设置时使用全局 `default`；支持批量应用，并明确提示保存后需要重启检测进程。
- 保留高级配置入口，现有 `models` 字段、Frigate+ 模型、profiles/overrides 和手写 YAML 仍然可用。
- 后端新增管理员专用的模型导入、列表、删除和校验 API；配置变更继续使用现有 `/config/set`，避免出现第二套配置写入路径。
- 增加 AGPL-3.0 许可提示，说明 YOLO26 权重由用户自行获取，Frigate 不分发权重。
- 更新模型文档和 API 文档，补充 YOLO26n 导出、COCO-80、重启、回滚和限制说明；增加后端单元/API 测试和前端 E2E 覆盖。

**不在本次范围**

- 不实现模型训练、自动下载任意第三方模型或模型市场。
- 不实现检测进程热切换，模型切换仍需重启。
- 不支持 YOLO26 的 `nms=False` 端到端输出头，首版只支持默认 one-to-many 导出。
- 不改变 MobileDet 的默认地位，也不默认打包 YOLO26n 权重。
- 不支持非管理员导入或删除模型。

## Capabilities

### New Capabilities

- `detection-model-manager`: 管理检测模型的目录、导入、校验、存储、状态展示，以及全局默认和每相机模型分配。

### Modified Capabilities

无。现有 `xiaomi-camera`、`dev-harness` 等 capability 的行为不变；模型分配是通用能力，不绑定 Xiaomi 摄像头。

## Impact

- 前端：`web/src/pages/Settings.tsx` 的 Detection models 页面注册、新的模型管理 view 和组件、模型导入 API client、i18n 文案、配置类型。
- 后端：新增模型管理 API 路由和导入校验工具，注册到 FastAPI app；复用 `MODEL_CACHE_DIR`、`ModelDownloader` 和现有 detector 元数据。
- 配置：继续使用 `models`、`detect.scene` 和 `/config/set`，不新增数据库迁移；现有 YAML 保持兼容。
- 模型加载：默认 YOLO26n one-to-many 导出可复用 `yolo-generic` 和 `post_process_yolo`，不需要改检测器核心；端到端输出头明确拒绝。
- 文档：更新 `docs/docs/configuration/object_detectors.md`，必要时更新 `docs/sidebars.ts`，并重新生成 `docs/static/frigate-api.yaml`。
- 测试：新增模型导入/校验 API 测试、路径和 SSRF 安全测试、模型分配配置测试，以及 Detection models 页面的 E2E 测试。
- 依赖：优先复用现有 ONNX/OpenVINO 运行时读取模型元数据，不引入新的 Python 依赖。
