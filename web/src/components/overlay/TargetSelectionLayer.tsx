import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Konva from "konva";
import { KonvaEventObject } from "konva/lib/Node";
import { Layer, Rect, Stage } from "react-konva";
import { useTranslation } from "react-i18next";
import { useResizeObserver } from "@/hooks/resize-observer";
import type {
  TrackedTargetCandidate,
  TrackedTargetCandidateFrame,
  TrackedTargetKind,
} from "@/types/trackedTarget";
import {
  findCandidateForSelection,
  normalizedSelectionBox,
  type Box,
} from "@/utils/targetQuality";

export type SelectionRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type SelectionResult = {
  box: Box;
  normalized: SelectionRect;
  candidate: TrackedTargetCandidate | null;
};

type TargetSelectionLayerProps = {
  containerRef: React.RefObject<HTMLDivElement | null>;
  frameImageUrl?: string | null;
  frameWidth: number;
  frameHeight: number;
  candidates: TrackedTargetCandidate[];
  frames?: TrackedTargetCandidateFrame[];
  activeFrame?: TrackedTargetCandidateFrame | null;
  activeFrameIndex?: number;
  unavailableTypes?: TrackedTargetKind[];
  anchorTime?: number;
  loading?: boolean;
  error?: string | null;
  limitedResolution?: boolean;
  onSelect: (selection: SelectionResult) => void;
  onSelectFrame: (index: number) => void;
  onCancel: () => void;
};

type Point = {
  x: number;
  y: number;
};

type ContentRect = {
  left: number;
  top: number;
  width: number;
  height: number;
};

type RefinedSelection = {
  box: Box;
  candidate: TrackedTargetCandidate | null;
};

type RefineMode = "move" | "nw" | "ne" | "sw" | "se";

type RefineDrag = {
  mode: RefineMode;
  pointerId: number;
  startX: number;
  startY: number;
  box: Box;
};

const MIN_SELECTION_PX = 8;
const CANDIDATE_COLORS = {
  face: "#22c55e",
  plate: "#f59e0b",
};
const HANDLE_SIZE = 10;

function fitContent(
  containerWidth: number,
  containerHeight: number,
  frameWidth: number,
  frameHeight: number,
): ContentRect {
  if (
    containerWidth <= 0 ||
    containerHeight <= 0 ||
    frameWidth <= 0 ||
    frameHeight <= 0
  ) {
    return {
      left: 0,
      top: 0,
      width: Math.max(containerWidth, 1),
      height: Math.max(containerHeight, 1),
    };
  }

  const scale = Math.min(
    containerWidth / frameWidth,
    containerHeight / frameHeight,
  );
  const width = frameWidth * scale;
  const height = frameHeight * scale;

  return {
    left: (containerWidth - width) / 2,
    top: (containerHeight - height) / 2,
    width,
    height,
  };
}

