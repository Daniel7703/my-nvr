import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { LuActivity } from "react-icons/lu";

import { useDocDomain } from "@/hooks/use-doc-domain";
import type { FrigateConfig } from "@/types/frigateConfig";
import {
  buildTargetDiagnostics,
  type TargetDiagnosticRisk,
  type TargetDiagnosticRiskCode,
} from "@/utils/targetDiagnostics";

type TargetDiagnosticsPanelProps = {
  config: FrigateConfig;
  isAdmin: boolean;
};

function riskConfigPage(
  code: TargetDiagnosticRiskCode,
  camera: string,
): string | null {
  const cameraParam = `camera=${encodeURIComponent(camera)}`;

  switch (code) {
    case "detect_disabled":
    case "low_detect_resolution":
      return `/settings?page=cameraDetect&${cameraParam}`;
    case "face_global_disabled":
      return "/settings?page=integrationFaceRecognition";
    case "face_camera_disabled":
      return `/settings?page=cameraFaceRecognition&${cameraParam}`;
    case "lpr_global_disabled":
      return "/settings?page=integrationLpr";
    case "lpr_camera_disabled":
      return `/settings?page=cameraLpr&${cameraParam}`;
    default:
      return null;
  }
}

function riskDocsPath(code: TargetDiagnosticRiskCode): string | null {
  switch (code) {
    case "face_small_target_reference":
    case "plate_small_target_reference":
    case "night_imaging":
    case "low_detect_resolution":
      return "/usage/tracked-targets#night-tuning";
    default:
      return null;
  }
}

function StatusValue({ enabled }: { enabled: boolean }) {
  const { t } = useTranslation(["views/trackedTargets"]);

  return (
    <span
      className={
        enabled
          ? "rounded bg-green-500/20 px-2 py-0.5 text-xs text-green-600"
          : "rounded bg-muted px-2 py-0.5 text-xs text-muted-foreground"
      }
    >
      {enabled ? t("page.diagnostics.enabled") : t("page.diagnostics.disabled")}
    </span>
  );
}

