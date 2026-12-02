---
id: flow_counting
title: Flow Counting
---

import ConfigTabs from "@site/src/components/ConfigTabs";
import TabItem from "@theme/TabItem";
import NavPath from "@site/src/components/NavPath";

Flow counting measures how many tracked objects cross a line drawn on the camera frame. Each crossing is assigned to a direction, a time bucket, and the object's label, so the same camera can report separate counts for people walking in, people walking out, and vehicles passing in either direction.

Flow counts are stored separately from [events](/configuration/review) and review items. Enabling flow counting does not change alerts, detections, recordings, zones, or GenAI review.

## How counting works

A counting line has exactly two endpoints. Frigate projects each tracked object onto the line and records which side of the line the object is on. A count is recorded when the object moves from one side to the other.

- **Tracking anchor**: by default the bottom center of the object's bounding box is used, which matches how [zones](/configuration/zones) evaluate presence. Set `anchor: center` to use the middle of the box instead.
- **Direction**: the signed side changes from negative to positive for the `forward` direction and from positive to negative for the `reverse` direction. The forward side is the left-hand side of the line when looking from the first endpoint to the second.
- **Hysteresis**: the object must move more than `hysteresis` away from the line before its side is updated. This keeps small detector jitter around the line from producing counts. The value is a fraction of the shorter frame side, so `0.02` means 2% of the frame.
- **Cooldown**: after a count, the same object cannot be counted on the same line again until `cooldown` seconds have passed. This suppresses repeated counts when an object moves back and forth across the line.
- **Labels**: a line only counts labels in its `labels` list. When the list is empty, every tracked label is counted. Every counted label must also be enabled in the camera's `objects.track` list, otherwise no tracked objects of that label exist to count.

## Configuration

<ConfigTabs>
<TabItem value="ui">

1. Navigate to <NavPath path="Settings > Camera configuration > Flow counting" /> and select the camera.
2. Enable **Enable flow counting**.
3. Click **Add line** and give the line a name.
4. Click two points on the camera image to place the endpoints. The green arrow shows the forward direction; drag either endpoint to adjust the line.
5. Under **Labels**, use the switch list to choose the object labels this line counts. The list includes labels from the detection model, the global and camera **Objects to track** lists, and labels already used on any line. Existing labels that are not otherwise available stay listed so they can be removed. Leave every switch off to count all tracked labels.
6. Set the direction names, tracking anchor, hysteresis, and cooldown.
7. Save the section.

</TabItem>
<TabItem value="yaml">

```yaml
cameras:
  gate:
    flow_counting:
      enabled: true
      retention_days: 0
      lines:
        - name: entry
          enabled: true
          coordinates:
            - [0.25, 0.5]
            - [0.75, 0.5]
          labels:
            - person
            - car
          forward: in
          reverse: out
          anchor: bottom_center
          hysteresis: 0.02
          cooldown: 2
```

</TabItem>
</ConfigTabs>

### Options

| Option | Default | Description |
| --- | --- | --- |
| `enabled` | `false` | Enable crossing-line counting for the camera. |
| `retention_days` | `0` | Days to keep count records. `0` follows the camera's recording retention. |
| `lines[].name` | required | Unique name for the line on this camera. Used in the API, MQTT topic, and flow page filters. |
| `lines[].enabled` | `true` | Temporarily stop counting on this line without deleting it. |
| `lines[].coordinates` | required | Two endpoints as `[x, y]` pairs in relative coordinates from `0` to `1`. |
| `lines[].labels` | `[person]` | Object labels to count. When the list is empty, every tracked label is counted. A comma-separated string is also accepted. |
| `lines[].forward` | `in` | Direction name reported when an object crosses toward the forward side. |
| `lines[].reverse` | `out` | Direction name reported when an object crosses toward the reverse side. |
| `lines[].anchor` | `bottom_center` | Point on the bounding box that must cross the line: `bottom_center` or `center`. |
| `lines[].hysteresis` | `0.02` | Dead band around the line as a fraction of the shorter frame side, from `0` to `0.5`. |
| `lines[].cooldown` | `2` | Minimum seconds between counts for the same object on the same line. |

## Viewing counts

When at least one camera has flow counting enabled with an enabled line, **Flow counting** appears in the main navigation. The page shows totals for the selected camera, line, direction, and time range, plus a chart grouped by hour or by day.

Counts are also available over WebSocket and MQTT for live dashboards and automations. MQTT publishes the running total for each line and direction to `frigate/<camera>/flow/<line>/<direction>`.

### Debug overlay

The live debug view can draw the configured counting lines on the latest frame and show the counts for the current hour, so lines and directions can be checked without leaving the camera.

Open a camera, enable the debug view, then turn on **Flow counting** in the debug options. The latest frame then includes every enabled line, its name, and an arrow pointing toward the forward direction. The same panel lists the current-hour count for each line and direction below the debug controls. Counts refresh automatically and reset when the hour changes.

The overlay uses the `flow=1` query parameter on the latest-frame and MJPEG debug endpoints. Without it, the debug frame is unchanged.

## API

Two endpoints expose flow data:

- `GET /api/flow/lines` returns the counting lines on cameras the authenticated user can access.
- `GET /api/flow/summary` returns totals and a time series. It accepts `camera`, `line`, `direction`, `label`, `start`, `end`, `bucket` (`hour` or `day`), and `timezone`.

## Metric semantics and limits

A flow count is a count of **tracked objects crossing a line**, not a count of unique people or vehicles. Keep these limits in mind when interpreting the numbers:

- **Occlusion and ID switches**: if the tracker loses an object and assigns it a new ID, the same person or vehicle can be counted more than once. The cooldown only applies within one tracked object.
- **Groups**: each tracked object is counted separately. A group of five people crossing the line adds five to the count.
- **Stationary or parallel movement**: an object that moves along the line without crossing it is not counted. An object that stops exactly on the line is only counted after it moves far enough to leave the hysteresis band and crosses to the other side.
- **Missing frames**: a crossing is still detected when frames are skipped, because only the last known side is compared with the current side.
- **Detected labels only**: objects that the detector does not find are never counted. Make sure the labels on the line are tracked for that camera.
- **Cooldown trade-off**: a short cooldown follows genuine back-and-forth movement more closely but can count jitter; a long cooldown is cleaner but can miss a real return crossing.

For qualitative context around the same scene, pair flow counting with an activity scene such as `plaza` or `road_traffic` in [GenAI review](/configuration/genai/review_summaries).

## Retention

Flow count rows are deleted by the same cleanup process that expires recordings. Each camera uses its own `retention_days` when it is greater than `0`; otherwise the longest recording retention configured for that camera is used. Rows for cameras removed from the configuration are cleaned up using the global recording retention.
