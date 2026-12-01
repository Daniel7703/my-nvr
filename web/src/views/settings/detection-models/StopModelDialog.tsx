import { useEffect, useState } from "react";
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
import { Badge } from "@/components/ui/badge";
import ActivityIndicator from "@/components/indicators/activity-indicator";
import { DEFAULT_SCENE } from "@/utils/modelUtil";

type StopModelDialogProps = {
  open: boolean;
  scene: string | null;
  cameras: string[];
  onClose: () => void;
  onConfirm: (scene: string) => Promise<boolean>;
};

export function StopModelDialog({
  open,
  scene,
  cameras,
  onClose,
  onConfirm,
}: StopModelDialogProps) {
  const { t } = useTranslation(["views/settings"]);
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setStopping(false);
      setError(null);
    }
  }, [open, scene]);

  const handleConfirm = async () => {
    if (!scene || stopping) {
      return;
    }

    setStopping(true);
    setError(null);

    try {
      const stopped = await onConfirm(scene);

      if (stopped) {
        onClose();
      } else {
        setError(t("detectionModels.manage.stopDialog.failed"));
      }
    } catch {
      setError(t("detectionModels.manage.stopDialog.failed"));
    } finally {
      setStopping(false);
    }
  };

  const isDefault = scene === DEFAULT_SCENE;

  return (
    <AlertDialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !stopping) {
          onClose();
        }
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t("detectionModels.manage.stopDialog.title", { scene })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t("detectionModels.manage.stopDialog.description")}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="space-y-4">
          {isDefault ? (
            <Alert>
              <AlertTitle>
                {t("detectionModels.manage.stopDialog.defaultTitle")}
              </AlertTitle>
              <AlertDescription>
                {t("detectionModels.manage.stopDialog.defaultWarning")}
              </AlertDescription>
            </Alert>
          ) : null}

          <div className="space-y-2">
            <p className="text-sm font-medium">
              {t("detectionModels.manage.stopDialog.affectedCameras")}
            </p>
            {cameras.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {cameras.map((camera) => (
                  <Badge key={camera} variant="secondary">
                    {camera}
                  </Badge>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                {t("detectionModels.manage.stopDialog.noAffectedCameras")}
              </p>
            )}
          </div>

          <Alert>
            <AlertTitle>
              {t("detectionModels.manage.stopDialog.pauseTitle")}
            </AlertTitle>
            <AlertDescription>
              {t("detectionModels.manage.stopDialog.pauseNotice")}
            </AlertDescription>
          </Alert>

          <p className="text-sm text-muted-foreground">
            {t("detectionModels.manage.stopDialog.reassignHint")}
          </p>

          {error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel disabled={stopping}>
            {t("detectionModels.manage.stopDialog.cancel")}
          </AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            disabled={stopping}
            onClick={(event) => {
              event.preventDefault();
              void handleConfirm();
            }}
          >
            {stopping ? (
              <ActivityIndicator className="w-auto" size={16} />
            ) : null}
            {t("detectionModels.manage.stopDialog.confirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
