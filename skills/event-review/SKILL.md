---
name: event-review
description: Answer questions about what a camera saw, from a single detection to a summary of a time range, with Frigate's read-only tools.
---

# Event review

Use this skill when the user asks what happened on a camera, in a zone, or in a
time range, and when they ask about one tracked object.

Frigate tools reach you with the `mcp_frigate_` prefix. The names below are the
Frigate tool names.

## Steps

1. Pin down the time range. Frigate answers in the timezone of the server, so
   turn "this morning" or "last night" into explicit ISO 8601 `after` and
   `before` values before searching.
2. Search with `search_objects`. Start narrow: camera, label, zone, and the time
   range. Widen one filter at a time, and only when the answer is empty.
3. When the user asks about a person, animal, or vehicle by name, add
   `sub_label`. When they describe something without naming a label, use
   `find_similar_objects` with a reference event instead of guessing a label.
4. For a wide range, ask `get_recap` for the summary first, then use
   `search_objects` only to confirm the details the user asks about.
5. Look at an image only when the text answer is not enough: `get_event_image`
   returns the picture of one event.
6. Answer with what was found, the time range that was searched, and the filters
   that were used. Say so plainly when nothing matched, and name the filter to
   relax next.

## Rules

- These tools only read. Never change camera state, start a watch, or create an
  export while reviewing: those are separate requests that pause for the
  approval of the user.
- Report counts and times exactly as the tools return them. Do not round a count
  up, and do not invent an event that was not returned.
