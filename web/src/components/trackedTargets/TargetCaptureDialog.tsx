import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { useTranslation } from "react-i18next";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  TrackedTargetHost,
  TrackedTargetKind,
  TrackedTargetMatchMode,
} from "@/types/trackedTarget";
import {
  evaluateCaptureQuality,
  measureCropQuality,
  type QualityIssue,
  type QualityReport,
  type TargetCaptureQuality,
} from "@/utils/targetQuality";

type TargetCaptureDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  camera: string;
  imageFile: File | null;
  previewUrl?: string;
  initialKind?: TrackedTargetKind;
  quality?: TargetCaptureQuality | null;
  framesInsufficient?: boolean;
  faceMinArea?: number;
  plateMinArea?: number;
  sourceWidth?: number;
  sourceHeight?: number;
  candidateHost?: TrackedTargetHost | null;
  onCreated: () => void;
};

const inputClass =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-sm";

const FACE_SAMPLE_MIN = 3;
const FACE_SAMPLE_MAX = 5;
const INITIAL_SAMPLE_ID = "initial";
const PLATE_REJECTION_REASONS = new Set([
  "format",
  "length",
  "too_small",
  "no_detection",
]);

type FaceSample = {
  id: string;
  file: File;
  previewUrl: string;
  width: number;
  height: number;
  sharpness: number;
  report: QualityReport;
};

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not load image"));
    image.src = url;
  });
}

