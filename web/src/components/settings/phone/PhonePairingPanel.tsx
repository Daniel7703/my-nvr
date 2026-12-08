import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { LuCopy, LuExternalLink } from "react-icons/lu";

import { Button } from "@/components/ui/button";
import { formatUnixTimestampToDateTime } from "@/utils/dateUtil";
import type { PhoneCameraPairingResponse } from "@/types/phoneCamera";
import PhoneCameraLimits from "./PhoneCameraLimits";
import { pairingLink } from "./phoneUtils";

type PhonePairingPanelProps = {
  pairing: PhoneCameraPairingResponse;
  onDone: () => void;
  onManage?: () => void;
  doneLabel?: string;
  manageLabel?: string;
  showLimits?: boolean;
};

export default function PhonePairingPanel({
  pairing,
  onDone,
  onManage,
  doneLabel,
  manageLabel,
  showLimits = true,
}: PhonePairingPanelProps) {
  const { t } = useTranslation(["views/settings"]);

  const handleCopy = useCallback(
    async (text: string) => {
      try {
        await navigator.clipboard.writeText(text);
        toast.success(t("phoneCamera.copied"));
      } catch {
        toast.error(t("phoneCamera.copyError"));
      }
    },
    [t],
  );

  const link = pairingLink(pairing.camera.camera, pairing.pairing_code);

  return (
    <div className="space-y-4" data-testid="phone-pairing-panel">
      <div>
        <h3 className="font-medium">{t("phoneCamera.pairingTitle")}</h3>
        <p className="text-sm text-muted-foreground">
          {t("phoneCamera.pairingDescription")}
        </p>
      </div>

      <div className="space-y-2 rounded-lg bg-secondary p-4">
        <p className="text-sm text-muted-foreground">
          {t("phoneCamera.pairingCode")}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <code className="text-2xl font-semibold tracking-[0.2em]">
            {pairing.pairing_code}
          </code>
          <Button
            size="sm"
            variant="outline"
            className="flex items-center gap-1"
            onClick={() => handleCopy(pairing.pairing_code)}
          >
            <LuCopy className="h-4 w-4" />
            {t("phoneCamera.copyCode")}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          {t("phoneCamera.pairingCodeExpires", {
            time: formatUnixTimestampToDateTime(pairing.pairing_expires_at),
          })}
        </p>
      </div>

      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">
          {t("phoneCamera.pairingLink")}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <code className="min-w-0 flex-1 break-all rounded bg-secondary p-2 text-xs">
            {link}
          </code>
          <Button
            size="sm"
            variant="outline"
            className="flex items-center gap-1"
            onClick={() => handleCopy(link)}
          >
            <LuCopy className="h-4 w-4" />
            {t("phoneCamera.copyLink")}
          </Button>
        </div>
      </div>

      <Button
        variant="select"
        className="flex items-center gap-2"
        onClick={() => window.open(link, "_blank", "noopener,noreferrer")}
      >
        <LuExternalLink className="h-4 w-4" />
        {t("phoneCamera.openPairingPage")}
      </Button>

      {showLimits && <PhoneCameraLimits />}

      <div className="flex justify-end gap-2">
        {onManage && (
          <Button variant="ghost" onClick={onManage}>
            {manageLabel ?? t("phoneCamera.manage")}
          </Button>
        )}
        <Button variant="select" onClick={onDone}>
          {doneLabel ?? t("phoneCamera.done")}
        </Button>
      </div>
    </div>
  );
}
