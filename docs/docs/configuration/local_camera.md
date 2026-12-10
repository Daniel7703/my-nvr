---
id: local_camera
title: Server and Browser Cameras
---

import NavPath from "@site/src/components/NavPath";

Besides network streams and local video files, myVision can use a capture device
attached to the server or a camera attached to the browser that runs the myVision
web interface. Both options create a normal camera backed by a go2rtc restream.
The Camera Management connection editor shows where each camera gets its video
and lets an administrator change it without editing YAML.

## Server devices

A server device is a USB or built-in camera visible as `/dev/videoN` inside the
myVision container. This option requires a Linux host. The Add Camera wizard
lists capture devices, probes the selected device, and creates a camera whose
go2rtc stream runs FFmpeg against the V4L2 device and publishes H.264 RTSP. The
camera then reads the local restream at
`rtsp://127.0.0.1:8554/<camera>`.

The container needs the device nodes and permission to read them. Map the
devices and add the host video group:

```yaml
services:
  frigate:
    devices:
      - /dev/video0:/dev/video0
    group_add:
      - video
```

If the device is not in the container, the wizard reports that no capture
devices were found. If the device exists but cannot be opened, it reports the
device as unavailable instead of hiding it. Do not run two cameras on the same
device: myVision rejects a device that is already used by another local camera.

Changing the device updates the go2rtc stream and the detect resolution, then
restarts go2rtc. A change that fails validation leaves the previous stream in
place.

## Browser cameras

A browser camera captures video with the browser's `getUserMedia` API and
publishes it to myVision with WHIP. The stream stops when the tab is hidden or
closed, so this option is intended for a browser that stays open, such as a
tablet mounted near the camera.

Browser publishing requires:

- HTTPS or `localhost`, because browsers only expose camera capture in a secure
  context.
- A browser with H.264 WebRTC support. VP8-only or VP9-only browsers are
  rejected before publishing starts.
- A foreground tab for the whole publishing session.

Creating the camera issues a short-lived publishing token. The default lifetime
is 10 minutes. Open the camera's connection information in Camera Management to
issue a new token and start publishing again. Another browser that tries to
publish the same camera is rejected until the current publisher stops or its
token expires.

## Connection information

Open <NavPath path="Settings > Global configuration > Camera management" />,
click the pencil next to a camera, and use the **Connection information**
section. It shows the normalized source type, upstream address, FFmpeg inputs
and roles, go2rtc stream, WebUI address, ONVIF host, and current status.

Editing depends on the source:

- A network camera with an exclusive go2rtc stream can change the go2rtc source.
  The stream restarts and the new source applies immediately.
- A network camera with direct FFmpeg inputs can change one input. The change is
  written through the configuration endpoint and applies without a full
  restart.
- A shared go2rtc stream is read only in this editor because changing it would
  affect other cameras. Edit the shared stream configuration instead.
- A local video file or directory can be replaced only with the same source
  type. myVision probes the new source, rebuilds the generated playlist, and
  reports whether a restart is required.
- A server device can be replaced with another available device.
- Phone and browser cameras are read only here. Use the pairing or publishing
  entry to pair a phone again or issue a new browser publishing token.

Credentials are masked by default. An administrator can reveal the raw upstream
address temporarily; the raw value is never loaded with the normal detail
response. To remove saved credentials, explicitly clear them and confirm. If a
new address cannot be probed, the editor asks for confirmation before saving it.

## API behavior

The connection editor uses these endpoints:

- `GET /api/cameras/{camera}/connection` returns the normalized detail with
  masked credentials.
- `GET /api/cameras/{camera}/connection/raw` returns the unmasked addresses to
  an administrator and sets `Cache-Control: no-store`.
- `PUT /api/cameras/{camera}/connection` changes a network source or a server
  device. A failed probe returns `code=probe_failed` and `can_confirm=true`;
  send `confirm_probe_failure=true` to save anyway.
- `PUT /api/local_videos/cameras/{camera}/source` replaces a local video source
  with the same source type.

All of these endpoints require the `admin` role. Phone and browser cameras
return a conflict response when an edit is attempted, and their connection
details remain read only.
