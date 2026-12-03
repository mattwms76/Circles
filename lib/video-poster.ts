import {
  fitWithinEdge,
  posterCaptureSeconds,
  VIDEO_POSTER_CAPTURE,
} from "./video-upload-policy";

const WEB_POSTER_TIMEOUT_MS = 8_000;
const WEB_POSTER_JPEG_QUALITY = 0.8;

/**
 * Web poster: load the picked file in a detached <video>, seek to the poster time and draw that
 * frame to a canvas. Returns null where there is no DOM (tests, server) or on any failure, so the
 * post still publishes without a poster. Native builds use video-poster.native.ts.
 */
export async function createVideoPosterBase64(
  uri: string,
): Promise<string | null> {
  if (typeof document === "undefined") return null;
  try {
    return await grabWebFrame(uri);
  } catch {
    return null;
  }
}

function grabWebFrame(uri: string): Promise<string | null> {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    let settled = false;
    const finish = (value: string | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeAttribute("src");
      video.load();
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), WEB_POSTER_TIMEOUT_MS);
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.onerror = () => finish(null);
    video.onloadedmetadata = () => {
      video.currentTime = posterCaptureSeconds(video.duration);
    };
    video.onseeked = () => {
      const size = fitWithinEdge(
        video.videoWidth,
        video.videoHeight,
        VIDEO_POSTER_CAPTURE.maxEdge,
      );
      if (!size) return finish(null);
      const canvas = document.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      const context = canvas.getContext("2d");
      if (!context) return finish(null);
      context.drawImage(video, 0, 0, size.width, size.height);
      try {
        const dataUrl = canvas.toDataURL("image/jpeg", WEB_POSTER_JPEG_QUALITY);
        const base64 = dataUrl.split(",")[1];
        finish(dataUrl.startsWith("data:image/jpeg") && base64 ? base64 : null);
      } catch {
        // A tainted canvas (cross-origin source) cannot be read back.
        finish(null);
      }
    };
    video.src = uri;
  });
}
