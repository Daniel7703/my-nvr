---
id: local_video
title: Local Video Files
---

import NavPath from "@site/src/components/NavPath";

Frigate can use a video file stored on the Frigate server as a camera source.
The file is decoded as a looping live stream, so it can be used to test
detection, recording, and live view without a network camera. This is useful
for demos, development, and reproducible test setups. It is not a replacement
for a real camera when current footage matters.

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
   frame rate, duration, and codec.
5. Click **Continue**, review the summary, then click **Save New Camera**.
6. Restart Frigate to apply all camera settings. Live preview uses the built-in
   jsmpeg player when no matching go2rtc restream exists. Detection and
   recording use the new configuration only after Frigate restarts.

## API behavior

The wizard uses dedicated endpoints for this workflow:

- `GET /api/local_videos` lists supported files in the media root.
- `POST /api/local_videos/probe` reads video and container metadata.
- `POST /api/local_videos/cameras` validates the file and creates the camera.

The create endpoint is different from the network camera flow. The network
wizard writes the camera through `PUT /api/config/set` and then adds go2rtc
streams separately. The local video endpoint writes only the camera
configuration and never calls the running go2rtc process. All three endpoints
require the `admin` role.

## Generated configuration

The wizard writes a camera with absolute paths and a looping FFmpeg input. It
does not write a `go2rtc` section. For a file named `driveway.mp4` and a camera
named `driveway_loop`, the result is equivalent to:

```yaml
cameras:
  driveway_loop:
    enabled: true
    ffmpeg:
      inputs:
        - path: /media/frigate/driveway.mp4
          input_args: -stream_loop -1 -re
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

The `-stream_loop -1` argument restarts the file when it reaches the end, and
`-re` reads it at the native frame rate. The same file feeds detection,
recording, and live view. Recording uses your existing global and per-camera
recording settings; adding the `record` role does not change retention.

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

Without a matching go2rtc stream, Live uses the built-in jsmpeg player. jsmpeg
is served directly by the Frigate output process and does not depend on go2rtc.
Its resolution and frame rate follow the camera output rather than the source
file, and it does not include audio. If jsmpeg is not sufficient, configure a
same-name go2rtc stream yourself and restart Frigate.

## Source file behavior

Frigate does not upload, copy, move, or delete the source video. Removing the
camera through Camera management removes only the camera configuration. The
file remains in `/media/frigate` and can be selected again later.

Do not edit or delete the file while the camera is running. If the file
changes or disappears, detection, recording, and live view for that camera
stop until the file is restored or the camera is reconfigured.
