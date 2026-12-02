import { useCallback, useEffect, useRef, useState } from "react";
import Konva from "konva";
import { KonvaEventObject } from "konva/lib/Node";
import { Layer, Rect, Stage } from "react-konva";
import { useTranslation } from "react-i18next";
import { useResizeObserver } from "@/hooks/resize-observer";

export type SelectionRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

type TargetSelectionLayerProps = {
  containerRef: React.RefObject<HTMLDivElement | null>;
  onSelect: (rect: SelectionRect) => void;
  onCancel: () => void;
};

type Point = {
  x: number;
  y: number;
};

const MIN_SELECTION_PX = 8;

export default function TargetSelectionLayer({
  containerRef,
  onSelect,
  onCancel,
}: TargetSelectionLayerProps) {
  const { t } = useTranslation(["views/trackedTargets"]);
  const [{ width, height }] = useResizeObserver(containerRef);
  const stageRef = useRef<Konva.Stage | null>(null);
  const [start, setStart] = useState<Point | null>(null);
  const [current, setCurrent] = useState<Point | null>(null);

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

  const handleMouseDown = useCallback(
    (event: KonvaEventObject<MouseEvent>) => {
      if (event.evt.button !== 0) {
        return;
      }

      const pointer = getPointer();
      if (!pointer) {
        return;
      }

      setStart(pointer);
      setCurrent(pointer);
    },
    [getPointer],
  );

  const handleMouseMove = useCallback(() => {
    if (!start) {
      return;
    }

    const pointer = getPointer();
    if (pointer) {
      setCurrent(pointer);
    }
  }, [getPointer, start]);

  const handleMouseUp = useCallback(() => {
    if (!start || !current || width <= 0 || height <= 0) {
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

    onSelect({
      x: Math.max(0, x / width),
      y: Math.max(0, y / height),
      width: Math.min(1, rectWidth / width),
      height: Math.min(1, rectHeight / height),
    });
  }, [current, height, onSelect, start, width]);

  const rect =
    start && current
      ? {
          x: Math.min(start.x, current.x),
          y: Math.min(start.y, current.y),
          width: Math.abs(start.x - current.x),
          height: Math.abs(start.y - current.y),
        }
      : null;

  return (
    <div className="absolute inset-0 z-40">
      <Stage
        ref={stageRef}
        width={Math.max(width, 1)}
        height={Math.max(height, 1)}
        className="cursor-crosshair"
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
            fill="rgba(0, 0, 0, 0.35)"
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
      <div className="pointer-events-none absolute left-1/2 top-4 -translate-x-1/2 rounded bg-background/80 px-3 py-1 text-sm text-primary">
        {t("selection_hint")}
      </div>
      <button
        type="button"
        className="absolute right-3 top-3 rounded bg-background/80 px-3 py-1 text-sm text-primary hover:bg-background"
        onClick={onCancel}
      >
        {t("cancel")}
      </button>
    </div>
  );
}
