---
id: local_video
title: Local Video Files
---

import NavPath from "@site/src/components/NavPath";

Frigate can use a video file stored on the Frigate server as a camera source.
The file is decoded as a looping live stream with a 5 second pause between
playbacks, so it can be used to test detection, recording, and live view
without a network camera. This is useful for demos, development, and
reproducible test setups. It is not a replacement for a real camera when
current footage matters.

The Add Camera wizard can create this setup for you. An administrator selects
an existing file from the media library, and Frigate writes a camera
configuration. It does not create or update a go2rtc stream.

## Requirements

- The `admin` role is required. Viewer accounts cannot list, probe, or create
  local video cameras.
- The file must be in the first level of the Frigate media root,
  `/media/frigate` inside the container. Subdirectories are not scanned.
- The file must be a regular file, not a symbolic link, and it must be readable
  by the Frigate process.
- Supported extensions are `.mp4`, `.m4v`, `.mkv`, `.mov`, `.avi`, `.webm`,
  `.ts`, `.mts`, and `.m2ts`. The extension does not guarantee that the codec
  can be decoded.

In Docker, mount the host directory that contains your videos to
`/media/frigate`. For example:

```yaml
services:
  frigate:
    volumes:
      - /path/to/your/videos:/media/frigate
```

Do not place files in the `clips`, `recordings`, or `exports` subdirectories.
The wizard only lists files directly in `/media/frigate`.

## Create a camera from a local video

1. Copy or move the video into the media root on the Frigate host. The file is
   used in place and is not copied into managed storage.
2. Open <NavPath path="Settings > Global configuration > Camera management" />
   and click **Add New Camera**.
3. Enter a camera name, then select **Local video** as the camera source.
4. Pick a file from the list. Frigate probes it and shows the resolution,
   frame rate, duration, codec, and whether it has audio.
5. Click **Continue**, review the summary, then click **Save New Camera**.
   Frigate generates a 5 second gap clip that matches the source codec and
   writes a concat playlist for the camera.
6. Restart Frigate to apply all camera settings. Live preview uses the built-in
   jsmpeg player when no matching go2rtc restream exists. Detection and
   recording use the new configuration only after Frigate restarts.

## API behavior

The wizard uses dedicated endpoints for this workflow:

- `GET /api/local_videos` lists supported files in the media root.
- `POST /api/local_videos/probe` reads video, audio, and container metadata.
- `POST /api/local_videos/cameras` validates the file, generates the loop gap
  and playlist, and creates the camera. The response reports
  `loop_gap_seconds: 5` and the generated playlist path.

The create endpoint is different from the network camera flow. The network
wizard writes the camera through `PUT /api/config/set` and then adds go2rtc
streams separately. The local video endpoint writes only the camera
configuration and never calls the running go2rtc process. All three endpoints
require the `admin` role.

## Generated configuration

The wizard writes a camera that reads a generated concat playlist. It does not
write a `go2rtc` section. For a file named `driveway.mp4` and a camera named
`driveway_loop`, the result is equivalent to:

```yaml
cameras:
  driveway_loop:
    enabled: true
    ffmpeg:
      inputs:
        - path: /config/.local_video_loop/driveway_loop/loop.ffconcat
          input_args: -f concat -safe 0 -re
          roles:
            - detect
            - record
    detect:
      width: 1280
      height: 720
      fps: 10
    live:
      streams:
        Stream 1: driveway_loop
```

The generated playlist repeats the source file and the 5 second gap:

```text
ffconcat version 1.0
file '/media/frigate/driveway.mp4'
file '/config/.local_video_loop/driveway_loop/gap.mkv'
file '/media/frigate/driveway.mp4'
file '/config/.local_video_loop/driveway_loop/gap.mkv'
```

