import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import useSWR from "swr";
import { useWsMessageSubscribe } from "@/api/ws";
import ActivityIndicator from "@/components/indicators/activity-indicator";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useTimezone } from "@/hooks/use-date-utils";
import { CameraConfig, FrigateConfig } from "@/types/frigateConfig";
import { FlowSummary } from "@/types/flow";
import { LuTriangleAlert } from "react-icons/lu";

type FlowDebugPanelProps = {
  cameraConfig: CameraConfig;
};

const REFRESH_INTERVAL_MS = 5000;

// Keep the function identity stable: SWR restarts its refresh timer whenever
// this option changes, so an inline arrow would reset the timer on every
// render and polling would never fire.
const flowRefreshInterval = () => (document.hidden ? 0 : REFRESH_INTERVAL_MS);

export default function FlowDebugPanel({ cameraConfig }: FlowDebugPanelProps) {
  const { t, i18n } = useTranslation(["components/camera"]);
  const { data: config } = useSWR<FrigateConfig>("config", {
    revalidateOnFocus: false,
  });
  const timezone = useTimezone(config);

  const [hourStart, setHourStart] = useState(
    () => Math.floor(Date.now() / 3600000) * 3600,
  );

  useEffect(() => {
    const updateHour = () => {
      setHourStart(Math.floor(Date.now() / 3600000) * 3600);
    };
    const interval = window.setInterval(updateHour, 30000);
    document.addEventListener("visibilitychange", updateHour);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", updateHour);
    };
  }, []);

  const flowCounting = cameraConfig.flow_counting;
  const enabledLines = useMemo(
    () => (flowCounting?.lines ?? []).filter((line) => line.enabled),
    [flowCounting],
  );

  const summaryKey =
    enabledLines.length > 0
      ? [
          "flow/summary",
          {
            camera: cameraConfig.name,
            start: hourStart,
            end: hourStart + 3600,
            bucket: "hour",
            timezone,
          },
        ]
      : null;

  const {
    data: summary,
    error,
    isLoading,
    mutate,
  } = useSWR<FlowSummary>(summaryKey, {
    refreshInterval: flowRefreshInterval,
  });

  // Counts are written in batches roughly once per second and pushed over
  // the websocket, so refetch as soon as this camera reports a new count
  // instead of waiting for the next poll.
  useWsMessageSubscribe((message) => {
    if (message.topic !== "flow_counting") {
      return;
    }

    const payload = message.payload as { camera?: string } | null;
    if (payload?.camera !== cameraConfig.name) {
      return;
    }

    void mutate();
  });

  const counts = useMemo(() => {
    const result = new Map<string, number>();
    for (const item of summary?.totals ?? []) {
      // Totals are per label, so sum every label on the line and direction.
      const key = `${item.line}|${item.direction}`;
      result.set(key, (result.get(key) ?? 0) + item.count);
    }
    return result;
  }, [summary]);

  const rangeLabel = useMemo(() => {
    const formatter = new Intl.DateTimeFormat(i18n.language, {
      hour: "numeric",
      minute: "2-digit",
    });
    return [
      formatter.format(new Date(hourStart * 1000)),
      formatter.format(new Date((hourStart + 3600) * 1000)),
    ].join(" - ");
  }, [hourStart, i18n.language]);

  return (
    <Card className="mt-2" data-testid="flow-debug-panel">
      <CardHeader className="py-3">
        <CardTitle className="flex flex-wrap items-baseline gap-2 text-base">
          <span>{t("debug.flowPanel.title")}</span>
          <span className="text-xs font-normal text-secondary-foreground">
            {rangeLabel}
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="pt-0">
        {!flowCounting?.enabled && (
          <div className="mb-3 rounded-md bg-warning/10 px-3 py-2 text-sm text-warning">
            {t("debug.flowPanel.disabled")}
          </div>
        )}
        {enabledLines.length === 0 ? (
          <div className="py-2 text-sm text-secondary-foreground">
            <div>{t("debug.flowPanel.noLines.title")}</div>
            <div>{t("debug.flowPanel.noLines.description")}</div>
          </div>
        ) : isLoading ? (
          <div className="flex justify-center py-4">
            <ActivityIndicator />
          </div>
        ) : error ? (
          <div className="flex flex-col items-start gap-2 py-2">
            <div className="flex items-center gap-2 text-sm text-danger">
              <LuTriangleAlert className="size-4" />
              {t("debug.flowPanel.loadFailed")}
            </div>
            <Button size="sm" variant="secondary" onClick={() => mutate()}>
              {t("debug.flowPanel.retry")}
            </Button>
          </div>
        ) : (
          <div className="grid gap-2 md:grid-cols-2 lg:grid-cols-3">
            {enabledLines.map((line) => (
              <div
                key={line.name}
                className="rounded-md bg-background_alt px-3 py-2"
              >
                <div className="mb-1 text-sm font-medium">{line.name}</div>
                <div className="flex gap-4">
                  {[line.forward, line.reverse].map((direction) => (
                    <div key={direction} className="flex items-baseline gap-1">
                      <span className="text-xs text-secondary-foreground">
                        {direction}
                      </span>
                      <span
                        className="text-lg font-semibold"
                        data-testid={`flow-debug-count-${line.name}-${direction}`}
                      >
                        {counts.get(`${line.name}|${direction}`) ?? 0}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
