import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import ActivityIndicator from "@/components/indicators/activity-indicator";
import {
  deleteDetectionModel,
  getDetectionModelError,
} from "@/api/detectionModels";
import type {
  DetectionModelAsset,
  DetectionModelErrorDetails,
} from "@/types/detectionModels";
import {
  getAssetReferencedCameras,
  getAssetScenes,
} from "@/types/detectionModels";

type DeleteModelDialogProps = {
  open: boolean;
  asset: DetectionModelAsset | null;
  onClose: () => void;
  onDeleted: (asset: DetectionModelAsset) => void;
};

export default function DeleteModelDialog({
  open,
  asset,
  onClose,
  onDeleted,
}: DeleteModelDialogProps) {
  const { t } = useTranslation(["views/settings", "common"]);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<DetectionModelErrorDetails | null>(
    null,
  );

  useEffect(() => {
    if (open) {
      setDeleting(false);
      setError(null);
      setConflict(null);
    }
  }, [open]);

  const configuredScenes = useMemo(
    () => conflict?.configuredScenes ?? getAssetScenes(asset ?? undefined),
    [asset, conflict?.configuredScenes],
  );
  const referencedCameras = useMemo(
    () =>
      conflict?.referencedCameras ??
      getAssetReferencedCameras(asset ?? undefined),
    [asset, conflict?.referencedCameras],
  );
  const isProtected =
    configuredScenes.length > 0 || referencedCameras.length > 0;
  const isPlus = !!asset && asset.source === "plus";

  const handleDelete = useCallback(async () => {
    if (!asset || isProtected) {
      return;
    }

    setDeleting(true);
    setError(null);

    try {
      await deleteDetectionModel(asset.model_id);
      onDeleted(asset);
    } catch (deleteError) {
      const details = getDetectionModelError(deleteError);
      setConflict(details);
      setError(details.message ?? t("detectionModels.manage.delete.failed"));
    } finally {
      setDeleting(false);
    }
  }, [asset, isProtected, onDeleted, t]);

  return (
    <AlertDialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !deleting) {
          onClose();
        }
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t("detectionModels.manage.delete.title")}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t("detectionModels.manage.delete.description", {
              model:
                asset?.original_filename ??
                asset?.model_file ??
                asset?.model_id ??
                "",
            })}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="space-y-3">
          {isPlus ? (
            <Alert variant="destructive">
              <AlertTitle>
                {t("detectionModels.manage.delete.plusTitle")}
              </AlertTitle>
              <AlertDescription>
                {t("detectionModels.manage.delete.plusDescription")}
              </AlertDescription>
            </Alert>
          ) : null}

          {isProtected ? (
            <Alert variant="destructive">
              <AlertTitle>
                {t("detectionModels.manage.delete.configuredTitle")}
              </AlertTitle>
              <AlertDescription>
                {t("detectionModels.manage.delete.configuredDescription", {
                  scenes: configuredScenes.join(", "),
                })}
              </AlertDescription>
            </Alert>
          ) : null}

          {referencedCameras.length > 0 ? (
            <Alert variant="destructive">
              <AlertTitle>
                {t("detectionModels.manage.delete.referencedTitle")}
              </AlertTitle>
              <AlertDescription>
                {t("detectionModels.manage.delete.referencedDescription", {
                  cameras: referencedCameras.join(", "),
                })}
              </AlertDescription>
            </Alert>
          ) : null}

          {error ? (
            <Alert variant="destructive">
              <AlertTitle>
                {t("detectionModels.manage.delete.failedTitle")}
              </AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel disabled={deleting}>
            {t("button.cancel", { ns: "common" })}
          </AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            disabled={deleting || isProtected || isPlus}
            onClick={(event) => {
              // keep the dialog open while the request is in flight
              event.preventDefault();
              void handleDelete();
            }}
          >
            {deleting ? (
              <ActivityIndicator className="w-auto" size={16} />
            ) : null}
            {t("detectionModels.manage.delete.confirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
