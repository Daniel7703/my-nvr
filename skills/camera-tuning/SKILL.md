---
name: camera-tuning
description: Tune a camera's motion, detection, object filter and review settings from measured evidence, using in-memory trials and an admin-reviewed patch.
---

# Camera tuning

Use this skill when the user asks why a camera misses detections, detects too
much, runs at a low frame rate, or wants detection and analysis tuned. Camera
tuning only changes a small set of values. It never edits zones, masks, ffmpeg,
recording, live playback, onvif, credentials or any other structural setting.

Frigate tools reach you with the `mcp_frigate_` prefix. The names below are the
Frigate tool names.

## Tunable fields

Only these paths may be read or changed:

- `motion.threshold`, `motion.contour_area`, `motion.improve_contrast`
- `detect.fps`, `detect.width`, `detect.height`
- `objects.filters.<label>.threshold`, `min_score`, `min_area`, `max_area`
- `review.alerts.cutoff_time`, `review.detections.cutoff_time`

`detect.width` and `detect.height` must always be changed together. The tool
returns the valid range of every field. Do not guess a range.

## Steps

1. Read the current values with `get_camera_config`. Read one section when the
   question is narrow, or all sections when you need the full picture.
2. Collect evidence before proposing a value. `get_camera_health` returns frame
   rate, skipped and dropped detection percentages, connection quality, recent
   reconnects and stall counts, plus review counts for the window. Use
   `search_objects` to confirm what was actually detected. State the evidence
   and the window it covers.
3. Explain the smallest change that addresses the evidence. For example, raise
   `motion.threshold` when wind or rain triggers motion, or lower
   `objects.filters.person.min_score` when real people are missed. Change one
   concept at a time and keep values inside their ranges.
4. Apply the change as a trial with `apply_camera_trial`. A trial changes the
   running configuration in memory only. It does not write `config.yml`. Only
   one trial per camera may be active in a run, and trials expire after the
   configured timeout. Report the `trial_id`, the baseline values and the
   expiry time to the user.
5. Wait for new evidence. Use `get_camera_health` and `search_objects` again
   over a window that overlaps the trial. Compare against the evidence from
   before the trial.
6. End the trial with `end_camera_trial`. Use `discard` when the trial did not
   help or made things worse, and `keep` when it improved the measured result.
   Both decisions stop the trial. A run that ends without a decision rolls the
   trial back automatically.
7. If the trial helped, offer a patch with `create_config_patch`. Include the
   rationale and the measurements that support it. The patch records the
   before and after value of every field and shows whether the change can be
   hot applied or needs a restart. Creating a patch does not write `config.yml`.
8. Only an administrator can apply a patch, from the patch card in the chat
   panel. Never say a patch is applied until the user reports that it was, and
   never claim that a temporary trial is permanent.

## Rules

- Require an admin user for every write tool. If the tool reports that admin is
  required, explain that the user has to ask an administrator.
- Never propose a change without evidence from `get_camera_health`,
  `search_objects` or the user's own description. Say when the evidence is
  weak or the window is too short.
- Never change a field because the user asked for a value that is outside its
  range. Explain the limit and suggest a value inside it instead.
- Never edit `config.yml`, restart the service, or tell the user to edit zones
  or masks as part of tuning. Those are outside this skill.
- Report the exact before and after values from the tools. Do not round them or
  invent measurements.
- When a trial is active and the user changes topic, leave the trial alone. It
  is rolled back when the run ends or expires.
