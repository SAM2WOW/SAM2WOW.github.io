(() => {
  const player = document.querySelector("[data-wmp-player]");
  if (!player) return;

  const audio = player.querySelector("[data-wmp-audio]");
  const playButton = player.querySelector("[data-wmp-play]");
  const stopButton = player.querySelector("[data-wmp-stop]");
  const muteButton = player.querySelector("[data-wmp-mute]");
  const seek = player.querySelector("[data-wmp-seek]");
  const volume = player.querySelector("[data-wmp-volume]");
  const time = player.querySelector("[data-wmp-time]");
  const status = player.querySelector("[data-wmp-status]");
  let seeking = false;

  const formatTime = (seconds) => {
    if (!Number.isFinite(seconds)) return "0:00";
    const minutes = Math.floor(seconds / 60);
    const remainder = Math.floor(seconds % 60).toString().padStart(2, "0");
    return `${minutes}:${remainder}`;
  };

  const updateTime = () => {
    const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
    time.textContent = `${formatTime(audio.currentTime)} / ${formatTime(duration)}`;
    if (!seeking && duration) {
      seek.value = Math.round((audio.currentTime / duration) * 1000);
      seek.style.setProperty("--seek-progress", `${Number(seek.value) / 10}%`);
    }
  };

  const showPlayState = () => {
    const playing = !audio.paused && !audio.ended;
    playButton.classList.toggle("is-playing", playing);
    playButton.setAttribute("aria-label", playing ? "Pause" : "Play");
    status.textContent = playing ? "Playing · 64 kbps" : audio.currentTime ? "Paused" : "Ready · 64 kbps";
  };

  playButton.addEventListener("click", async () => {
    if (audio.paused) {
      try {
        await audio.play();
      } catch {
        status.textContent = "Playback unavailable";
      }
    } else {
      audio.pause();
    }
  });

  stopButton.addEventListener("click", () => {
    audio.pause();
    audio.currentTime = 0;
    updateTime();
    showPlayState();
  });

  seek.addEventListener("input", () => {
    seeking = true;
    seek.style.setProperty("--seek-progress", `${Number(seek.value) / 10}%`);
    const preview = (Number(seek.value) / 1000) * (audio.duration || 0);
    time.textContent = `${formatTime(preview)} / ${formatTime(audio.duration)}`;
  });

  seek.addEventListener("change", () => {
    if (audio.duration) audio.currentTime = (Number(seek.value) / 1000) * audio.duration;
    seeking = false;
    updateTime();
  });

  volume.addEventListener("input", () => {
    audio.volume = Number(volume.value);
    audio.muted = false;
    muteButton.classList.remove("is-muted");
    muteButton.setAttribute("aria-label", "Mute");
  });

  muteButton.addEventListener("click", () => {
    audio.muted = !audio.muted;
    muteButton.classList.toggle("is-muted", audio.muted);
    muteButton.setAttribute("aria-label", audio.muted ? "Unmute" : "Mute");
  });

  // Spectrum visualiser + a global level the background and mascot react to.
  // The audio graph is only built on the first play (needs a user gesture).
  const ARX = (window.ARX = window.ARX || {});
  const screen = player.querySelector(".wmp-screen");
  const viz = document.createElement("canvas");
  viz.className = "wmp-viz";
  viz.setAttribute("aria-hidden", "true");
  screen.prepend(viz);
  const vizCtx = viz.getContext("2d");
  let analyser = null;
  let bins = null;
  let vizFrame = 0;

  const buildGraph = () => {
    if (analyser) return;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    try {
      const context = new AudioContextClass();
      const source = context.createMediaElementSource(audio);
      analyser = context.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.78;
      source.connect(analyser);
      analyser.connect(context.destination);
      bins = new Uint8Array(analyser.frequencyBinCount);
      audio.addEventListener("play", () => context.resume());
      context.resume();
    } catch {
      analyser = null;
    }
  };

  const drawViz = () => {
    if (audio.paused || audio.ended) {
      ARX.level = 0;
      vizFrame = 0;
      return;
    }
    vizFrame = requestAnimationFrame(drawViz);
    if (!analyser) return;
    analyser.getByteFrequencyData(bins);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.round(viz.clientWidth * dpr);
    const height = Math.round(viz.clientHeight * dpr);
    if (viz.width !== width || viz.height !== height) {
      viz.width = width;
      viz.height = height;
    }
    let bass = 0;
    for (let i = 1; i < 7; i += 1) bass += bins[i];
    const level = Math.pow(bass / (6 * 255), 2.2);
    ARX.level += (level - ARX.level) * (level > ARX.level ? 0.6 : 0.12);

    vizCtx.clearRect(0, 0, width, height);
    const count = 28;
    const gap = 2 * dpr;
    const barWidth = (width - gap * (count - 1)) / count;
    const gradient = vizCtx.createLinearGradient(0, height, 0, 0);
    gradient.addColorStop(0, "rgba(40, 150, 255, 0.85)");
    gradient.addColorStop(0.6, "rgba(120, 240, 255, 0.7)");
    gradient.addColorStop(1, "rgba(255, 233, 51, 0.9)");
    vizCtx.fillStyle = gradient;
    for (let i = 0; i < count; i += 1) {
      const value = bins[2 + Math.floor((i / count) * 44)] / 255;
      const barHeight = Math.max(dpr, value * value * height * 0.92);
      vizCtx.fillRect(i * (barWidth + gap), height - barHeight, barWidth, barHeight);
    }
  };

  audio.addEventListener("play", () => {
    buildGraph();
    player.classList.add("is-playing");
    if (!vizFrame) vizFrame = requestAnimationFrame(drawViz);
  });
  ["pause", "ended"].forEach((type) => audio.addEventListener(type, () => player.classList.remove("is-playing")));

  audio.volume = Number(volume.value);
  seek.style.setProperty("--seek-progress", "0%");
  audio.addEventListener("loadedmetadata", updateTime);
  audio.addEventListener("timeupdate", updateTime);
  audio.addEventListener("play", showPlayState);
  audio.addEventListener("pause", showPlayState);
  audio.addEventListener("ended", showPlayState);
})();
