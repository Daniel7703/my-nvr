---
id: xiaomi_camera
title: Xiaomi Cameras
---

Frigate bundles go2rtc 1.9.14, which includes a native `xiaomi://` source for
cameras in the Mi Home ecosystem. It uses Xiaomi's `miss`/`cs2` P2P protocols,
so the camera does not need an RTSP or ONVIF server.

## Requirements

- go2rtc 1.9.14 or newer. Current Frigate images include it.
- The camera must be online in the Mi Home app and reachable on the same LAN as
  the Frigate host.
- The Frigate host needs internet access each time go2rtc connects to the
  camera. Xiaomi's cloud supplies the encryption keys; video traffic stays local.
- Docker deployments must use host networking. With the default bridge network,
  go2rtc registers the container's private address with the Xiaomi cloud and the
  camera cannot reach it, which shows up as `read udp ... i/o timeout`.

## Xiaomi Smart Camera C700

The C700 is supported by go2rtc 1.9.14:

| Setting | Value |
| --- | --- |
| Model | `chuangmi.camera.81ac1` |
| Protocol | `cs2` |
| Video | HEVC/H.265 |
| Audio | OPUS |

Other models use the same flow but may need a different `model` value. The list
of known cameras is maintained in
[go2rtc issue #1982](https://github.com/AlexxIT/go2rtc/issues/1982).

## Add the camera

1. Temporarily expose the go2rtc web interface. In Docker, add `1984:1984` to
   the Frigate service ports and restart the container. Remove the mapping after
   the account is added.
2. Open `http://<frigate-host>:1984/`, select **Add > Xiaomi**, and sign in with
   the same Xiaomi account and region as the Mi Home app.
3. Complete the captcha or verification code, then choose the region and select
   **Load devices**.
4. Copy the `xiaomi://` URL shown for the C700.
5. Copy the account token from the generated go2rtc config:
   - Docker: `docker exec -it frigate cat /dev/shm/go2rtc.yaml`
   - This repository's development harness: `.devrun/go2rtc.local.yaml`
6. Add the account and stream to the Frigate configuration and restart Frigate.

```yaml
go2rtc:
  xiaomi:
    "<account_id>": "<token>"
  streams:
    xiaomi_c700: xiaomi://<account_id>:cn@192.168.1.13?did=<did>&model=chuangmi.camera.81ac1

cameras:
  xiaomi_c700:
    ffmpeg:
      inputs:
        - path: rtsp://127.0.0.1:8554/xiaomi_c700
          roles:
            - detect
            - record
```

The `xiaomi://` URL contains the account ID, region, camera IP, DID, and model.
Keep the account token out of source control; it grants access to the camera
list and stream keys for the Xiaomi account.

## Quality and live view

The default quality is `subtype=2`. Use `subtype=hd`, `subtype=sd`, or a number
from 0 to 5 when the default is not the stream you want. Some newer cameras use
`subtype=3` for HD. Dual-lens models can select the second lens with
`channel=2`.

The C700 sends HEVC. Frigate can detect and record HEVC, but most browsers
cannot play HEVC over WebRTC. Add an H.264 stream for live view when needed:

```yaml
go2rtc:
  streams:
    xiaomi_c700_h264: ffmpeg:xiaomi_c700#video=h264#hardware
```

Transcoding adds CPU or GPU load. Use it only for live playback, not as the
source for detection and recording.

## Docker networking

Use host networking so the camera can reach go2rtc's P2P listener:

```yaml
services:
  frigate:
    network_mode: host
```

If host networking is not possible, the Xiaomi source may connect but fail with
UDP read timeouts after the cloud handshake.

## Limitations

- Internet access is required for the key exchange on every new connection.
- Supported models and firmware vary. The `cs2` protocol is the most reliable;
  older `tutk` cameras are less reliable.
- The Xiaomi account token can expire or be invalidated. Repeat the login flow
  and update the token if the stream stops with an authentication error.
- Some cameras occasionally log `miss: read media: cs2: pop buffer is full`.
  Let one go2rtc instance ingest the camera and share that stream with other
  consumers instead of opening multiple connections.
- This integration does not add a Mi Home login UI, proxy Xiaomi cloud APIs, or
  change camera settings. The account is added through the go2rtc web interface.