export default function TargetCaptureDialog({
  open,
  onOpenChange,
  camera,
  imageFile,
  previewUrl,
  initialKind,
  quality,
  framesInsufficient = false,
  faceMinArea = 750,
  plateMinArea = 1000,
  sourceWidth,
  sourceHeight,
  candidateHost,
  onCreated,
}: TargetCaptureDialogProps) {
  const { t } = useTranslation(["views/trackedTargets"]);

  const [kind, setKind] = useState<TrackedTargetKind>("face");
  const [kindChosen, setKindChosen] = useState(false);
  const [recognizing, setRecognizing] = useState(false);
  const [recognized, setRecognized] = useState(false);
  const [faceName, setFaceName] = useState("");
  const [faceScore, setFaceScore] = useState<number | null>(null);
  const [plate, setPlate] = useState("");
  const [plateScore, setPlateScore] = useState<number | null>(null);
  const [plateRejection, setPlateRejection] = useState<string | null>(null);
  const [matchMode, setMatchMode] = useState<TrackedTargetMatchMode>("exact");
  const [matchDistance, setMatchDistance] = useState("");
  const [targetName, setTargetName] = useState("");
  const [allCameras, setAllCameras] = useState(false);
  const [cooldown, setCooldown] = useState("60");
  const [notify, setNotify] = useState(true);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recognizedFaceName, setRecognizedFaceName] = useState<string | null>(
    null,
  );
  const [extraSamples, setExtraSamples] = useState<FaceSample[]>([]);
  const [initialSampleRemoved, setInitialSampleRemoved] = useState(false);
  const [sampleError, setSampleError] = useState<string | null>(null);
  const [measuringSamples, setMeasuringSamples] = useState(false);
  const extraSamplesRef = useRef<FaceSample[]>([]);
  const sampleIdRef = useRef(0);

  useEffect(() => {
    extraSamplesRef.current = extraSamples;
  }, [extraSamples]);

  useEffect(() => {
    return () => {
      extraSamplesRef.current.forEach((sample) => {
        URL.revokeObjectURL(sample.previewUrl);
      });
    };
  }, []);

  const initialSample = useMemo<FaceSample | null>(() => {
    if (!imageFile) {
      return null;
    }

    const width = quality?.cropWidth ?? 0;
    const height = quality?.cropHeight ?? 0;
    const sharpness = quality?.sharpness ?? 0;

    return {
      id: INITIAL_SAMPLE_ID,
      file: imageFile,
      previewUrl: previewUrl ?? "",
      width,
      height,
      sharpness,
      report: evaluateCaptureQuality({
        kind: "face",
        width,
        height,
        sharpness,
        minArea: faceMinArea,
      }),
    };
  }, [faceMinArea, imageFile, previewUrl, quality]);

  const samples = useMemo(
    () =>
      initialSample && !initialSampleRemoved
        ? [initialSample, ...extraSamples]
        : extraSamples,
    [extraSamples, initialSample, initialSampleRemoved],
  );

  const recognizedNameMatches =
    recognizedFaceName !== null &&
    faceName.trim().toLowerCase() === recognizedFaceName.toLowerCase();
  const registrationRequired = kind === "face" && !recognizedNameMatches;
  const blockedSamples = samples.filter(
    (sample) => sample.report.status === "blocked",
  ).length;
  const samplesInRange =
    samples.length >= FACE_SAMPLE_MIN && samples.length <= FACE_SAMPLE_MAX;
  const samplesValid =
    !registrationRequired || (samplesInRange && blockedSamples === 0);

  const qualityReport = quality
    ? evaluateCaptureQuality({
        kind,
        width: quality.cropWidth,
        height: quality.cropHeight,
        sharpness: quality.sharpness,
        minArea: kind === "face" ? faceMinArea : plateMinArea,
      })
    : null;

  const issueMessage = useCallback(
    (issue: QualityIssue): string => {
      if (issue.code === "short_side") {
        return t(
          issue.severity === "blocked"
            ? "capture.quality_blocked_face_short_side"
            : "capture.quality_warning_face_short_side",
          { value: issue.value, threshold: issue.threshold },
        );
      }

      if (issue.code === "height") {
        return t(
          issue.severity === "blocked"
            ? "capture.quality_blocked_plate_height"
            : "capture.quality_warning_plate_height",
          { value: issue.value, threshold: issue.threshold },
        );
      }

      if (issue.code === "area") {
        return t("capture.quality_warning_area", {
          value: issue.value,
          threshold: issue.threshold,
        });
      }

      return t("capture.quality_warning_sharpness", {
        value: issue.value,
        threshold: issue.threshold,
      });
    },
    [t],
  );

  useEffect(() => {
    if (!open) {
      setKindChosen(false);
      return;
    }

    setKind(initialKind ?? "face");
    setKindChosen(initialKind !== undefined);
    setRecognized(false);
    setRecognizedFaceName(null);
    setFaceName("");
    setFaceScore(null);
    setPlate("");
    setPlateScore(null);
    setPlateRejection(null);
    setMatchMode("exact");
    setMatchDistance("");
    setTargetName("");
    setAllCameras(false);
    setCooldown("60");
    setNotify(true);
    setNotes("");
    setError(null);
    extraSamplesRef.current.forEach((sample) => {
      URL.revokeObjectURL(sample.previewUrl);
    });
    extraSamplesRef.current = [];
    setExtraSamples([]);
    setInitialSampleRemoved(false);
    setSampleError(null);
    setMeasuringSamples(false);
  }, [initialKind, open]);

  const recognize = useCallback(
    async (targetKind: TrackedTargetKind) => {
      if (!imageFile) {
        return;
      }

      setRecognizing(true);
      setRecognized(false);
      setRecognizedFaceName(null);
      setPlateRejection(null);
      setError(null);

      const formData = new FormData();
      formData.append("file", imageFile);

      try {
        if (targetKind === "face") {
          const response = await axios.post("faces/recognize", formData);
          const name =
            typeof response.data?.face_name === "string"
              ? response.data.face_name.trim()
              : "";

          if (
            response.data?.success &&
            response.data?.is_unknown !== true &&
            name &&
            name.toLowerCase() !== "unknown"
          ) {
            setFaceName(name);
            setTargetName(name);
            setFaceScore(
              typeof response.data.score === "number"
                ? response.data.score
                : null,
            );
            setRecognizedFaceName(name);
            setRecognized(true);
          }
        } else {
          const params = new URLSearchParams({ camera });

          if (
            sourceWidth !== undefined &&
            Number.isFinite(sourceWidth) &&
            sourceWidth > 0
          ) {
            params.set("source_width", String(Math.round(sourceWidth)));
          }

          if (
            sourceHeight !== undefined &&
            Number.isFinite(sourceHeight) &&
            sourceHeight > 0
          ) {
            params.set("source_height", String(Math.round(sourceHeight)));
          }

          const response = await axios.post(
            `lpr/recognize_plate?${params.toString()}`,
            formData,
          );

          if (response.data?.success && response.data.plate) {
            setPlate(response.data.plate);
            setTargetName(response.data.plate);
            setPlateScore(
              typeof response.data.confidence === "number"
                ? response.data.confidence
                : null,
            );
            setPlateRejection(null);
            setRecognized(true);
          } else if (
            typeof response.data?.reason === "string" &&
            PLATE_REJECTION_REASONS.has(response.data.reason)
          ) {
            setPlateRejection(response.data.reason);
          }
        }
      } catch (err) {
        // A plate rejection returns HTTP 400 with the reason in the body.
        const reason = axios.isAxiosError(err)
          ? err.response?.data?.reason
          : undefined;

        if (typeof reason === "string" && PLATE_REJECTION_REASONS.has(reason)) {
          setPlateRejection(reason);
        } else {
          // Leave the manual input path available when recognition is unavailable.
          setPlateRejection(null);
        }
      } finally {
        setRecognizing(false);
      }
    },
    [camera, imageFile, sourceHeight, sourceWidth],
  );

  useEffect(() => {
    if (open && kindChosen) {
      void recognize(kind);
    }
  }, [kind, kindChosen, open, recognize]);

  const qualityIssues = useMemo(() => {
    if (kind === "face" && registrationRequired) {
      return samples.flatMap((sample) => sample.report.issues);
    }

    return qualityReport?.issues ?? [];
  }, [kind, qualityReport, registrationRequired, samples]);

  const removeSample = useCallback((sample: FaceSample) => {
    if (sample.id === INITIAL_SAMPLE_ID) {
      setInitialSampleRemoved(true);
      return;
    }

    URL.revokeObjectURL(sample.previewUrl);
    setExtraSamples((current) =>
      current.filter((entry) => entry.id !== sample.id),
    );
  }, []);

  const handleSampleFiles = useCallback(
    async (files: FileList | null) => {
      if (!files || files.length === 0) {
        return;
      }

      setSampleError(null);
      const available = FACE_SAMPLE_MAX - samples.length;

      if (available <= 0) {
        setSampleError(t("capture.samples_max", { max: FACE_SAMPLE_MAX }));
        return;
      }

      const incoming = Array.from(files);
      const selected = incoming.slice(0, available);

      if (incoming.length > available) {
        setSampleError(t("capture.samples_max", { max: FACE_SAMPLE_MAX }));
      }

      setMeasuringSamples(true);
      const accepted: FaceSample[] = [];
      let rejected = 0;

      for (const file of selected) {
        const objectUrl = URL.createObjectURL(file);

        try {
          const image = await loadImage(objectUrl);
          const measured = await measureCropQuality(image, [
            0,
            0,
            image.naturalWidth,
            image.naturalHeight,
          ]);
          const report = evaluateCaptureQuality({
            kind: "face",
            width: measured.width,
            height: measured.height,
            sharpness: measured.sharpness,
            minArea: faceMinArea,
          });

          if (report.status === "blocked") {
            rejected += 1;
            URL.revokeObjectURL(objectUrl);
            continue;
          }

          sampleIdRef.current += 1;
          accepted.push({
            id: `sample-${sampleIdRef.current}`,
            file,
            previewUrl: objectUrl,
            width: measured.width,
            height: measured.height,
            sharpness: measured.sharpness,
            report,
          });
        } catch {
          rejected += 1;
          URL.revokeObjectURL(objectUrl);
        }
      }

      if (accepted.length > 0) {
        setExtraSamples((current) => [...current, ...accepted]);
      }

      if (rejected > 0) {
        setSampleError(t("capture.samples_blocked_hint"));
      }

      setMeasuringSamples(false);
    },
    [faceMinArea, samples.length, t],
  );

  const handleSave = useCallback(async () => {
    setError(null);

    if (!kindChosen) {
      setError(t("capture.choose_type"));
      return;
    }

    if (kind === "face" && !faceName.trim()) {
      setError(t("capture.name_required"));
      return;
    }

    if (kind === "face" && faceName.trim().toLowerCase() === "unknown") {
      setError(t("capture.face_unknown_name"));
      return;
    }

    if (kind === "plate" && !plate.trim()) {
      setError(t("capture.plate_required"));
      return;
    }

    if (!imageFile) {
      return;
    }

    if (framesInsufficient) {
      setError(t("capture.frames_insufficient"));
      return;
    }

    if (qualityReport?.status === "blocked") {
      setError(t("capture.quality_blocked"));
      return;
    }

    if (kind === "face" && registrationRequired) {
      if (!samplesInRange) {
        setError(
          t("capture.samples_required", {
            min: FACE_SAMPLE_MIN,
            max: FACE_SAMPLE_MAX,
          }),
        );
        return;
      }

      if (blockedSamples > 0) {
        setError(t("capture.samples_blocked_hint"));
        return;
      }
    }

    setSaving(true);

    try {
      const qualityWarnings = qualityIssues
        .filter((issue) => issue.severity === "warning")
        .map(issueMessage);
      const qualityNote =
        qualityWarnings.length > 0
          ? t("capture.quality_risk_line", {
              timestamp: new Date().toISOString(),
              warnings: qualityWarnings.join("; "),
            })
          : null;
      const combinedNotes =
        [qualityNote, notes.trim()].filter(Boolean).join("\n") || null;

      if (kind === "face" && registrationRequired) {
        const formData = new FormData();
        samples.forEach((sample) => {
          formData.append("files", sample.file);
        });

        try {
          const response = await axios.post(
            `faces/${encodeURIComponent(faceName.trim())}/register_batch`,
            formData,
          );

          if (response.data?.success === false) {
            setError(
              typeof response.data.message === "string"
                ? response.data.message
                : t("capture.register_failed"),
            );
            return;
          }
        } catch (err) {
          const message =
            axios.isAxiosError(err) &&
            typeof err.response?.data?.message === "string"
              ? err.response.data.message
              : t("capture.register_failed");
          setError(message);
          return;
        }
      }

      const platePattern = plate.trim().toUpperCase();

      await axios.post("tracked_targets", {
        name:
          targetName.trim() ||
          (kind === "face" ? faceName.trim() : platePattern),
        kind,
        cameras: allCameras ? [] : [camera],
        face_name: kind === "face" ? faceName.trim() : null,
        plate_pattern: kind === "plate" ? platePattern : null,
        match_mode: kind === "plate" ? matchMode : "exact",
        match_distance:
          kind === "plate" && matchMode === "fuzzy" && matchDistance !== ""
            ? Number(matchDistance)
            : null,
        cooldown: cooldown === "" ? 60 : Number(cooldown),
        notify,
        notes: combinedNotes,
      });

      onCreated();
      onOpenChange(false);
    } catch (err) {
      const message =
        axios.isAxiosError(err) &&
        typeof err.response?.data?.message === "string"
          ? err.response.data.message
          : t("capture.error_generic");
      setError(message);
    } finally {
      setSaving(false);
    }
  }, [
    allCameras,
    blockedSamples,
    camera,
    cooldown,
    faceName,
    framesInsufficient,
    imageFile,
    kind,
    kindChosen,
    matchDistance,
    matchMode,
    notes,
    notify,
    onCreated,
    onOpenChange,
    plate,
    qualityIssues,
    qualityReport,
    registrationRequired,
    samples,
    samplesInRange,
    issueMessage,
    t,
    targetName,
  ]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("capture.title")}</DialogTitle>
        </DialogHeader>

        {previewUrl && (
          <img
            src={previewUrl}
            alt=""
            className="max-h-48 w-full rounded-md object-contain"
          />
        )}

        {framesInsufficient && (
          <div
            data-testid="capture-frames-insufficient"
            className="rounded-md border border-danger/40 bg-danger/10 p-3 text-sm text-danger"
          >
            {t("capture.frames_insufficient")}
          </div>
        )}

        {kindChosen && quality && qualityReport && (
          <div
            data-testid="capture-quality"
            className="grid gap-2 rounded-md border border-input p-3 text-sm"
          >
            <div className="font-medium">{t("capture.quality_title")}</div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="grid gap-0.5">
                <span className="text-muted-foreground">
                  {t("capture.quality_crop_size")}
                </span>
                <span data-testid="capture-quality-size">
                  {quality.cropWidth} x {quality.cropHeight} px
                </span>
              </div>
              <div className="grid gap-0.5">
                <span className="text-muted-foreground">
                  {t("capture.quality_sharpness")}
                </span>
                <span data-testid="capture-quality-sharpness">
                  {quality.sharpness.toFixed(2)}
                </span>
              </div>
              <div className="grid gap-0.5">
                <span className="text-muted-foreground">
                  {t("capture.quality_detection_confidence")}
                </span>
                <span data-testid="capture-quality-confidence">
                  {quality.confidence === null
                    ? t("capture.quality_unknown")
                    : quality.confidence.toFixed(2)}
                </span>
              </div>
            </div>
            <div
              data-testid="capture-quality-status"
              className={
                qualityReport.status === "blocked"
                  ? "grid gap-1 text-danger"
                  : qualityReport.status === "warning"
                    ? "grid gap-1 text-warning"
                    : "grid gap-1 text-green-600"
              }
            >
              <div className="font-medium">
                {qualityReport.status === "blocked"
                  ? t("capture.quality_blocked")
                  : qualityReport.status === "warning"
                    ? t("capture.quality_warning")
                    : t("capture.quality_ok")}
              </div>
              {qualityReport.issues.length > 0 && (
                <ul className="list-disc pl-4">
                  {qualityReport.issues.map((issue) => (
                    <li key={`${issue.code}-${issue.severity}`}>
                      {issueMessage(issue)}
                    </li>
                  ))}
                </ul>
              )}
              {qualityReport.status === "warning" && (
                <div className="text-muted-foreground">
                  {t("capture.quality_risk_recorded")}
                </div>
              )}
            </div>
          </div>
        )}

        <div className="flex gap-2">
          {(["face", "plate"] as TrackedTargetKind[]).map((value) => (
            <button
              key={value}
              type="button"
              className={`flex-1 rounded-md border px-3 py-2 text-sm ${
                kind === value ? "border-primary bg-primary/10" : "border-input"
              }`}
              data-testid={`capture-kind-${value}`}
              onClick={() => {
                setKind(value);
                setKindChosen(true);
              }}
            >
              {t(`capture.${value}`)}
            </button>
          ))}
        </div>

        <div className="text-sm text-muted-foreground">
          {!kindChosen
            ? t("capture.choose_type")
            : recognizing
              ? t("capture.recognizing")
              : kind === "face"
                ? recognized && faceScore !== null
                  ? t("capture.face_result", {
                      name: faceName,
                      score: faceScore.toFixed(2),
                    })
                  : t("capture.face_no_match")
                : recognized && plateScore !== null
                  ? t("capture.plate_result", {
                      plate,
                      score: plateScore.toFixed(2),
                    })
                  : plateRejection
                    ? t(`capture.plate_reject_${plateRejection}`)
                    : t("capture.plate_no_match")}
        </div>

        {kindChosen && kind === "plate" && (
          <div
            data-testid="plate-host-verification"
            data-host-verified={
              candidateHost?.kind === "vehicle" ? "true" : "false"
            }
            className="text-xs text-muted-foreground"
          >
            {candidateHost?.kind === "vehicle"
              ? t("capture.plate_host_confirmed")
              : t("capture.plate_host_unverified")}
          </div>
        )}

        {kindChosen && kind === "face" && registrationRequired && (
          <div
            data-testid="face-samples"
            className="grid gap-2 rounded-md border border-input p-3 text-sm"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="grid gap-0.5">
                <span className="font-medium">
                  {t("capture.samples_title")}
                </span>
                <span className="text-xs text-muted-foreground">
                  {t("capture.samples_hint", {
                    min: FACE_SAMPLE_MIN,
                    max: FACE_SAMPLE_MAX,
                    count: samples.length,
                  })}
                </span>
              </div>
              <label
                className={`shrink-0 rounded-md border border-input px-2 py-1 text-xs ${
                  measuringSamples || samples.length >= FACE_SAMPLE_MAX
                    ? "cursor-not-allowed opacity-50"
                    : "cursor-pointer"
                }`}
              >
                {measuringSamples
                  ? t("capture.samples_loading")
                  : t("capture.add_sample")}
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  data-testid="add-face-samples"
                  className="hidden"
                  disabled={
                    measuringSamples || samples.length >= FACE_SAMPLE_MAX
                  }
                  onChange={(event) => {
                    void handleSampleFiles(event.target.files);
                    event.target.value = "";
                  }}
                />
              </label>
            </div>

            <div className="grid gap-2">
              {samples.map((sample, index) => (
                <div
                  key={sample.id}
                  data-testid="face-sample"
                  className="flex items-center gap-2 rounded-md border border-input p-2"
                >
                  {sample.previewUrl ? (
                    <img
                      src={sample.previewUrl}
                      alt=""
                      className="h-12 w-16 shrink-0 rounded object-cover"
                    />
                  ) : (
                    <span className="h-12 w-16 shrink-0 rounded bg-muted" />
                  )}
                  <div className="min-w-0 flex-1 text-xs">
                    <div className="font-medium">
                      {t("capture.sample_label", { index: index + 1 })}
                    </div>
                    <div>
                      {sample.width} x {sample.height} px
                    </div>
                    <div>
                      {t("capture.quality_sharpness")}{" "}
                      {sample.sharpness.toFixed(2)}
                    </div>
                  </div>
                  <span
                    data-testid="sample-status"
                    title={sample.report.issues.map(issueMessage).join("; ")}
                    className={
                      sample.report.status === "blocked"
                        ? "text-xs text-danger"
                        : sample.report.status === "warning"
                          ? "text-xs text-warning"
                          : "text-xs text-green-600"
                    }
                  >
                    {sample.report.status === "blocked"
                      ? t("capture.sample_status_blocked")
                      : sample.report.status === "warning"
                        ? t("capture.sample_status_warning")
                        : t("capture.sample_status_ok")}
                  </span>
                  <button
                    type="button"
                    data-testid="remove-sample"
                    aria-label={`${t("capture.remove_sample")} ${index + 1}`}
                    className="shrink-0 rounded border border-input px-2 py-1 text-xs"
                    onClick={() => removeSample(sample)}
                  >
                    {t("capture.remove_sample")}
                  </button>
                </div>
              ))}
            </div>

            {samples.length < FACE_SAMPLE_MIN && (
              <div
                data-testid="samples-required"
                className="text-xs text-warning"
              >
                {t("capture.samples_required", {
                  min: FACE_SAMPLE_MIN,
                  max: FACE_SAMPLE_MAX,
                })}
              </div>
            )}

            {sampleError && (
              <div data-testid="sample-error" className="text-xs text-danger">
                {sampleError}
              </div>
            )}
          </div>
        )}

        {kindChosen &&
          (kind === "face" ? (
            <label className="grid gap-1 text-sm">
              <span>{t("capture.face_name")}</span>
              <input
                className={inputClass}
                value={faceName}
                onChange={(e) => setFaceName(e.target.value)}
              />
            </label>
          ) : (
            <>
              <label className="grid gap-1 text-sm">
                <span>{t("capture.plate_pattern")}</span>
                <input
                  className={inputClass}
                  value={plate}
                  onChange={(e) => setPlate(e.target.value.toUpperCase())}
                />
              </label>
              <label className="grid gap-1 text-sm">
                <span>{t("capture.match_mode")}</span>
                <select
                  className={inputClass}
                  value={matchMode}
                  onChange={(e) =>
                    setMatchMode(e.target.value as TrackedTargetMatchMode)
                  }
                >
                  <option value="exact">{t("capture.exact")}</option>
                  <option value="fuzzy">{t("capture.fuzzy")}</option>
                </select>
              </label>
              {matchMode === "fuzzy" && (
                <label className="grid gap-1 text-sm">
                  <span>{t("capture.match_distance")}</span>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    className={inputClass}
                    value={matchDistance}
                    onChange={(e) => setMatchDistance(e.target.value)}
                  />
                </label>
              )}
            </>
          ))}

        <label className="grid gap-1 text-sm">
          <span>{t("capture.target_name")}</span>
          <input
            className={inputClass}
            value={targetName}
            onChange={(e) => setTargetName(e.target.value)}
          />
        </label>

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={allCameras}
            onChange={(e) => setAllCameras(e.target.checked)}
          />
          {t("page.all_cameras")}
        </label>

        <label className="grid gap-1 text-sm">
          <span>{t("capture.cooldown")}</span>
          <input
            type="number"
            min={0}
            className={inputClass}
            value={cooldown}
            onChange={(e) => setCooldown(e.target.value)}
          />
        </label>

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={notify}
            onChange={(e) => setNotify(e.target.checked)}
          />
          {t("capture.notify")}
        </label>

        <label className="grid gap-1 text-sm">
          <span>{t("capture.notes")}</span>
          <textarea
            className={inputClass}
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>

        {error && <div className="text-sm text-danger">{error}</div>}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            className="rounded-md border border-input px-3 py-2 text-sm"
            onClick={() => onOpenChange(false)}
          >
            {t("capture.close")}
          </button>
          <button
            type="button"
            disabled={
              saving ||
              recognizing ||
              measuringSamples ||
              !kindChosen ||
              !imageFile ||
              !samplesValid ||
              framesInsufficient ||
              qualityReport?.status === "blocked" ||
              (kind === "face" && faceName.trim().toLowerCase() === "unknown")
            }
            className="rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-50"
            onClick={() => void handleSave()}
          >
            {saving ? t("capture.saving") : t("capture.save")}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
