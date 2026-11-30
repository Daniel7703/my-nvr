export type FlowLine = {
  camera: string;
  name: string;
  enabled: boolean;
  coordinates: number[][];
  labels: string[];
  forward: string;
  reverse: string;
  anchor: "bottom_center" | "center";
};

export type FlowLinesResponse = {
  lines: FlowLine[];
};

export type FlowTotal = {
  camera: string;
  line: string;
  direction: string;
  label: string;
  count: number;
};

export type FlowSeriesPoint = FlowTotal & {
  bucket_start: string;
};

export type FlowSummary = {
  totals: FlowTotal[];
  series: FlowSeriesPoint[];
  start: number;
  end: number;
  bucket: "hour" | "day";
};
