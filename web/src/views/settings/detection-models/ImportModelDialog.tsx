import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { LuCircleCheck, LuUpload } from "react-icons/lu";
import { toast } from "sonner";
import ActivityIndicator from "@/components/indicators/activity-indicator";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  getDetectionModelError,
  importDetectionModelFromUpload,
  importDetectionModelFromUrl,
} from "@/api/detectionModels";
import type {
  DetectionModelAsset,
  DetectionModelMetadata,
} from "@/types/detectionModels";
import { COCO80_CLASS_COUNT, COCO80_LABELMAP_TEXT } from "@/utils/coco80";
import { formatBytes } from "./utils";

const AUTO_VALUE = "__auto__";
const STEP_SOURCE = 1;
const STEP_METADATA = 2;
const STEP_REVIEW = 3;

type SourceType = "upload" | "url";
type ModelFormat = "onnx" | "openvino";
type LabelmapChoice = "none" | "coco80" | "custom";

type ImportModelDialogProps = {
  open: boolean;
  onClose: () => void;
  onImported: (asset: DetectionModelAsset) => void;
};

type FileFieldProps = {
  id: string;
  label: string;
  description?: string;
  accept: string;
  file: File | null;
  onChange: (file: File | null) => void;
};

function FileField({
  id,
  label,
  description,
  accept,
  file,
  onChange,
}: FileFieldProps) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="file"
        accept={accept}
        onChange={(event) => onChange(event.target.files?.[0] ?? null)}
      />
      {file ? (
        <p className="text-xs text-muted-foreground">
          {file.name}
          {file.size > 0 ? ` (${formatBytes(file.size)})` : ""}
        </p>
      ) : description ? (
        <p className="text-xs text-muted-foreground">{description}</p>
      ) : null}
    </div>
  );
}

function urlBasename(value: string): string {
  try {
    const pathname = new URL(value).pathname;
    return decodeURIComponent(pathname.split("/").pop() ?? "");
  } catch {
    return "";
  }
}

function fileExtension(name: string): string {
  const index = name.lastIndexOf(".");
  return index >= 0 ? name.slice(index).toLowerCase() : "";
}

function coco80File(): File {
  return new File([COCO80_LABELMAP_TEXT], "coco-80.txt", {
    type: "text/plain",
  });
}