function screenBox(
  box: Box,
  content: ContentRect,
  frameWidth: number,
  frameHeight: number,
) {
  if (frameWidth <= 0 || frameHeight <= 0) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  const scaleX = content.width / frameWidth;
  const scaleY = content.height / frameHeight;

  return {
    x: content.left + box[0] * scaleX,
    y: content.top + box[1] * scaleY,
    width: Math.max((box[2] - box[0]) * scaleX, 0),
    height: Math.max((box[3] - box[1]) * scaleY, 0),
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function resizeBox(
  box: Box,
  mode: RefineMode,
  dx: number,
  dy: number,
  minWidth: number,
  minHeight: number,
  frameWidth: number,
  frameHeight: number,
): Box {
  let [x1, y1, x2, y2] = box;

  if (mode === "move") {
    const width = x2 - x1;
    const height = y2 - y1;
    x1 = clamp(x1 + dx, 0, Math.max(frameWidth - width, 0));
    y1 = clamp(y1 + dy, 0, Math.max(frameHeight - height, 0));
    x2 = x1 + width;
    y2 = y1 + height;
  } else {
    if (mode === "nw" || mode === "sw") {
      x1 = clamp(x1 + dx, 0, x2 - minWidth);
    }
    if (mode === "ne" || mode === "se") {
      x2 = clamp(x2 + dx, x1 + minWidth, frameWidth);
    }
    if (mode === "nw" || mode === "ne") {
      y1 = clamp(y1 + dy, 0, y2 - minHeight);
    }
    if (mode === "sw" || mode === "se") {
      y2 = clamp(y2 + dy, y1 + minHeight, frameHeight);
    }
  }

  return [
    Math.round(clamp(x1, 0, frameWidth)),
    Math.round(clamp(y1, 0, frameHeight)),
    Math.round(clamp(x2, 0, frameWidth)),
    Math.round(clamp(y2, 0, frameHeight)),
  ];
}

export default function TargetSelectionLayer({
  containerRef,
  frameImageUrl,
  frameWidth,
  frameHeight,
  candidates,
  frames = [],
  activeFrame,
  activeFrameIndex = 0,
  unavailableTypes = [],
  anchorTime,
  loading = false,
  error,
  limitedResolution = false,
  onSelect,
  onSelectFrame,
  onCancel,
}: TargetSelectionLayerProps) {
  const { t } = useTranslation(["views/trackedTargets"]);
  const [{ width, height }] = useResizeObserver(containerRef);
  const stageRef = useRef<Konva.Stage | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [start, setStart] = useState<Point | null>(null);
  const [current, setCurrent] = useState<Point | null>(null);
  const [manual, setManual] = useState(false);
  const [refined, setRefined] = useState<RefinedSelection | null>(null);
  const [drag, setDrag] = useState<RefineDrag | null>(null);

  const content = useMemo(
    () => fitContent(width, height, frameWidth, frameHeight),
    [frameHeight, frameWidth, height, width],
  );

  const scaleX = frameWidth > 0 ? content.width / frameWidth : 0;
  const scaleY = frameHeight > 0 ? content.height / frameHeight : 0;

  useEffect(() => {
    if (loading) {
      setManual(false);
      setRefined(null);
      setDrag(null);
      return;
    }

    if (candidates.length === 0) {
      setManual(true);
    }
  }, [candidates.length, loading]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onCancel();
      }
    };

    window.addEventListener("keydown", onKeyDown);

    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onCancel]);

  const getPointer = useCallback((): Point | null => {
    const pointer = stageRef.current?.getPointerPosition();
    return pointer ? { x: pointer.x, y: pointer.y } : null;
  }, []);

  const clampPointer = useCallback(
    (pointer: Point): Point => ({
      x: Math.min(
        Math.max(pointer.x, content.left),
        content.left + content.width,
      ),
      y: Math.min(
        Math.max(pointer.y, content.top),
        content.top + content.height,
      ),
    }),
    [content.height, content.left, content.top, content.width],
  );

  const sourcePoint = useCallback(
    (clientX: number, clientY: number): Point | null => {
      const root = rootRef.current;
      if (!root || scaleX <= 0 || scaleY <= 0) {
        return null;
      }

      const rect = root.getBoundingClientRect();
      const x = clamp(
        clientX - rect.left,
        content.left,
        content.left + content.width,
      );
      const y = clamp(
        clientY - rect.top,
        content.top,
        content.top + content.height,
      );

      return {
        x: (x - content.left) / scaleX,
        y: (y - content.top) / scaleY,
      };
    },
    [content, scaleX, scaleY],
  );

  const handleMouseDown = useCallback(
    (event: KonvaEventObject<MouseEvent>) => {
      if (event.evt.button !== 0 || loading || !manual || refined) {
        return;
      }

      const pointer = getPointer();
      if (!pointer) {
        return;
      }

      setStart(clampPointer(pointer));
      setCurrent(clampPointer(pointer));
    },
    [clampPointer, getPointer, loading, manual, refined],
  );

  const handleMouseMove = useCallback(() => {
    if (!start) {
      return;
    }

    const pointer = getPointer();
    if (pointer) {
      setCurrent(clampPointer(pointer));
    }
  }, [clampPointer, getPointer, start]);

  const handleMouseUp = useCallback(() => {
    if (
      !start ||
      !current ||
      content.width <= 0 ||
      content.height <= 0 ||
      scaleX <= 0 ||
      scaleY <= 0
    ) {
      setStart(null);
      setCurrent(null);
      return;
    }

    const x = Math.min(start.x, current.x);
    const y = Math.min(start.y, current.y);
    const rectWidth = Math.abs(start.x - current.x);
    const rectHeight = Math.abs(start.y - current.y);

    setStart(null);
    setCurrent(null);

    if (rectWidth < MIN_SELECTION_PX || rectHeight < MIN_SELECTION_PX) {
      return;
    }

    const box: Box = [
      Math.round((x - content.left) / scaleX),
      Math.round((y - content.top) / scaleY),
      Math.round((x + rectWidth - content.left) / scaleX),
      Math.round((y + rectHeight - content.top) / scaleY),
    ];

    const candidate = findCandidateForSelection(candidates, box);
    setRefined({
      box: candidate ? candidate.box : box,
      candidate,
    });
  }, [candidates, content, current, scaleX, scaleY, start]);

  const beginRefine = useCallback(
    (event: React.PointerEvent<HTMLElement>, mode: RefineMode) => {
      if (!refined || event.button !== 0) {
        return;
      }

      event.stopPropagation();
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      setDrag({
        mode,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        box: refined.box,
      });
    },
    [refined],
  );

  const handleRefineMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (!drag || drag.pointerId !== event.pointerId) {
        return;
      }

      const from = sourcePoint(drag.startX, drag.startY);
      const to = sourcePoint(event.clientX, event.clientY);

      if (!from || !to) {
        return;
      }

      const minWidth = Math.max(MIN_SELECTION_PX / scaleX, 1);
      const minHeight = Math.max(MIN_SELECTION_PX / scaleY, 1);
      const box = resizeBox(
        drag.box,
        drag.mode,
        to.x - from.x,
        to.y - from.y,
        minWidth,
        minHeight,
        frameWidth,
        frameHeight,
      );

      setRefined((current) =>
        current ? { ...current, box, candidate: current.candidate } : current,
      );
    },
    [drag, frameHeight, frameWidth, scaleX, scaleY, sourcePoint],
  );

  const endRefine = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (drag && drag.pointerId === event.pointerId) {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
        setDrag(null);
      }
    },
    [drag],
  );

  const confirmSelection = useCallback(() => {
    if (!refined) {
      return;
    }

    onSelect({
      box: refined.box,
      normalized: normalizedSelectionBox(refined.box, frameWidth, frameHeight),
      candidate: refined.candidate,
    });
  }, [frameHeight, frameWidth, onSelect, refined]);

  const rect =
    start && current
      ? {
          x: Math.min(start.x, current.x),
          y: Math.min(start.y, current.y),
          width: Math.abs(start.x - current.x),
          height: Math.abs(start.y - current.y),
        }
      : null;

  const hasCandidates = candidates.length > 0;
  const hostStatus = useMemo(() => {
    const toKinds = (values: string[]): TrackedTargetKind[] =>
      Array.from(
        new Set(
          values.filter(
            (value): value is TrackedTargetKind =>
              value === "face" || value === "plate",
          ),
        ),
      );

    const hostErrors = toKinds(Object.keys(activeFrame?.host_errors ?? {}));
    const detectionErrors = toKinds([
      ...Object.keys(activeFrame?.detection_errors ?? {}),
      ...unavailableTypes,
    ]);
    const noHosts = toKinds(activeFrame?.no_host_types ?? []);

    const messageKey = (prefix: string, kinds: TrackedTargetKind[]): string => {
      if (kinds.length === 1) {
        return `${prefix}_${kinds[0]}`;
      }

      return `${prefix}_both`;
    };

    if (hostErrors.length > 0) {
      return {
        severity: "host_error",
        label: t(`capture.${messageKey("host_error", hostErrors)}`),
      };
    }

    if (detectionErrors.length > 0) {
      return {
        severity: "detection_error",
        label: t(`capture.${messageKey("detection_error", detectionErrors)}`),
      };
    }

    if (noHosts.length > 0) {
      return {
        severity: "no_host",
        label: t(`capture.${messageKey("no_host", noHosts)}`),
      };
    }

    return null;
  }, [activeFrame, t, unavailableTypes]);
  const refinedScreen =
    refined && frameWidth > 0 && frameHeight > 0
      ? screenBox(refined.box, content, frameWidth, frameHeight)
      : null;

  return (
    <div
      ref={rootRef}
      className="absolute inset-0 z-[60]"
      data-testid="target-selection-layer"
    >
      {frameImageUrl && (
        <img
          src={frameImageUrl}
          alt=""
          draggable={false}
          data-testid="frozen-frame"
          className="pointer-events-none absolute max-w-none select-none"
          style={{
            left: content.left,
            top: content.top,
            width: content.width,
            height: content.height,
          }}
        />
      )}
      <Stage
        ref={stageRef}
        width={Math.max(width, 1)}
        height={Math.max(height, 1)}
        className={
          loading || !manual || refined ? "cursor-default" : "cursor-crosshair"
        }
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
      >
        <Layer>
          <Rect
            x={0}
            y={0}
            width={Math.max(width, 1)}
            height={Math.max(height, 1)}
            fill={frameImageUrl ? "rgba(0, 0, 0, 0.12)" : "rgba(0, 0, 0, 0.35)"}
          />
          {rect && (
            <Rect
              x={rect.x}
              y={rect.y}
              width={rect.width}
              height={rect.height}
              stroke="#ffffff"
              strokeWidth={2}
              fill="rgba(255, 255, 255, 0.08)"
            />
          )}
        </Layer>
      </Stage>

      {!manual &&
        !refined &&
        candidates.map((candidate, index) => {
          const box = screenBox(
            candidate.box,
            content,
            frameWidth,
            frameHeight,
          );
          const color = CANDIDATE_COLORS[candidate.kind];
          const label = t(
            candidate.kind === "face"
              ? "capture.candidate_face"
              : "capture.candidate_plate",
            { score: candidate.confidence.toFixed(2) },
          );
          const host = candidate.host;
          const hostKind = host
            ? host.kind === "person"
              ? t("capture.host_person")
              : t("capture.host_vehicle")
            : "";
          const hostSource = host
            ? host.source === "event"
              ? host.event_id
                ? t("capture.host_event", { id: host.event_id })
                : t("capture.host_event_unknown")
              : t("capture.host_ondemand")
            : "";

          return (
            <button
              key={`${candidate.kind}-${index}-${candidate.box.join("-")}`}
              type="button"
              aria-label={label}
              data-testid="target-candidate"
              className="absolute rounded-sm border-2 text-left text-[11px] font-medium text-white shadow-sm transition hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
              style={{
                left: box.x,
                top: box.y,
                width: box.width,
                height: box.height,
                borderColor: color,
                backgroundColor: `${color}22`,
              }}
              onClick={() => setRefined({ box: candidate.box, candidate })}
            >
              <span
                className="absolute left-0 top-0 -translate-y-full whitespace-nowrap rounded-sm px-1 py-0.5"
                style={{ backgroundColor: color }}
              >
                {label}
              </span>
              {host && (
                <span
                  data-testid="candidate-host"
                  data-host-source={host.source}
                  data-host-kind={host.kind}
                  data-host-approximate={host.approximate ? "true" : "false"}
                  className="absolute left-0 top-full mt-0.5 flex w-max max-w-56 flex-col rounded-sm bg-background/90 px-1 py-0.5 text-[10px] font-normal leading-tight text-primary shadow-sm"
                >
                  <span>
                    {hostKind} · {host.label}
                  </span>
                  <span>{hostSource}</span>
                  {host.approximate && (
                    <span data-testid="candidate-host-approximate">
                      {t("capture.host_approximate")}
                    </span>
                  )}
                </span>
              )}
            </button>
          );
        })}

      {!refined && !loading && frames.length > 1 && (
        <div
          className={`absolute left-1/2 flex max-w-[90%] -translate-x-1/2 gap-2 overflow-x-auto rounded bg-background/90 p-2 shadow ${
            error ? "bottom-40" : "bottom-28"
          }`}
          data-testid="candidate-frame-strip"
        >
          {frames.map((frame, index) => {
            const active = index === activeFrameIndex;
            const thumbnail = frame.candidates[0]?.crop;
            const offset = anchorTime ? frame.frame_time - anchorTime : 0;

            return (
              <button
                key={`${frame.frame_time}-${index}`}
                type="button"
                aria-pressed={active}
                data-testid="candidate-frame"
                data-active={active ? "true" : "false"}
                className={`shrink-0 overflow-hidden rounded border-2 text-left ${
                  active ? "border-primary" : "border-transparent"
                }`}
                onClick={() => {
                  setRefined(null);
                  onSelectFrame(index);
                }}
              >
                {thumbnail ? (
                  <img
                    src={`data:image/jpeg;base64,${thumbnail}`}
                    alt=""
                    className="h-12 w-20 object-cover"
                  />
                ) : (
                  <span className="block h-12 w-20 bg-muted" />
                )}
                <span className="flex items-center justify-between gap-2 px-1 py-0.5 text-[11px] text-primary">
                  <span>
                    {t("capture.frame_offset", {
                      value: `${offset >= 0 ? "+" : ""}${offset.toFixed(2)}`,
                    })}
                  </span>
                  <span className="text-muted-foreground">
                    {frame.score.toFixed(2)}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      {refinedScreen && refined && (
        <div
          role="group"
          aria-label={t("capture.refined_candidate_hint", {
            score: refined.candidate?.confidence.toFixed(2) ?? "",
          })}
          data-testid="refined-selection"
          data-box={refined.box.join(",")}
          className="absolute cursor-move border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.65)]"
          style={{
            left: refinedScreen.x,
            top: refinedScreen.y,
            width: refinedScreen.width,
            height: refinedScreen.height,
          }}
          onPointerDown={(event) => beginRefine(event, "move")}
          onPointerMove={handleRefineMove}
          onPointerUp={endRefine}
          onPointerCancel={endRefine}
        >
          {(
            [
              ["nw", "-left-1 -top-1 cursor-nwse-resize"],
              ["ne", "-right-1 -top-1 cursor-nesw-resize"],
              ["sw", "-left-1 -bottom-1 cursor-nesw-resize"],
              ["se", "-right-1 -bottom-1 cursor-nwse-resize"],
            ] as const
          ).map(([mode, className]) => (
            <span
              key={mode}
              data-testid={`refine-handle-${mode}`}
              className={`absolute rounded-sm border border-black/40 bg-white ${className}`}
              style={{ width: HANDLE_SIZE, height: HANDLE_SIZE }}
              onPointerDown={(event) => beginRefine(event, mode)}
            />
          ))}
        </div>
      )}

      {!refined && (
        <div className="pointer-events-none absolute left-1/2 top-4 max-w-[90%] -translate-x-1/2 rounded bg-background/85 px-3 py-1 text-center text-sm text-primary">
          {loading
            ? t("capture.candidates_loading")
            : manual
              ? t("selection_hint")
              : t("capture.candidate_hint")}
        </div>
      )}

      {!loading && hasCandidates && !refined && (
        <button
          type="button"
          className="absolute left-3 top-3 rounded bg-background/85 px-3 py-1 text-sm text-primary hover:bg-background"
          onClick={() => {
            setRefined(null);
            setManual((value) => !value);
          }}
        >
          {manual ? t("capture.use_candidates") : t("capture.select_manually")}
        </button>
      )}

      <button
        type="button"
        className="absolute right-3 top-3 rounded bg-background/85 px-3 py-1 text-sm text-primary hover:bg-background"
        onClick={onCancel}
      >
        {t("cancel")}
      </button>

      {refined && (
        <div className="absolute bottom-28 left-1/2 flex max-w-[90%] -translate-x-1/2 items-center gap-2 rounded bg-background/90 px-3 py-2 text-sm shadow">
          <span className="hidden text-muted-foreground sm:inline">
            {refined.candidate
              ? t("capture.refined_candidate_hint", {
                  score: refined.candidate.confidence.toFixed(2),
                })
              : t("capture.refined_hint")}
          </span>
          <button
            type="button"
            className="rounded border border-input px-3 py-1"
            onClick={() => {
              setRefined(null);
              setManual(true);
            }}
          >
            {t("capture.redraw_selection")}
          </button>
          <button
            type="button"
            className="rounded bg-primary px-3 py-1 text-primary-foreground"
            onClick={confirmSelection}
          >
            {t("capture.confirm_selection")}
          </button>
        </div>
      )}

      {!loading && hostStatus && !error && !refined && (
        <div
          data-testid="host-status"
          data-severity={hostStatus.severity}
          className={`pointer-events-none absolute left-1/2 max-w-[90%] -translate-x-1/2 rounded bg-background/85 px-3 py-1 text-center text-sm text-muted-foreground ${
            frames.length > 1 ? "bottom-40" : "bottom-28"
          }`}
        >
          {hostStatus.label}
        </div>
      )}

      {!loading && !hasCandidates && !error && !refined && !hostStatus && (
        <div className="pointer-events-none absolute bottom-28 left-1/2 max-w-[90%] -translate-x-1/2 rounded bg-background/85 px-3 py-1 text-center text-sm text-muted-foreground">
          {t("capture.candidates_none")}
        </div>
      )}

      {error && !refined && (
        <div className="pointer-events-none absolute bottom-28 left-1/2 max-w-[90%] -translate-x-1/2 rounded bg-danger/90 px-3 py-1 text-center text-sm text-white">
          {error}
        </div>
      )}

      {limitedResolution && (
        <div className="pointer-events-none absolute bottom-28 left-3 max-w-[45%] rounded bg-background/85 px-3 py-1 text-xs text-warning">
          {t("capture.limited_resolution")}
        </div>
      )}
    </div>
  );
}
