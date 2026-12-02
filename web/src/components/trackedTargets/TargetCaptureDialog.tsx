import { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { useTranslation } from "react-i18next";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  TrackedTargetKind,
  TrackedTargetMatchMode,
} from "@/types/trackedTarget";

type TargetCaptureDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  camera: string;
  imageFile: File | null;
  previewUrl?: string;
  onCreated: () => void;
};

const inputClass =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-sm";

export default function TargetCaptureDialog({
  open,
  onOpenChange,
  camera,
  imageFile,
  previewUrl,
  onCreated,
}: TargetCaptureDialogProps) {
  const { t } = useTranslation(["views/trackedTargets"]);

  const [kind, setKind] = useState<TrackedTargetKind>("face");
  const [recognizing, setRecognizing] = useState(false);
  const [recognized, setRecognized] = useState(false);
  const [faceName, setFaceName] = useState("");
  const [faceScore, setFaceScore] = useState<number | null>(null);
  const [plate, setPlate] = useState("");
  const [plateScore, setPlateScore] = useState<number | null>(null);
  const [matchMode, setMatchMode] = useState<TrackedTargetMatchMode>("exact");
  const [matchDistance, setMatchDistance] = useState("");
  const [targetName, setTargetName] = useState("");
  const [allCameras, setAllCameras] = useState(false);
  const [cooldown, setCooldown] = useState("60");
  const [notify, setNotify] = useState(true);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    setKind("face");
    setRecognized(false);
    setFaceName("");
    setFaceScore(null);
    setPlate("");
    setPlateScore(null);
    setMatchMode("exact");
    setMatchDistance("");
    setTargetName("");
    setAllCameras(false);
    setCooldown("60");
    setNotify(true);
    setNotes("");
    setError(null);
  }, [open]);

  const recognize = useCallback(async () => {
    if (!imageFile) {
      return;
    }

    setRecognizing(true);
    setRecognized(false);
    setError(null);

    const formData = new FormData();
    formData.append("file", imageFile);

    try {
      if (kind === "face") {
        const response = await axios.post("faces/recognize", formData);

        if (response.data?.success && response.data.face_name) {
          setFaceName(response.data.face_name);
          setTargetName(response.data.face_name);
          setFaceScore(
            typeof response.data.score === "number"
              ? response.data.score
              : null,
          );
          setRecognized(true);
        }
      } else {
        const response = await axios.post(
          `lpr/recognize_plate?camera=${encodeURIComponent(camera)}`,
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
          setRecognized(true);
        }
      }
    } catch {
      // Leave the manual input path available when recognition is unavailable.
    } finally {
      setRecognizing(false);
    }
  }, [camera, imageFile, kind]);

  useEffect(() => {
    if (open) {
      void recognize();
    }
  }, [open, recognize]);

  const handleSave = useCallback(async () => {
    setError(null);

    if (kind === "face" && !faceName.trim()) {
      setError(t("capture.name_required"));
      return;
    }

    if (kind === "plate" && !plate.trim()) {
      setError(t("capture.plate_required"));
      return;
    }

    if (!imageFile) {
      return;
    }

    setSaving(true);

    try {
      if (kind === "face") {
        const formData = new FormData();
        formData.append("file", imageFile);

        try {
          await axios.post(
            `faces/${encodeURIComponent(faceName.trim())}/register`,
            formData,
          );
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
        notes: notes.trim() || null,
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
    camera,
    cooldown,
    faceName,
    imageFile,
    kind,
    matchDistance,
    matchMode,
    notes,
    notify,
    onCreated,
    onOpenChange,
    plate,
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

        <div className="flex gap-2">
          {(["face", "plate"] as TrackedTargetKind[]).map((value) => (
            <button
              key={value}
              type="button"
              className={`flex-1 rounded-md border px-3 py-2 text-sm ${
                kind === value ? "border-primary bg-primary/10" : "border-input"
              }`}
              onClick={() => setKind(value)}
            >
              {t(`capture.${value}`)}
            </button>
          ))}
        </div>

        <div className="text-sm text-muted-foreground">
          {recognizing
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
                : t("capture.plate_no_match")}
        </div>

        {kind === "face" ? (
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
        )}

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
            disabled={saving || recognizing || !imageFile}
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
