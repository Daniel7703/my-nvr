import { useTranslation } from "react-i18next";

export default function PhoneCameraLimits() {
  const { t } = useTranslation(["views/settings"]);

  return (
    <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
      <p className="mb-2 font-medium">{t("phoneCamera.limitsTitle")}</p>
      <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
        <li>{t("phoneCamera.limits.foreground")}</li>
        <li>{t("phoneCamera.limits.background")}</li>
        <li>{t("phoneCamera.limits.tls")}</li>
        <li>{t("phoneCamera.limits.webrtc")}</li>
        <li>{t("phoneCamera.limits.h264")}</li>
      </ul>
    </div>
  );
}
