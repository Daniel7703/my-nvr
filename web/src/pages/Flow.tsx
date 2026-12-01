import { ReactNode, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import useSWR from "swr";
import { useWsMessageSubscribe } from "@/api/ws";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { CalendarRangeFilterButton } from "@/components/filter/CalendarFilterButton";
import ActivityIndicator from "@/components/indicators/activity-indicator";
import { FrigateConfig } from "@/types/frigateConfig";
import { FlowLine, FlowLinesResponse, FlowSummary } from "@/types/flow";
import { useTimezone } from "@/hooks/use-date-utils";
import { useDateLocale } from "@/hooks/use-date-locale";
import { formatUnixTimestampToDateTime } from "@/utils/dateUtil";
import { DateRange } from "react-day-picker";
import Chart from "react-apexcharts";
import { ApexOptions } from "apexcharts";
import { LuChartNoAxesColumn, LuTriangleAlert } from "react-icons/lu";

const REFRESH_INTERVAL_MS = 5000;

// Keep the function identity stable: SWR restarts its refresh timer whenever
// this option changes, so an inline arrow would reset the timer on every
// render and polling would never fire.
const flowRefreshInterval = () => (document.hidden ? 0 : REFRESH_INTERVAL_MS);

// The websocket wire format wraps payloads as objects for unrestricted
// sessions and as JSON strings for camera-scoped sessions. Accept both.
function flowPayloadCamera(payload: unknown): string | undefined {
  if (typeof payload === "string") {
    try {
      payload = JSON.parse(payload);
    } catch {
      return undefined;
    }
  }

  if (!payload || typeof payload !== "object") {
    return undefined;
  }

  return (payload as { camera?: string }).camera;
}

export default function Flow() {
  const { t } = useTranslation(["views/flow"]);
  const { data: config } = useSWR<FrigateConfig>("config", {
    revalidateOnFocus: false,
  });
  const {
    data: linesResponse,
    error: linesError,
    isLoading: linesLoading,
  } = useSWR<FlowLinesResponse>("flow/lines");

  const [camera, setCamera] = useState<string>();
  const [line, setLine] = useState<string>();
  const [direction, setDirection] = useState<string>("all");
  const [bucket, setBucket] = useState<"hour" | "day">("hour");
  const [range, setRange] = useState<DateRange>();

  const timezone = useTimezone(config);
  const locale = useDateLocale();
  const timeFormat = useMemo(
    () => t("time.formattedTimestampHourMinute.24hour", { ns: "common" }),
    [t],
  );
  const dayFormat = useMemo(
    () => t("time.formattedTimestampMonthDay", { ns: "common" }),
    [t],
  );

  useEffect(() => {
    document.title = t("documentTitle");
  }, [t]);

  const cameras = useMemo(() => {
    const seen = new Set<string>();
    const result: string[] = [];
    for (const item of linesResponse?.lines ?? []) {
      if (!item.enabled || seen.has(item.camera)) {
        continue;
      }
      seen.add(item.camera);
      result.push(item.camera);
    }
    return result;
  }, [linesResponse]);

  const cameraLines = useMemo(
    () =>
      (linesResponse?.lines ?? []).filter(
        (item) => item.enabled && item.camera === camera,
      ),
    [linesResponse, camera],
  );

  const selectedLine = useMemo<FlowLine | undefined>(
    () => cameraLines.find((item) => item.name === line),
    [cameraLines, line],
  );

  useEffect(() => {
    if (!camera && cameras.length > 0) {
      setCamera(cameras[0]);
    }
  }, [camera, cameras]);

  useEffect(() => {
    if (cameraLines.length === 0) {
      setLine(undefined);
      return;
    }

    if (!cameraLines.some((item) => item.name === line)) {
      setLine(cameraLines[0].name);
    }
  }, [cameraLines, line]);

  const rangeParams = useMemo(() => {
    if (range?.from) {
      const start = new Date(range.from).setHours(0, 0, 0, 0) / 1000;
      const end =
        new Date(range.to ?? range.from).setHours(23, 59, 59, 999) / 1000;
      return { start, end };
    }

    // Leave the window open so each poll asks for the latest 24 hours instead
    // of pinning the range to whenever this page first mounted.
    return {};
  }, [range]);

  const summaryKey =
    camera && line
      ? [
          "flow/summary",
          {
            camera,
            line,
            direction: direction === "all" ? undefined : direction,
            ...rangeParams,
            bucket,
            timezone,
          },
        ]
      : null;

  const {
    data: summary,
    error: summaryError,
    isLoading: summaryLoading,
    mutate: mutateSummary,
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

    if (flowPayloadCamera(message.payload) !== camera) {
      return;
    }

    void mutateSummary();
  });

  const directions = useMemo(() => {
    if (!selectedLine) {
      return [];
    }

    return [selectedLine.forward, selectedLine.reverse];
  }, [selectedLine]);

  const overallTotal = useMemo(
    () => (summary?.totals ?? []).reduce((sum, item) => sum + item.count, 0),
    [summary],
  );

  const directionTotals = useMemo(() => {
    const totals = new Map<string, number>();
    for (const item of summary?.totals ?? []) {
      totals.set(
        item.direction,
        (totals.get(item.direction) ?? 0) + item.count,
      );
    }
    return totals;
  }, [summary]);

  const chart = useMemo(() => {
    const points = summary?.series ?? [];
    if (points.length === 0) {
      return { series: [], options: undefined };
    }

    const buckets = Array.from(
      new Set(points.map((point) => new Date(point.bucket_start).getTime())),
    ).sort((a, b) => a - b);

    const directionsInData = Array.from(
      new Set(points.map((point) => point.direction)),
    );
    const colors = ["#5C7CFA", "#ED5CFA", "#FAD75C", "#5CFA9E"];

    const counts = new Map<string, number>();
    for (const point of points) {
      const key = `${point.direction}|${new Date(point.bucket_start).getTime()}`;
      counts.set(key, (counts.get(key) ?? 0) + point.count);
    }

    const series = directionsInData.map((name) => ({
      name,
      data: buckets.map((ts) => ({
        x: ts,
        y: counts.get(`${name}|${ts}`) ?? 0,
      })),
    }));

    const options: ApexOptions = {
      chart: {
        id: "flow-counting",
        toolbar: { show: false },
        zoom: { enabled: false },
        stacked: bucket === "hour",
      },
      colors: colors.slice(0, series.length),
      dataLabels: { enabled: false },
      stroke: { curve: "smooth", width: 2 },
      grid: { borderColor: "#333" },
      legend: { show: true, position: "top" },
      xaxis: {
        type: "datetime",
        labels: {
          formatter: (value: string) =>
            formatUnixTimestampToDateTime(Number(value) / 1000, {
              timezone,
              date_format: bucket === "day" ? dayFormat : timeFormat,
              locale,
            }),
          style: { colors: "#6B6B6B" },
        },
      },
      yaxis: {
        min: 0,
        labels: {
          formatter: (value: number) => Math.round(value).toString(),
          style: { colors: "#6B6B6B" },
        },
      },
      tooltip: {
        x: {
          formatter: (value: number) =>
            formatUnixTimestampToDateTime(value / 1000, {
              timezone,
              date_format:
                bucket === "day"
                  ? dayFormat
                  : t("time.formattedTimestampMonthDayHourMinute.24hour", {
                      ns: "common",
                    }),
              locale,
            }),
        },
      },
    };

    return { series, options };
  }, [summary, bucket, timezone, locale, dayFormat, timeFormat, t]);

  const hasCameraData = cameras.length > 0;
  const isLoading = linesLoading || summaryLoading;
  const error = linesError ?? summaryError;

  let body: ReactNode;

  if (isLoading) {
    body = (
      <ActivityIndicator className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" />
    );
  } else if (error) {
    body = (
      <div className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-2 text-center">
        <LuTriangleAlert className="size-12 text-danger" />
        <div className="text-lg">{t("loadFailed")}</div>
      </div>
    );
  } else if (!hasCameraData) {
    body = (
      <div className="absolute left-1/2 top-1/2 flex max-w-md -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-2 text-center">
        <LuChartNoAxesColumn className="size-12" />
        <div className="text-lg">{t("noLines.title")}</div>
        <div className="text-sm text-secondary-foreground">
          {t("noLines.description")}
        </div>
      </div>
    );
  } else if (overallTotal === 0) {
    body = (
      <div className="absolute left-1/2 top-1/2 flex max-w-md -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-2 text-center">
        <LuChartNoAxesColumn className="size-12" />
        <div className="text-lg">{t("noData.title")}</div>
        <div className="text-sm text-secondary-foreground">
          {t("noData.description")}
        </div>
      </div>
    );
  } else {
    body = (
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-lg bg-background_alt p-4">
            <div className="text-sm text-secondary-foreground">
              {t("total")}
            </div>
            <div className="text-3xl font-semibold" data-testid="flow-total">
              {overallTotal}
            </div>
          </div>
          {directions.map((name) => (
            <div key={name} className="rounded-lg bg-background_alt p-4">
              <div className="text-sm text-secondary-foreground">{name}</div>
              <div
                className="text-3xl font-semibold"
                data-testid={`flow-direction-${name}`}
              >
                {directionTotals.get(name) ?? 0}
              </div>
            </div>
          ))}
        </div>
        {chart.options && (
          <div className="rounded-lg bg-background_alt p-2">
            <Chart
              type="bar"
              height={360}
              options={chart.options}
              series={chart.series}
            />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="scrollbar-container flex size-full flex-col overflow-y-auto px-2 pb-24 md:px-4">
      <div className="mb-4 flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1">
          <span className="text-xs text-secondary-foreground">
            {t("filters.camera")}
          </span>
          <Select value={camera} onValueChange={setCamera}>
            <SelectTrigger className="w-40">
              <SelectValue placeholder={t("filters.camera")} />
            </SelectTrigger>
            <SelectContent>
              {cameras.map((item) => (
                <SelectItem key={item} value={item}>
                  {config?.cameras[item]?.friendly_name ?? item}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-xs text-secondary-foreground">
            {t("filters.line")}
          </span>
          <Select value={line} onValueChange={setLine}>
            <SelectTrigger className="w-40">
              <SelectValue placeholder={t("filters.line")} />
            </SelectTrigger>
            <SelectContent>
              {cameraLines.map((item) => (
                <SelectItem key={item.name} value={item.name}>
                  {item.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-xs text-secondary-foreground">
            {t("filters.direction")}
          </span>
          <Select value={direction} onValueChange={setDirection}>
            <SelectTrigger className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("filters.allDirections")}</SelectItem>
              {directions.map((item) => (
                <SelectItem key={item} value={item}>
                  {item}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <ToggleGroup
          type="single"
          value={bucket}
          onValueChange={(value) => value && setBucket(value as "hour" | "day")}
          className="h-10 rounded-md border border-input"
        >
          <ToggleGroupItem value="hour" className="h-full px-3">
            {t("filters.hour")}
          </ToggleGroupItem>
          <ToggleGroupItem value="day" className="h-full px-3">
            {t("filters.day")}
          </ToggleGroupItem>
        </ToggleGroup>
        <CalendarRangeFilterButton
          range={range}
          defaultText={t("filters.last24Hours")}
          updateSelectedRange={setRange}
        />
      </div>
      <div className="relative min-h-[320px] flex-1">{body}</div>
    </div>
  );
}