The pair is repeated enough times to cover about 7 days of playback, with a
cap of 100000 repetitions. When the source duration is unavailable, creation
uses 5000 repetitions. `-re` reads the playlist at the native frame rate. This
produces a 5 second pause between every playback without copying, moving, or
transcoding the source file. The playlist is finite; after the final gap clip
reaches EOF, the existing camera watchdog restarts ffmpeg after
`ffmpeg.retry_interval`. No `-stream_loop` wrap-seek is used. The same input
feeds detection, recording, and live view. Recording uses your existing global
and per-camera recording settings; adding the `record` role does not change
retention.

## Loop gap and generated files

The gap clip is a 5 second black video with a silent audio track when the source
has audio. Frigate matches the source video codec and, where practical, the
resolution, frame rate, and pixel format. The audio codec, sample rate, and
channel layout are matched as well.

Generated files are stored under `/config/.local_video_loop/<camera>/`:

- `gap.mkv` is the 5 second gap clip.
- `loop.ffconcat` is the playlist that references the source and the gap.

Frigate creates these files when the camera is created and removes them when
the camera is deleted. Failed creations clean up partial files. The source
video in `/media/frigate` is never modified.

Loop gaps require a video codec that Frigate can encode with FFmpeg. Common
codecs such as H.264 and HEVC are supported. If the source codec or audio codec
cannot be matched, camera creation fails with an error instead of silently
falling back to a seamless loop.

Existing local video cameras are migrated when Frigate starts. The migration
runs before the configuration is loaded and only touches inputs whose path is
`/config/.local_video_loop/<camera>/loop.ffconcat` and whose `input_args` still
contain `-stream_loop`. It removes that flag and its value, and expands the
standard two-entry playlist to 5000 repetitions. Other inputs and nonstandard
playlists are left unchanged. If a managed playlist is missing or cannot be
expanded, the flag is still removed and a warning is logged.

The migration is idempotent. After the flag is removed the camera no longer
matches, so later starts do not expand the playlist again. Before any migration
Frigate writes `/config/backup_config.yaml`. To roll back, stop Frigate and
restore that file over `config.yml`. The expanded playlist also works with the
old flag, so restoring only the configuration is safe.

The `live.streams` entry gives Live a stream name. If `go2rtc.streams` has no
matching entry, the frontend uses the built-in jsmpeg player. A same-name
go2rtc stream that already exists in your configuration is left untouched and
may be used instead.

## Detection sizing

Frigate derives detection dimensions from the probed video:

- The short side is scaled to at most 720 pixels.
- Smaller videos are not upscaled.
- Width and height are rounded down to even numbers.
- The detection frame rate is the probed frame rate rounded to the nearest
  whole number and clamped between 1 and 10 frames per second.

You can change these values later in the camera configuration if needed.

## Codec and live view limits

Frigate can detect and record common codecs that FFmpeg supports, including
H.264 and HEVC. Browser live view is more restrictive:

- H.264 is the safest choice for live view in all supported browsers.
- HEVC/H.265 may not play in browsers that do not support it. If you need MSE,
  WebRTC, or audio, add your own go2rtc stream with the same name as the camera.
  Frigate does not create, modify, or delete that stream.
- A file with no video stream, invalid dimensions, or a corrupt container is
  rejected before any configuration is written.
- Loop gap generation requires a codec that the bundled FFmpeg can encode. If
  the source video or audio codec cannot be matched, camera creation fails with
  an explanatory error.

Without a matching go2rtc stream, Live uses the built-in jsmpeg player. jsmpeg
is served directly by the Frigate output process and does not depend on go2rtc.
Its resolution and frame rate follow the camera output rather than the source
file, and it does not include audio. If jsmpeg is not sufficient, configure a
same-name go2rtc stream yourself and restart Frigate.

## Source file behavior

Frigate does not upload, copy, move, or delete the source video. Deleting the
camera removes only the camera configuration and the generated gap and playlist
under `/config/.local_video_loop/<camera>/`. The file remains in
`/media/frigate` and can be selected again later.

Do not edit or delete the file while the camera is running. If the file
changes or disappears, detection, recording, and live view for that camera
stop until the file is restored or the camera is reconfigured.
