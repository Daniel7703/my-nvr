(() => {
  "use strict";

  const STORAGE_PREFIX = "frigate.phoneCamera.";
  const RECONNECT_DELAYS = [2000, 5000, 10000];
  const ICE_GATHER_TIMEOUT = 4000;
  const STATS_INTERVAL = 1000;

  const els = {
    pairPanel: document.getElementById("pair-panel"),
    pairForm: document.getElementById("pair-form"),
    pairCamera: document.getElementById("pair-camera"),
    pairCode: document.getElementById("pair-code"),
    pairButton: document.getElementById("pair-button"),
    pairError: document.getElementById("pair-error"),
    publishPanel: document.getElementById("publish-panel"),
    cameraName: document.getElementById("camera-name"),
    tokenState: document.getElementById("token-state"),
    connectionBadge: document.getElementById("connection-badge"),
    statusText: document.getElementById("status-text"),
    bitrateText: document.getElementById("bitrate-text"),
    resolutionText: document.getElementById("resolution-text"),
    codecText: document.getElementById("codec-text"),
    wakeLockText: document.getElementById("wake-lock-text"),
    startButton: document.getElementById("start-button"),
    stopButton: document.getElementById("stop-button"),
    forgetButton: document.getElementById("forget-button"),
    publishError: document.getElementById("publish-error"),
    preview: document.getElementById("preview"),
    resolution: document.getElementById("resolution"),
    frameRate: document.getElementById("frame-rate"),
  };

  const state = {
    camera: null,
    credential: null,
    pc: null,
    stream: null,
    wakeLock: null,
    statsTimer: null,
    reconnectTimer: null,
    reconnectAttempts: 0,
    publishing: false,
    hiddenPaused: false,
    lastStats: null,
    codec: null,
  };

  class PublishError extends Error {}

  function storageKey(camera) {
    return `${STORAGE_PREFIX}${camera}`;
  }

  function loadCredential(camera) {
    try {
      const raw = window.localStorage.getItem(storageKey(camera));
      if (!raw) {
        return null;
      }
      const parsed = JSON.parse(raw);
      if (
        typeof parsed.token !== "string" ||
        typeof parsed.expires_at !== "number" ||
        parsed.expires_at * 1000 <= Date.now()
      ) {
        window.localStorage.removeItem(storageKey(camera));
        return null;
      }
      return parsed;
    } catch {
      window.localStorage.removeItem(storageKey(camera));
      return null;
    }
  }

  function saveCredential(camera, credential) {
    window.localStorage.setItem(
      storageKey(camera),
      JSON.stringify({
        token: credential.token,
        expires_at: credential.expires_at,
      }),
    );
  }

  function clearCredential(camera) {
    if (camera) {
      window.localStorage.removeItem(storageKey(camera));
    }
  }

  function showPairingError(message) {
    els.pairError.textContent = message;
    els.pairError.hidden = false;
  }

  function clearPairingError() {
    els.pairError.textContent = "";
    els.pairError.hidden = true;
  }

  function showPublishError(message) {
    els.publishError.textContent = message;
    els.publishError.hidden = false;
  }

  function clearPublishError() {
    els.publishError.textContent = "";
    els.publishError.hidden = true;
  }

  function setBadge(label, tone) {
    els.connectionBadge.textContent = label;
    els.connectionBadge.classList.toggle("live", tone === "live");
    els.connectionBadge.classList.toggle("error", tone === "error");
  }

  function setStatus(message) {
    els.statusText.textContent = message;
  }

  function setWakeLockStatus(message) {
    els.wakeLockText.textContent = message;
  }

  function showPairPanel(camera, code) {
    els.publishPanel.hidden = true;
    els.pairPanel.hidden = false;
    els.pairCamera.value = camera || "";
    els.pairCode.value = code || "";
    if (camera) {
      els.pairCamera.readOnly = true;
    }
  }

  function showPublishPanel(camera) {
    els.pairPanel.hidden = true;
    els.publishPanel.hidden = false;
    els.cameraName.textContent = camera;
    const expires = new Date(state.credential.expires_at * 1000);
    els.tokenState.textContent = `Paired until ${expires.toLocaleString()}`;
    setBadge("Idle", "idle");
    setStatus("Not publishing");
    els.startButton.hidden = false;
    els.stopButton.hidden = true;
  }

  function handleStoredCamera(camera, code) {
    const credential = loadCredential(camera);
    if (credential) {
      state.camera = camera;
      state.credential = credential;
      showPublishPanel(camera);
      return;
    }

    if (code) {
      showPairPanel(camera, code);
      showPairingError(
        "No valid pairing is stored on this phone. Confirm the code below to pair.",
      );
    } else {
      showPairPanel(camera, "");
    }
  }

  async function readJson(response) {
    try {
      return await response.json();
    } catch {
      return null;
    }
  }

  async function pair(camera, code) {
    let response;
    try {
      response = await fetch("api/phone_camera/pair", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-TOKEN": "1",
        },
        body: JSON.stringify({ camera, code }),
      });
    } catch {
      throw new PublishError(
        "Could not reach myVision. Check the HTTPS certificate and that this phone is on the same network.",
      );
    }

    const body = await readJson(response);
    if (response.ok && body && body.device_token) {
      return {
        token: body.device_token,
        expires_at: body.expires_at,
      };
    }

    if (response.status === 401) {
      throw new PublishError(
        "The pairing code is invalid, expired, or already used. Ask an administrator for a new code.",
      );
    }
    if (response.status === 429) {
      throw new PublishError(
        "Too many pairing attempts. Wait a minute and try again.",
      );
    }
    if (response.status === 503) {
      throw new PublishError(
        "Pairing is unavailable because authentication is disabled on this myVision server.",
      );
    }

    throw new PublishError(
      (body && (body.message || body.detail)) ||
        `Pairing failed with HTTP ${response.status}.`,
    );
  }

  async function onSubmitPair(event) {
    event.preventDefault();
    clearPairingError();

    const camera = els.pairCamera.value.trim();
    const code = els.pairCode.value.trim();
    if (!camera || !code) {
      showPairingError("Enter both the camera name and the pairing code.");
      return;
    }

    els.pairButton.disabled = true;
    els.pairButton.textContent = "Pairing...";

    try {
      const credential = await pair(camera, code);
      try {
        saveCredential(camera, credential);
      } catch {
        throw new PublishError(
          "This browser blocked local storage. Allow site data so the pairing can be remembered.",
        );
      }
      state.camera = camera;
      state.credential = credential;

      history.replaceState(null, "", window.location.pathname);
      showPublishPanel(camera);
      clearPublishError();
      setStatus("Paired. Tap Start publishing.");
    } catch (error) {
      showPairingError(
        error instanceof PublishError
          ? error.message
          : "Pairing failed. Try again.",
      );
    } finally {
      els.pairButton.disabled = false;
      els.pairButton.textContent = "Pair";
    }
  }

  function waitForIceGathering(pc, timeout) {
    if (pc.iceGatheringState === "complete") {
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      let finished = false;
      const done = () => {
        if (finished) {
          return;
        }
        finished = true;
        pc.removeEventListener("icegatheringstatechange", onChange);
        clearTimeout(timer);
        resolve();
      };
      const onChange = () => {
        if (pc.iceGatheringState === "complete") {
          done();
        }
      };
      const timer = setTimeout(done, timeout);
      pc.addEventListener("icegatheringstatechange", onChange);
    });
  }

  function offerHasH264(sdp) {
    return /a=rtpmap:\d+ H264\/90000/i.test(sdp);
  }

  function preferredVideoCodecs() {
    if (
      typeof RTCRtpSender === "undefined" ||
      typeof RTCRtpSender.getCapabilities !== "function"
    ) {
      return null;
    }

    const capabilities = RTCRtpSender.getCapabilities("video");
    if (!capabilities || !capabilities.codecs) {
      return null;
    }

    const usable = capabilities.codecs.filter((codec) =>
      /video\/H264|video\/rtx/i.test(codec.mimeType),
    );
    return usable.length > 0 ? usable : null;
  }

  async function getMedia() {
    if (!window.isSecureContext) {
      throw new PublishError(
        "This page must be opened over HTTPS. Open myVision with a certificate this phone trusts; HTTP fallback is not supported.",
      );
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new PublishError(
        "This browser does not expose camera capture. Open the page over HTTPS in a browser that supports getUserMedia.",
      );
    }

    const constraints = {
      audio: false,
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: Number(els.resolution.value) },
        height: {
          ideal:
            els.resolution.value === "1920"
              ? 1080
              : els.resolution.value === "640"
                ? 480
                : 720,
        },
        frameRate: { ideal: Number(els.frameRate.value) },
      },
    };

    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (error) {
      if (error && error.name === "OverconstrainedError") {
        showPublishError(
          "The requested resolution or frame rate is not available. Using the closest camera mode.",
        );
        return await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" } },
        });
      }
      throw error;
    }
  }

  function mediaErrorMessage(error) {
    const name = error && error.name;
    if (name === "NotAllowedError" || name === "SecurityError") {
      return "Camera permission was denied. Allow camera access for this site in the browser settings and try again.";
    }
    if (name === "NotFoundError" || name === "DevicesNotFoundError") {
      return "No camera was found on this phone.";
    }
    if (name === "NotReadableError" || name === "TrackStartError") {
      return "The camera is already in use by another app. Close the other app and try again.";
    }
    return "Could not start the camera. Close other camera apps and try again.";
  }

  async function requestWakeLock() {
    if (!("wakeLock" in navigator)) {
      setWakeLockStatus("Not supported. Keep the screen on manually.");
      return;
    }

    try {
      state.wakeLock = await navigator.wakeLock.request("screen");
      setWakeLockStatus("Active");
      state.wakeLock.addEventListener("release", () => {
        state.wakeLock = null;
        if (state.publishing) {
          setWakeLockStatus("Released. Keep the screen on manually.");
        }
      });
    } catch {
      state.wakeLock = null;
      setWakeLockStatus("Could not request. Keep the screen on manually.");
    }
  }

  function releaseWakeLock() {
    if (state.wakeLock) {
      const lock = state.wakeLock;
      state.wakeLock = null;
      lock.release().catch(() => {});
    }
    setWakeLockStatus("Not requested");
  }

  function stopStats() {
    if (state.statsTimer !== null) {
      clearInterval(state.statsTimer);
      state.statsTimer = null;
    }
    state.lastStats = null;
    els.bitrateText.textContent = "-";
    els.codecText.textContent = "-";
    els.resolutionText.textContent = "-";
  }

  async function pollStats() {
    if (!state.pc) {
      return;
    }

    let report;
    try {
      report = await state.pc.getStats();
    } catch {
      return;
    }
    const now = performance.now();
    let sent = 0;
    let frameWidth = 0;
    let frameHeight = 0;

    report.forEach((entry) => {
      if (entry.type === "outbound-rtp" && entry.kind === "video") {
        sent = entry.bytesSent || 0;
        frameWidth = entry.frameWidth || 0;
        frameHeight = entry.frameHeight || 0;
      }
    });

    if (frameWidth && frameHeight) {
      els.resolutionText.textContent = `${frameWidth}x${frameHeight}`;
    }

    if (state.lastStats) {
      const elapsed = (now - state.lastStats.time) / 1000;
      const bits = Math.max(0, sent - state.lastStats.sent) * 8;
      const kbps = elapsed > 0 ? Math.round(bits / elapsed / 1000) : 0;
      els.bitrateText.textContent =
        kbps >= 1000 ? `${(kbps / 1000).toFixed(1)} Mbps` : `${kbps} kbps`;
    }

    state.lastStats = { time: now, sent };
  }

  function startStats() {
    stopStats();
    els.codecText.textContent = state.codec || "H.264";
    void pollStats();
    state.statsTimer = window.setInterval(() => {
      void pollStats();
    }, STATS_INTERVAL);
  }

  function clearReconnectTimer() {
    if (state.reconnectTimer !== null) {
      clearTimeout(state.reconnectTimer);
      state.reconnectTimer = null;
    }
  }

  function scheduleReconnect(reason) {
    if (!state.publishing || document.hidden) {
      return;
    }
    if (state.reconnectTimer !== null) {
      return;
    }
    if (state.reconnectAttempts >= RECONNECT_DELAYS.length) {
      setBadge("Lost", "error");
      setStatus("Connection lost");
      showPublishError(
        "Could not re-establish the WebRTC session. Confirm the phone can reach port 8555 over TCP and UDP, then tap Start publishing.",
      );
      void stopPublishing({ reason: "gave_up", keepError: true });
      return;
    }

    const delay = RECONNECT_DELAYS[state.reconnectAttempts];
    state.reconnectAttempts += 1;
    setBadge("Reconnecting", "error");
    setStatus(
      `Connection ${reason}. Reconnecting in ${Math.round(delay / 1000)}s`,
    );

    state.reconnectTimer = window.setTimeout(() => {
      state.reconnectTimer = null;
      if (!state.publishing || document.hidden) {
        return;
      }
      void restartPublishing();
    }, delay);
  }

  function attachConnectionHandlers(pc) {
    pc.addEventListener("connectionstatechange", () => {
      if (pc !== state.pc) {
        return;
      }

      switch (pc.connectionState) {
        case "connected":
          state.reconnectAttempts = 0;
          setBadge("Live", "live");
          setStatus("Publishing");
          clearPublishError();
          break;
        case "disconnected":
          setBadge("Unstable", "error");
          setStatus("Connection interrupted");
          break;
        case "failed":
          scheduleReconnect("failed");
          break;
        default:
          break;
      }
    });

    pc.addEventListener("iceconnectionstatechange", () => {
      if (pc !== state.pc) {
        return;
      }
      if (
        pc.iceConnectionState === "failed" &&
        pc.connectionState !== "failed"
      ) {
        scheduleReconnect("lost");
      }
    });
  }

  async function publish(camera, credential) {
    const media = await getMedia();
    state.stream = media;
    els.preview.srcObject = media;

    if (document.hidden) {
      throw new PublishError(
        "The page moved to the background. Return to the page and tap Start publishing.",
      );
    }

    try {
      await els.preview.play();
    } catch {
      // Autoplay of a muted local preview is normally allowed; ignore here so
      // that publishing can still proceed if the browser blocks it.
    }

    const videoTrack = media.getVideoTracks()[0];
    if (!videoTrack) {
      throw new PublishError("The phone did not provide a video track.");
    }

    const settings = videoTrack.getSettings();
    if (settings.width && settings.height) {
      els.resolutionText.textContent = `${settings.width}x${settings.height}`;
    }

    const pc = new RTCPeerConnection({ iceServers: [] });
    state.pc = pc;
    attachConnectionHandlers(pc);

    const transceiver = pc.addTransceiver(videoTrack, {
      direction: "sendonly",
      streams: [media],
    });

    const codecs = preferredVideoCodecs();
    if (codecs) {
      try {
        transceiver.setCodecPreferences(codecs);
      } catch {
        // Older browsers may not implement setCodecPreferences. The offer
        // check below still refuses VP8/VP9-only sessions.
      }
    }

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await waitForIceGathering(pc, ICE_GATHER_TIMEOUT);

    const sdp = pc.localDescription && pc.localDescription.sdp;
    if (!sdp || !offerHasH264(sdp)) {
      throw new PublishError(
        "This browser cannot offer H.264. Publishing with VP8 or VP9 only is not supported. Use a browser with H.264 support or the phone RTSP option.",
      );
    }

    if (document.hidden) {
      throw new PublishError(
        "The page moved to the background. Return to the page and tap Start publishing.",
      );
    }

    state.codec = "H.264";
    els.codecText.textContent = "H.264";

    let response;
    try {
      response = await fetch(
        `api/go2rtc/webrtc?dst=${encodeURIComponent(camera)}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/sdp",
            Accept: "application/sdp",
            "X-Phone-Camera-Token": credential.token,
          },
          body: sdp,
        },
      );
    } catch {
      throw new PublishError(
        "Could not reach myVision. Check the HTTPS certificate and that this phone can reach port 8555 over TCP and UDP.",
      );
    }

    if (response.status === 401) {
      throw new PublishError(
        "The publish credential expired or was revoked. Pair this phone again.",
      );
    }
    if (response.status === 404) {
      throw new PublishError(
        "The camera stream does not exist in go2rtc. Ask an administrator to recreate the phone camera.",
      );
    }
    if (!response.ok) {
      const detail = (await response.text()).trim();
      throw new PublishError(
        `myVision rejected the publish request (HTTP ${response.status}).${
          detail ? ` ${detail.slice(0, 200)}` : ""
        }`,
      );
    }

    const answer = await response.text();
    if (!answer || !/^v=0/m.test(answer)) {
      throw new PublishError("myVision returned an invalid SDP answer.");
    }

    await pc.setRemoteDescription({ type: "answer", sdp: answer });

    if (document.hidden) {
      throw new PublishError(
        "The page moved to the background. Return to the page and tap Start publishing.",
      );
    }

    await requestWakeLock();
    state.publishing = true;
    state.hiddenPaused = false;
    state.reconnectAttempts = 0;
    els.startButton.hidden = true;
    els.stopButton.hidden = false;
    els.resolution.disabled = true;
    els.frameRate.disabled = true;
    clearPublishError();
    startStats();
    // ICE can connect while setRemoteDescription resolves, so a handler may
    // already have set the live badge. Only show the waiting state if the
    // connection has not reached connected yet.
    if (pc.connectionState === "connected") {
      setBadge("Live", "live");
      setStatus("Publishing");
    } else {
      setBadge("Connecting", "idle");
      setStatus("Waiting for the media path");
    }
  }

  async function startPublishing() {
    if (state.publishing || !state.camera || !state.credential) {
      return;
    }
    if (document.hidden) {
      showPublishError(
        "The page is in the background. Return to this page and tap Start publishing.",
      );
      return;
    }

    clearPublishError();
    clearReconnectTimer();
    state.reconnectAttempts = 0;
    state.publishing = true;
    els.startButton.disabled = true;
    els.startButton.textContent = "Starting...";
    setBadge("Starting", "idle");
    setStatus("Requesting camera");

    try {
      await publish(state.camera, state.credential);
    } catch (error) {
      const message =
        error instanceof PublishError
          ? error.message
          : error && error.name && error.name !== "Error"
            ? mediaErrorMessage(error)
            : "Publishing failed. Check the camera permission and network, then try again.";

      if (
        error instanceof PublishError &&
        /credential expired or was revoked/.test(error.message)
      ) {
        clearCredential(state.camera);
        state.credential = null;
        await stopPublishing({ reason: "unauthorized" });
        showPairPanel(state.camera, "");
        showPairingError(message);
      } else {
        await stopPublishing({ reason: "error" });
        showPublishError(message);
        setBadge("Error", "error");
        setStatus("Not publishing");
      }
    } finally {
      els.startButton.disabled = false;
      els.startButton.textContent = "Start publishing";
    }
  }

  async function restartPublishing() {
    if (document.hidden) {
      return;
    }

    const camera = state.camera;
    const credential = state.credential;
    await stopPublishing({ reason: "reconnect", keepStatus: true });
    state.camera = camera;
    state.credential = credential;
    state.publishing = true;
    state.reconnectAttempts = Math.max(1, state.reconnectAttempts);
    els.startButton.disabled = true;
    els.startButton.textContent = "Reconnecting...";
    setStatus("Reconnecting");

    try {
      await publish(camera, credential);
    } catch (error) {
      if (
        error instanceof PublishError &&
        /credential expired or was revoked/.test(error.message)
      ) {
        clearCredential(camera);
        state.credential = null;
        await stopPublishing({ reason: "unauthorized" });
        showPairPanel(camera, "");
        showPairingError(error.message);
        return;
      }
      state.publishing = true;
      scheduleReconnect("failed");
    } finally {
      els.startButton.disabled = false;
      els.startButton.textContent = "Start publishing";
    }
  }

  async function stopPublishing(options = {}) {
    const {
      reason = "manual",
      keepError = false,
      keepStatus = false,
    } = options;

    state.publishing = false;
    clearReconnectTimer();
    stopStats();

    if (state.stream) {
      state.stream.getTracks().forEach((track) => track.stop());
      state.stream = null;
    }
    els.preview.srcObject = null;

    if (state.pc) {
      const pc = state.pc;
      state.pc = null;
      pc.close();
    }

    releaseWakeLock();
    els.startButton.hidden = false;
    els.stopButton.hidden = true;
    els.resolution.disabled = false;
    els.frameRate.disabled = false;

    if (reason !== "reconnect") {
      if (!keepStatus) {
        setBadge("Idle", "idle");
        setStatus(
          reason === "hidden"
            ? "Stopped because the page went to the background"
            : "Not publishing",
        );
      }
      if (!keepError) {
        clearPublishError();
      }
    }
  }

  async function onStart() {
    await startPublishing();
  }

  async function onStop() {
    await stopPublishing({ reason: "manual" });
  }

  function onForget() {
    clearCredential(state.camera);
    state.credential = null;
    void stopPublishing({ reason: "forget" });
    showPairPanel(state.camera || "", "");
    showPairingError(
      "This phone has been unpaired. Enter a new pairing code to publish again.",
    );
  }

  function onVisibilityChange() {
    if (document.hidden) {
      if (state.publishing) {
        state.hiddenPaused = true;
        void stopPublishing({ reason: "hidden" });
        setBadge("Paused", "idle");
        setStatus(
          "Publishing stopped because the page went to the background. Return and tap Start publishing.",
        );
        showPublishError(
          "Publishing stopped when the page was hidden. The camera was released and will not resume automatically.",
        );
      }
      return;
    }

    if (state.hiddenPaused) {
      state.hiddenPaused = false;
      setStatus("Ready. Tap Start publishing to resume.");
      showPublishError(
        "The previous capture session was released. Tap Start publishing to create a new one.",
      );
    }
  }

  function init() {
    const params = new URLSearchParams(window.location.search);
    const camera = (params.get("camera") || "").trim();
    const code = (params.get("code") || "").trim();

    els.pairForm.addEventListener("submit", (event) => {
      void onSubmitPair(event);
    });
    els.startButton.addEventListener("click", () => {
      void onStart();
    });
    els.stopButton.addEventListener("click", () => {
      void onStop();
    });
    els.forgetButton.addEventListener("click", onForget);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("beforeunload", () => {
      void stopPublishing({ reason: "unload" });
    });

    if (camera) {
      handleStoredCamera(camera, code);
    } else {
      const stored = Object.keys(window.localStorage).find((key) =>
        key.startsWith(STORAGE_PREFIX),
      );
      if (!code && stored) {
        const storedCamera = stored.slice(STORAGE_PREFIX.length);
        const credential = loadCredential(storedCamera);
        if (credential) {
          state.camera = storedCamera;
          state.credential = credential;
          showPublishPanel(storedCamera);
          return;
        }
      }
      showPairPanel("", code);
      if (code) {
        showPairingError(
          "Enter the camera name shown in myVision together with this pairing code.",
        );
      }
    }
  }

  init();
})();