export default function TargetDiagnosticsPanel({
  config,
  isAdmin,
}: TargetDiagnosticsPanelProps) {
  const { t } = useTranslation(["views/trackedTargets"]);
  const { getLocaleDocUrl } = useDocDomain();
  const diagnostics = useMemo(() => buildTargetDiagnostics(config), [config]);
  const [selectedCamera, setSelectedCamera] = useState("");

  const active =
    diagnostics.find((entry) => entry.camera === selectedCamera) ??
    diagnostics[0];

  if (!active) {
    return null;
  }

  const warningCount = active.risks.filter(
    (risk) => risk.severity === "warning",
  ).length;

  const riskParams = (risk: TargetDiagnosticRisk) => ({
    pixels: risk.pixels ?? 0,
    area: risk.area ?? 0,
    threshold: risk.threshold ?? 0,
    width: risk.width ?? 0,
    height: risk.height ?? 0,
  });

  return (
    <details
      data-testid="target-diagnostics"
      className="rounded-lg border bg-card"
    >
      <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 p-3">
        <span className="flex items-center gap-2 font-medium">
          <LuActivity className="size-4" />
          {t("page.diagnostics.title")}
        </span>
        <span
          data-testid="diagnostics-risk-count"
          className={
            warningCount > 0
              ? "rounded bg-warning/15 px-2 py-0.5 text-xs text-warning"
              : "rounded bg-green-500/15 px-2 py-0.5 text-xs text-green-600"
          }
        >
          {warningCount > 0
            ? t("page.diagnostics.risk_count", { count: warningCount })
            : t("page.diagnostics.no_risks")}
        </span>
      </summary>

      <div className="flex flex-col gap-4 border-t p-3">
        <p
          data-testid="diagnostics-read-only"
          className="text-xs text-muted-foreground"
        >
          {t("page.diagnostics.read_only")}
        </p>

        <label className="flex max-w-xs flex-col gap-1 text-sm">
          {t("page.diagnostics.camera")}
          <select
            data-testid="diagnostics-camera"
            className="rounded-md border border-input bg-background px-3 py-2 text-sm"
            value={active.camera}
            onChange={(event) => setSelectedCamera(event.target.value)}
          >
            {diagnostics.map((entry) => (
              <option key={entry.camera} value={entry.camera}>
                {entry.friendlyName}
              </option>
            ))}
          </select>
        </label>

        <div className="grid gap-3 md:grid-cols-3">
          <section className="rounded-md border p-3">
            <h3 className="mb-2 text-sm font-semibold">
              {t("page.diagnostics.detect_title")}
            </h3>
            <dl className="space-y-1 text-sm">
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">
                  {t("page.diagnostics.resolution")}
                </dt>
                <dd data-testid="diagnostics-resolution">
                  {active.detect.width} x {active.detect.height}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">
                  {t("page.diagnostics.frame_rate")}
                </dt>
                <dd>{active.detect.fps} fps</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">
                  {t("page.diagnostics.status")}
                </dt>
                <dd>
                  <StatusValue enabled={active.detect.enabled} />
                </dd>
              </div>
            </dl>
          </section>

          <section className="rounded-md border p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">
                {t("page.diagnostics.face_title")}
              </h3>
              <StatusValue enabled={active.face.enabled} />
            </div>
            <dl className="space-y-1 text-sm">
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">
                  {t("page.diagnostics.global")}
                </dt>
                <dd>
                  <StatusValue enabled={active.face.globalEnabled} />
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">
                  {t("page.diagnostics.camera_level")}
                </dt>
                <dd>
                  <StatusValue enabled={active.face.cameraEnabled} />
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">
                  {t("page.diagnostics.min_area")}
                </dt>
                <dd>
                  {active.face.cameraMinArea} px2
                  <span className="ml-1 text-xs text-muted-foreground">
                    ({t("page.diagnostics.global")} {active.face.globalMinArea})
                  </span>
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">
                  {t("page.diagnostics.recognition_threshold")}
                </dt>
                <dd>{active.face.recognitionThreshold.toFixed(2)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">
                  {t("page.diagnostics.unknown_score")}
                </dt>
                <dd>{active.face.unknownScore.toFixed(2)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">
                  {t("page.diagnostics.min_faces")}
                </dt>
                <dd>{active.face.minFaces}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">
                  {t("page.diagnostics.blur_filter")}
                </dt>
                <dd>
                  {active.face.blurConfidenceFilter
                    ? t("page.diagnostics.enabled")
                    : t("page.diagnostics.disabled")}
                </dd>
              </div>
            </dl>
          </section>

          <section className="rounded-md border p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">
                {t("page.diagnostics.plate_title")}
              </h3>
              <StatusValue enabled={active.plate.enabled} />
            </div>
            <dl className="space-y-1 text-sm">
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">
                  {t("page.diagnostics.global")}
                </dt>
                <dd>
                  <StatusValue enabled={active.plate.globalEnabled} />
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">
                  {t("page.diagnostics.camera_level")}
                </dt>
                <dd>
                  <StatusValue enabled={active.plate.cameraEnabled} />
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">
                  {t("page.diagnostics.min_area")}
                </dt>
                <dd>
                  {active.plate.cameraMinArea} px2
                  <span className="ml-1 text-xs text-muted-foreground">
                    ({t("page.diagnostics.global")} {active.plate.globalMinArea}
                    )
                  </span>
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">
                  {t("page.diagnostics.recognition_threshold")}
                </dt>
                <dd>{active.plate.recognitionThreshold.toFixed(2)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">
                  {t("page.diagnostics.enhancement")}
                </dt>
                <dd>
                  {active.plate.enhancement}
                  <span className="ml-1 text-xs text-muted-foreground">
                    ({t("page.diagnostics.global")}{" "}
                    {active.plate.globalEnhancement})
                  </span>
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">
                  {t("page.diagnostics.format")}
                </dt>
                <dd className="font-mono text-xs">
                  {active.plate.format ?? t("page.diagnostics.not_set")}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">
                  {t("page.diagnostics.match_distance")}
                </dt>
                <dd>{active.plate.matchDistance}</dd>
              </div>
            </dl>
          </section>
        </div>

        <section className="rounded-md border p-3">
          <h3 className="mb-2 text-sm font-semibold">
            {t("page.diagnostics.reference_title", {
              width: active.detect.width,
              height: active.detect.height,
            })}
          </h3>
          <div className="overflow-x-auto">
            <table
              data-testid="diagnostics-reference"
              className="w-full text-left text-sm"
            >
              <thead className="text-muted-foreground">
                <tr>
                  <th className="py-1 pr-3">
                    {t("page.diagnostics.reference_height")}
                  </th>
                  <th className="py-1 pr-3">
                    {t("page.diagnostics.reference_pixels")}
                  </th>
                  <th className="py-1">
                    {t("page.diagnostics.reference_area")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {active.references.map((reference) => (
                  <tr key={reference.percent} className="border-t">
                    <td className="py-1 pr-3">{reference.percent}%</td>
                    <td className="py-1 pr-3">{reference.pixels} px</td>
                    <td className="py-1">{reference.area} px2</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section>
          <h3 className="mb-2 text-sm font-semibold">
            {t("page.diagnostics.risks_title")}
          </h3>
          {active.risks.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("page.diagnostics.no_risks")}
            </p>
          ) : (
            <ul className="space-y-2" data-testid="diagnostics-risk-list">
              {active.risks.map((risk) => {
                const configPage = riskConfigPage(risk.code, active.camera);
                const docsPath = riskDocsPath(risk.code);

                return (
                  <li
                    key={risk.code}
                    data-testid="diagnostic-risk"
                    data-risk-code={risk.code}
                    className={
                      risk.severity === "warning"
                        ? "rounded-md border border-warning/40 bg-warning/10 p-2 text-sm"
                        : "rounded-md border bg-muted/30 p-2 text-sm"
                    }
                  >
                    <p>
                      {t(
                        `page.diagnostics.risks.${risk.code}`,
                        riskParams(risk),
                      )}
                    </p>
                    <div className="mt-1 flex flex-wrap gap-3 text-xs">
                      {configPage && isAdmin && (
                        <Link
                          to={configPage}
                          data-testid={`diagnostic-config-${risk.code}`}
                          className="text-primary underline"
                        >
                          {t("page.diagnostics.open_config")}
                        </Link>
                      )}
                      {docsPath && (
                        <a
                          href={getLocaleDocUrl(docsPath)}
                          target="_blank"
                          rel="noreferrer"
                          data-testid={`diagnostic-docs-${risk.code}`}
                          className="text-primary underline"
                        >
                          {t("page.diagnostics.open_docs")}
                        </a>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </details>
  );
}