export default function ImportModelDialog({
  open,
  onClose,
  onImported,
}: ImportModelDialogProps) {
  const { t } = useTranslation(["views/settings", "common"]);
  const [step, setStep] = useState(STEP_SOURCE);
  const [source, setSource] = useState<SourceType>("upload");
  const [format, setFormat] = useState<ModelFormat>("onnx");
  const [modelFile, setModelFile] = useState<File | null>(null);
  const [binFile, setBinFile] = useState<File | null>(null);
  const [labelmapFile, setLabelmapFile] = useState<File | null>(null);
  const [labelmapChoice, setLabelmapChoice] = useState<LabelmapChoice>("none");
  const [modelUrl, setModelUrl] = useState("");
  const [binUrl, setBinUrl] = useState("");
  const [labelmapUrl, setLabelmapUrl] = useState("");
  const [modelType, setModelType] = useState("");
  const [inputLayout, setInputLayout] = useState("");
  const [pixelFormat, setPixelFormat] = useState("");
  const [inputDtype, setInputDtype] = useState("");
  const [expectedClasses, setExpectedClasses] = useState("");
  const [license, setLicense] = useState("");
  const [presetApplied, setPresetApplied] = useState(false);
  const [showValidation, setShowValidation] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DetectionModelAsset | null>(null);

  const reset = useCallback(() => {
    setStep(STEP_SOURCE);
    setSource("upload");
    setFormat("onnx");
    setModelFile(null);
    setBinFile(null);
    setLabelmapFile(null);
    setLabelmapChoice("none");
    setModelUrl("");
    setBinUrl("");
    setLabelmapUrl("");
    setModelType("");
    setInputLayout("");
    setPixelFormat("");
    setInputDtype("");
    setExpectedClasses("");
    setLicense("");
    setPresetApplied(false);
    setShowValidation(false);
    setSubmitting(false);
    setProgress(0);
    setError(null);
    setResult(null);
  }, []);

  useEffect(() => {
    if (open) {
      reset();
    }
  }, [open, reset]);

  const sourceError = useMemo(() => {
    if (source === "upload") {
      if (!modelFile) {
        return t("detectionModels.manage.import.sourceFileRequired");
      }

      const expectedExtension = format === "onnx" ? ".onnx" : ".xml";

      if (fileExtension(modelFile.name) !== expectedExtension) {
        return t("detectionModels.manage.import.sourceFileExtension", {
          extension: expectedExtension,
        });
      }

      if (format === "openvino") {
        if (!binFile) {
          return t("detectionModels.manage.import.binFileRequired");
        }

        if (fileExtension(binFile.name) !== ".bin") {
          return t("detectionModels.manage.import.binFileExtension");
        }

        if (
          modelFile.name.replace(/\.[^.]+$/, "") !==
          binFile.name.replace(/\.[^.]+$/, "")
        ) {
          return t("detectionModels.manage.import.binNameMismatch");
        }
      }

      if (labelmapChoice === "custom") {
        if (!labelmapFile) {
          return t("detectionModels.manage.import.labelmapFileRequired");
        }

        if (fileExtension(labelmapFile.name) !== ".txt") {
          return t("detectionModels.manage.import.labelmapFileExtension");
        }
      }

      return undefined;
    }

    if (!modelUrl.trim()) {
      return t("detectionModels.manage.import.urlRequired");
    }

    let parsedUrl: URL;

    try {
      parsedUrl = new URL(modelUrl.trim());
    } catch {
      return t("detectionModels.manage.import.urlInvalid");
    }

    if (parsedUrl.protocol !== "https:") {
      return t("detectionModels.manage.import.urlHttpsRequired");
    }

    const expectedExtension = format === "onnx" ? ".onnx" : ".xml";

    if (fileExtension(urlBasename(modelUrl)) !== expectedExtension) {
      return t("detectionModels.manage.import.urlExtension", {
        extension: expectedExtension,
      });
    }

    if (format === "openvino") {
      if (!binUrl.trim()) {
        return t("detectionModels.manage.import.binUrlRequired");
      }

      let parsedBinUrl: URL;

      try {
        parsedBinUrl = new URL(binUrl.trim());
      } catch {
        return t("detectionModels.manage.import.urlInvalid");
      }

      if (parsedBinUrl.protocol !== "https:") {
        return t("detectionModels.manage.import.urlHttpsRequired");
      }

      if (fileExtension(urlBasename(binUrl)) !== ".bin") {
        return t("detectionModels.manage.import.binFileExtension");
      }

      if (
        urlBasename(modelUrl).replace(/\.[^.]+$/, "") !==
        urlBasename(binUrl).replace(/\.[^.]+$/, "")
      ) {
        return t("detectionModels.manage.import.binNameMismatch");
      }
    }

    if (labelmapUrl.trim()) {
      let parsedLabelmapUrl: URL;

      try {
        parsedLabelmapUrl = new URL(labelmapUrl.trim());
      } catch {
        return t("detectionModels.manage.import.urlInvalid");
      }

      if (parsedLabelmapUrl.protocol !== "https:") {
        return t("detectionModels.manage.import.urlHttpsRequired");
      }

      if (fileExtension(urlBasename(labelmapUrl)) !== ".txt") {
        return t("detectionModels.manage.import.labelmapFileExtension");
      }
    }

    return undefined;
  }, [
    binFile,
    binUrl,
    format,
    labelmapChoice,
    labelmapFile,
    labelmapUrl,
    modelFile,
    modelUrl,
    source,
    t,
  ]);

  const metadataError = useMemo(() => {
    if (expectedClasses.trim()) {
      const value = Number(expectedClasses);

      if (!Number.isInteger(value) || value < 1 || value > 10000) {
        return t("detectionModels.manage.import.expectedClassesInvalid");
      }
    }

    if (license.trim().length > 64) {
      return t("detectionModels.manage.import.licenseTooLong");
    }

    return undefined;
  }, [expectedClasses, license, t]);

  const updateMetadata = useCallback(
    <T,>(setter: (value: T) => void, value: T) => {
      setter(value);
      setPresetApplied(false);
    },
    [],
  );

  const applyYolo26nPreset = useCallback(() => {
    setPresetApplied(true);
    setModelType("yolo-generic");
    setInputLayout("nchw");
    setPixelFormat("rgb");
    setInputDtype("float");
    setExpectedClasses("80");
    setLicense("AGPL-3.0");

    if (source === "upload") {
      setLabelmapChoice("coco80");
    }
  }, [source]);

  const metadata = useMemo((): DetectionModelMetadata => {
    const values: DetectionModelMetadata = {
      ...(presetApplied ? { preset: "yolo26n" } : {}),
      ...(modelType ? { model_type: modelType } : {}),
      ...(inputLayout ? { input_layout: inputLayout } : {}),
      ...(pixelFormat ? { input_pixel_format: pixelFormat } : {}),
      ...(inputDtype ? { input_dtype: inputDtype } : {}),
      ...(expectedClasses.trim()
        ? { expected_classes: Number(expectedClasses) }
        : {}),
      ...(license.trim() ? { license: license.trim() } : {}),
    };

    return values;
  }, [
    expectedClasses,
    inputDtype,
    inputLayout,
    license,
    modelType,
    pixelFormat,
    presetApplied,
  ]);

  const handleNext = useCallback(() => {
    if (step === STEP_SOURCE) {
      setShowValidation(true);

      if (sourceError) {
        return;
      }

      setStep(STEP_METADATA);
      return;
    }

    if (step === STEP_METADATA) {
      setShowValidation(true);

      if (metadataError) {
        return;
      }

      setStep(STEP_REVIEW);
    }
  }, [metadataError, sourceError, step]);

  const handleBack = useCallback(() => {
    setShowValidation(false);
    setError(null);
    setStep((current) => Math.max(STEP_SOURCE, current - 1));
  }, []);

  const handleImport = useCallback(async () => {
    if (sourceError || metadataError) {
      setShowValidation(true);
      return;
    }

    setSubmitting(true);
    setProgress(0);
    setError(null);

    try {
      const response =
        source === "upload" && modelFile
          ? await importDetectionModelFromUpload({
              model: modelFile,
              model_bin:
                format === "openvino" ? (binFile ?? undefined) : undefined,
              labelmap:
                labelmapChoice === "coco80"
                  ? coco80File()
                  : labelmapChoice === "custom"
                    ? (labelmapFile ?? undefined)
                    : undefined,
              metadata,
              onUploadProgress: setProgress,
            })
          : await importDetectionModelFromUrl({
              url: modelUrl.trim(),
              model_bin_url: format === "openvino" ? binUrl.trim() : undefined,
              labelmap_url: labelmapUrl.trim() || undefined,
              metadata,
            });

      if (response.model) {
        setResult(response.model);
        onImported(response.model);
      }

      toast.success(t("detectionModels.manage.import.success"), {
        position: "top-center",
      });
    } catch (importError) {
      const details = getDetectionModelError(importError);
      setError(details.message ?? t("detectionModels.manage.import.failed"));
    } finally {
      setSubmitting(false);
    }
  }, [
    binFile,
    binUrl,
    format,
    labelmapChoice,
    labelmapFile,
    labelmapUrl,
    metadata,
    metadataError,
    modelFile,
    modelUrl,
    onImported,
    source,
    sourceError,
    t,
  ]);

  const labelmapSummary =
    source === "upload"
      ? labelmapChoice === "coco80"
        ? t("detectionModels.manage.import.coco80Summary", {
            count: COCO80_CLASS_COUNT,
          })
        : labelmapChoice === "custom"
          ? (labelmapFile?.name ??
            t("detectionModels.manage.import.labelmapCustom"))
          : t("detectionModels.manage.import.labelmapNone")
      : labelmapUrl.trim() || t("detectionModels.manage.import.labelmapNone");

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !submitting) {
          onClose();
        }
      }}
    >
      <DialogContent
        className="scrollbar-container max-h-[92vh] overflow-y-auto sm:max-w-2xl"
        onInteractOutside={(event) => {
          if (submitting) {
            event.preventDefault();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>{t("detectionModels.manage.import.title")}</DialogTitle>
          <DialogDescription>
            {t("detectionModels.manage.import.description")}
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center gap-2">
          {[
            {
              number: STEP_SOURCE,
              label: t("detectionModels.manage.import.stepSource"),
            },
            {
              number: STEP_METADATA,
              label: t("detectionModels.manage.import.stepMetadata"),
            },
            {
              number: STEP_REVIEW,
              label: t("detectionModels.manage.import.stepReview"),
            },
          ].map((entry) => (
            <div
              key={entry.number}
              className={`flex items-center gap-2 rounded-md px-2 py-1 text-sm ${
                step === entry.number
                  ? "bg-primary/10 text-primary"
                  : "text-muted-foreground"
              }`}
            >
              <span
                className={`flex size-5 items-center justify-center rounded-full text-xs ${
                  step >= entry.number
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted"
                }`}
              >
                {entry.number}
              </span>
              <span className="hidden sm:inline">{entry.label}</span>
            </div>
          ))}
        </div>

        {result ? (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-success">
              <LuCircleCheck className="size-5" />
              <span className="font-medium">
                {t("detectionModels.manage.import.resultTitle")}
              </span>
            </div>
            <dl className="grid gap-x-6 gap-y-2 rounded-lg border p-4 text-sm sm:grid-cols-2">
              <div className="min-w-0">
                <dt className="text-muted-foreground">
                  {t("detectionModels.manage.import.resultFile")}
                </dt>
                <dd className="break-all">
                  {result.original_filename ??
                    result.model_file ??
                    result.model_id}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">
                  {t("detectionModels.manage.import.resultFormat")}
                </dt>
                <dd>{result.format?.toUpperCase() ?? "-"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">
                  {t("detectionModels.manage.import.resultInput")}
                </dt>
                <dd>{result.input_shape?.join(" x ") ?? "-"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">
                  {t("detectionModels.manage.import.resultOutput")}
                </dt>
                <dd>
                  {result.output_shapes
                    ?.map((shape) => shape.join(" x "))
                    .join(", ") ?? "-"}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">
                  {t("detectionModels.manage.import.resultModelType")}
                </dt>
                <dd>{result.model_type ?? "-"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">
                  {t("detectionModels.manage.import.resultClasses")}
                </dt>
                <dd>
                  {result.class_count ?? "-"}
                  {result.labelmap_class_count
                    ? ` / ${t("detectionModels.manage.import.classesCount", {
                        count: result.labelmap_class_count,
                      })}`
                    : ""}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">
                  {t("detectionModels.manage.import.resultLicense")}
                </dt>
                <dd>{result.license ?? "-"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">
                  {t("detectionModels.manage.import.resultLayout")}
                </dt>
                <dd>
                  {[
                    result.input_layout,
                    result.input_pixel_format,
                    result.input_dtype,
                  ]
                    .filter(Boolean)
                    .join(" / ") || "-"}
                </dd>
              </div>
            </dl>
            <p className="text-sm text-muted-foreground">
              {t("detectionModels.manage.import.resultHint")}
            </p>
          </div>
        ) : (
          <>
            {step === STEP_SOURCE ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    variant={source === "upload" ? "default" : "outline"}
                    onClick={() => setSource("upload")}
                  >
                    {t("detectionModels.manage.import.uploadTab")}
                  </Button>
                  <Button
                    type="button"
                    variant={source === "url" ? "default" : "outline"}
                    onClick={() => setSource("url")}
                  >
                    {t("detectionModels.manage.import.urlTab")}
                  </Button>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="detection-model-format">
                    {t("detectionModels.manage.import.format")}
                  </Label>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      variant={format === "onnx" ? "default" : "outline"}
                      onClick={() => setFormat("onnx")}
                    >
                      {t("detectionModels.manage.import.formatOnnx")}
                    </Button>
                    <Button
                      type="button"
                      variant={format === "openvino" ? "default" : "outline"}
                      onClick={() => setFormat("openvino")}
                    >
                      {t("detectionModels.manage.import.formatOpenvino")}
                    </Button>
                  </div>
                </div>

                {source === "upload" ? (
                  <div className="space-y-4">
                    <FileField
                      id="detection-model-file"
                      label={
                        format === "onnx"
                          ? t("detectionModels.manage.import.modelFileOnnx")
                          : t("detectionModels.manage.import.modelFileXml")
                      }
                      accept={format === "onnx" ? ".onnx" : ".xml"}
                      file={modelFile}
                      onChange={setModelFile}
                    />
                    {format === "openvino" ? (
                      <FileField
                        id="detection-model-bin"
                        label={t("detectionModels.manage.import.modelFileBin")}
                        accept=".bin"
                        file={binFile}
                        onChange={setBinFile}
                      />
                    ) : null}
                    <div className="space-y-1.5">
                      <Label htmlFor="detection-model-labelmap-choice">
                        {t("detectionModels.manage.import.labelmap")}
                      </Label>
                      <Select
                        value={labelmapChoice}
                        onValueChange={(value) =>
                          setLabelmapChoice(value as LabelmapChoice)
                        }
                      >
                        <SelectTrigger id="detection-model-labelmap-choice">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">
                            {t("detectionModels.manage.import.labelmapNone")}
                          </SelectItem>
                          <SelectItem value="coco80">
                            {t("detectionModels.manage.import.labelmapCoco80")}
                          </SelectItem>
                          <SelectItem value="custom">
                            {t("detectionModels.manage.import.labelmapCustom")}
                          </SelectItem>
                        </SelectContent>
                      </Select>
                      {labelmapChoice === "coco80" ? (
                        <p className="text-xs text-muted-foreground">
                          {t(
                            "detectionModels.manage.import.labelmapCoco80Hint",
                            { count: COCO80_CLASS_COUNT },
                          )}
                        </p>
                      ) : null}
                      {labelmapChoice === "none" ? (
                        <p className="text-xs text-muted-foreground">
                          {t("detectionModels.manage.import.labelmapNoneHint")}
                        </p>
                      ) : null}
                    </div>
                    {labelmapChoice === "custom" ? (
                      <FileField
                        id="detection-model-labelmap-file"
                        label={t("detectionModels.manage.import.labelmapFile")}
                        accept=".txt"
                        file={labelmapFile}
                        onChange={setLabelmapFile}
                      />
                    ) : null}
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="detection-model-url">
                        {t("detectionModels.manage.import.modelUrl")}
                      </Label>
                      <Input
                        id="detection-model-url"
                        value={modelUrl}
                        placeholder="https://example.com/model.onnx"
                        onChange={(event) => setModelUrl(event.target.value)}
                      />
                    </div>
                    {format === "openvino" ? (
                      <div className="space-y-1.5">
                        <Label htmlFor="detection-model-bin-url">
                          {t("detectionModels.manage.import.binUrl")}
                        </Label>
                        <Input
                          id="detection-model-bin-url"
                          value={binUrl}
                          placeholder="https://example.com/model.bin"
                          onChange={(event) => setBinUrl(event.target.value)}
                        />
                      </div>
                    ) : null}
                    <div className="space-y-1.5">
                      <Label htmlFor="detection-model-labelmap-url">
                        {t("detectionModels.manage.import.labelmapUrl")}
                      </Label>
                      <Input
                        id="detection-model-labelmap-url"
                        value={labelmapUrl}
                        placeholder="https://example.com/labelmap.txt"
                        onChange={(event) => setLabelmapUrl(event.target.value)}
                      />
                      <p className="text-xs text-muted-foreground">
                        {t("detectionModels.manage.import.labelmapUrlHint")}
                      </p>
                    </div>
                  </div>
                )}

                {showValidation && sourceError ? (
                  <Alert variant="destructive">
                    <AlertTitle>
                      {t("detectionModels.manage.import.sourceErrorTitle")}
                    </AlertTitle>
                    <AlertDescription>{sourceError}</AlertDescription>
                  </Alert>
                ) : null}
              </div>
            ) : null}

            {step === STEP_METADATA ? (
              <div className="space-y-4">
                <div className="flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-medium">
                      {t("detectionModels.manage.import.presetTitle")}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {t("detectionModels.manage.import.presetDescription")}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {presetApplied ? (
                      <Badge variant="secondary">
                        {t("detectionModels.manage.import.presetApplied")}
                      </Badge>
                    ) : null}
                    <Button
                      type="button"
                      variant="outline"
                      onClick={applyYolo26nPreset}
                    >
                      {t("detectionModels.manage.import.applyPreset")}
                    </Button>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="detection-model-type">
                      {t("detectionModels.manage.import.modelType")}
                    </Label>
                    <Select
                      value={modelType || AUTO_VALUE}
                      onValueChange={(value) =>
                        updateMetadata(
                          setModelType,
                          value === AUTO_VALUE ? "" : value,
                        )
                      }
                    >
                      <SelectTrigger id="detection-model-type">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={AUTO_VALUE}>
                          {t("detectionModels.manage.import.auto")}
                        </SelectItem>
                        <SelectItem value="yolo-generic">
                          yolo-generic
                        </SelectItem>
                        <SelectItem value="ssd">ssd</SelectItem>
                        <SelectItem value="yolox">yolox</SelectItem>
                        <SelectItem value="yolonas">yolonas</SelectItem>
                        <SelectItem value="rfdetr">rfdetr</SelectItem>
                        <SelectItem value="dfine">dfine</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="detection-model-layout">
                      {t("detectionModels.manage.import.inputLayout")}
                    </Label>
                    <Select
                      value={inputLayout || AUTO_VALUE}
                      onValueChange={(value) =>
                        updateMetadata(
                          setInputLayout,
                          value === AUTO_VALUE ? "" : value,
                        )
                      }
                    >
                      <SelectTrigger id="detection-model-layout">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={AUTO_VALUE}>
                          {t("detectionModels.manage.import.auto")}
                        </SelectItem>
                        <SelectItem value="nchw">nchw</SelectItem>
                        <SelectItem value="nhwc">nhwc</SelectItem>
                        <SelectItem value="hwnc">hwnc</SelectItem>
                        <SelectItem value="hwcn">hwcn</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="detection-model-pixel-format">
                      {t("detectionModels.manage.import.pixelFormat")}
                    </Label>
                    <Select
                      value={pixelFormat || AUTO_VALUE}
                      onValueChange={(value) =>
                        updateMetadata(
                          setPixelFormat,
                          value === AUTO_VALUE ? "" : value,
                        )
                      }
                    >
                      <SelectTrigger id="detection-model-pixel-format">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={AUTO_VALUE}>
                          {t("detectionModels.manage.import.auto")}
                        </SelectItem>
                        <SelectItem value="rgb">rgb</SelectItem>
                        <SelectItem value="bgr">bgr</SelectItem>
                        <SelectItem value="yuv">yuv</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="detection-model-dtype">
                      {t("detectionModels.manage.import.inputDtype")}
                    </Label>
                    <Select
                      value={inputDtype || AUTO_VALUE}
                      onValueChange={(value) =>
                        updateMetadata(
                          setInputDtype,
                          value === AUTO_VALUE ? "" : value,
                        )
                      }
                    >
                      <SelectTrigger id="detection-model-dtype">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={AUTO_VALUE}>
                          {t("detectionModels.manage.import.auto")}
                        </SelectItem>
                        <SelectItem value="float">float</SelectItem>
                        <SelectItem value="float_denorm">
                          float_denorm
                        </SelectItem>
                        <SelectItem value="int">int</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="detection-model-expected-classes">
                      {t("detectionModels.manage.import.expectedClasses")}
                    </Label>
                    <Input
                      id="detection-model-expected-classes"
                      type="number"
                      min={1}
                      max={10000}
                      value={expectedClasses}
                      onChange={(event) =>
                        updateMetadata(setExpectedClasses, event.target.value)
                      }
                    />
                    <p className="text-xs text-muted-foreground">
                      {t("detectionModels.manage.import.expectedClassesHint")}
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="detection-model-license">
                      {t("detectionModels.manage.import.license")}
                    </Label>
                    <Input
                      id="detection-model-license"
                      value={license}
                      maxLength={64}
                      placeholder="AGPL-3.0"
                      onChange={(event) => setLicense(event.target.value)}
                    />
                    <p className="text-xs text-muted-foreground">
                      {t("detectionModels.manage.import.licenseHint")}
                    </p>
                  </div>
                </div>

                <Alert>
                  <AlertTitle>
                    {t("detectionModels.manage.import.agplTitle")}
                  </AlertTitle>
                  <AlertDescription>
                    {t("detectionModels.manage.import.agplDescription")}
                  </AlertDescription>
                </Alert>

                {showValidation && metadataError ? (
                  <Alert variant="destructive">
                    <AlertTitle>
                      {t("detectionModels.manage.import.metadataErrorTitle")}
                    </AlertTitle>
                    <AlertDescription>{metadataError}</AlertDescription>
                  </Alert>
                ) : null}
              </div>
            ) : null}

            {step === STEP_REVIEW ? (
              <div className="space-y-4">
                <div className="space-y-2 rounded-lg border p-4 text-sm">
                  <div className="flex justify-between gap-4">
                    <span className="text-muted-foreground">
                      {t("detectionModels.manage.import.reviewSource")}
                    </span>
                    <span className="text-right">
                      {source === "upload" ? modelFile?.name : modelUrl.trim()}
                    </span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-muted-foreground">
                      {t("detectionModels.manage.import.reviewFormat")}
                    </span>
                    <span className="text-right">
                      {format === "onnx" ? "ONNX" : "OpenVINO IR"}
                    </span>
                  </div>
                  {format === "openvino" ? (
                    <div className="flex justify-between gap-4">
                      <span className="text-muted-foreground">
                        {t("detectionModels.manage.import.reviewBin")}
                      </span>
                      <span className="break-all text-right">
                        {source === "upload" ? binFile?.name : binUrl.trim()}
                      </span>
                    </div>
                  ) : null}
                  <div className="flex justify-between gap-4">
                    <span className="text-muted-foreground">
                      {t("detectionModels.manage.import.reviewLabelmap")}
                    </span>
                    <span className="text-right">{labelmapSummary}</span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-muted-foreground">
                      {t("detectionModels.manage.import.reviewModelType")}
                    </span>
                    <span className="text-right">
                      {modelType || t("detectionModels.manage.import.auto")}
                    </span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-muted-foreground">
                      {t("detectionModels.manage.import.reviewInput")}
                    </span>
                    <span className="text-right">
                      {[inputLayout, pixelFormat, inputDtype]
                        .filter(Boolean)
                        .join(" / ") || t("detectionModels.manage.import.auto")}
                    </span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-muted-foreground">
                      {t("detectionModels.manage.import.reviewLicense")}
                    </span>
                    <span className="text-right">
                      {license.trim() || "AGPL-3.0"}
                    </span>
                  </div>
                </div>

                <Alert>
                  <AlertTitle>
                    {t("detectionModels.manage.import.reviewValidationTitle")}
                  </AlertTitle>
                  <AlertDescription>
                    {t(
                      "detectionModels.manage.import.reviewValidationDescription",
                    )}
                  </AlertDescription>
                </Alert>

                {submitting ? (
                  <div className="space-y-2 rounded-lg border p-4">
                    {source === "upload" ? (
                      <>
                        <Progress value={progress} />
                        <p className="text-sm text-muted-foreground">
                          {progress < 100
                            ? t(
                                "detectionModels.manage.import.uploadProgress",
                                { percent: progress },
                              )
                            : t("detectionModels.manage.import.validating")}
                        </p>
                      </>
                    ) : (
                      <div className="flex items-center gap-3">
                        <ActivityIndicator className="w-auto" size={20} />
                        <p className="text-sm text-muted-foreground">
                          {t("detectionModels.manage.import.validating")}
                        </p>
                      </div>
                    )}
                  </div>
                ) : null}

                {error ? (
                  <Alert variant="destructive">
                    <AlertTitle>
                      {t("detectionModels.manage.import.failedTitle")}
                    </AlertTitle>
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                ) : null}
              </div>
            ) : null}
          </>
        )}

        <DialogFooter className="gap-2">
          {result ? (
            <>
              <Button type="button" variant="outline" onClick={reset}>
                {t("detectionModels.manage.import.importAnother")}
              </Button>
              <Button type="button" onClick={onClose}>
                {t("detectionModels.manage.import.done")}
              </Button>
            </>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                disabled={submitting}
              >
                {t("button.cancel", { ns: "common" })}
              </Button>
              {step > STEP_SOURCE ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleBack}
                  disabled={submitting}
                >
                  {t("detectionModels.manage.import.back")}
                </Button>
              ) : null}
              {step < STEP_REVIEW ? (
                <Button type="button" onClick={handleNext}>
                  {t("detectionModels.manage.import.next")}
                </Button>
              ) : (
                <Button
                  type="button"
                  onClick={handleImport}
                  disabled={submitting}
                  className="gap-2"
                >
                  {submitting ? (
                    <ActivityIndicator className="w-auto" size={16} />
                  ) : (
                    <LuUpload className="size-4" />
                  )}
                  {t("detectionModels.manage.import.importButton")}
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
