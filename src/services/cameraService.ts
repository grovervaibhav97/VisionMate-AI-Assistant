export type CameraFacing = 'environment' | 'user';

export interface CameraStartResult {
  stream: MediaStream;
  facingMode: CameraFacing;
  hasMultipleCameras: boolean;
  torchSupported: boolean;
  label: string;
}

export function mapCameraError(err: unknown, language: 'en' | 'hi'): string {
  const name = (err as { name?: string })?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return language === 'hi'
      ? 'कैमरा अनुमति अस्वीकृत कर दी गई है। कृपया अपने ब्राउज़र की साइट सेटिंग्स में कैमरा अनुमति दें और पुनः प्रयास करें।'
      : 'Camera permission was denied. Please allow camera access in your browser site settings and tap Start Camera.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return language === 'hi'
      ? 'इस डिवाइस पर कोई कैमरा उपलब्ध नहीं मिला।'
      : 'No camera was found on this device. Please connect a camera and try again.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return language === 'hi'
      ? 'कैमरा किसी अन्य ऐप द्वारा उपयोग में है। कृपया अन्य कैमरा ऐप बंद करें।'
      : 'Camera is currently in use by another application. Close other camera apps and retry.';
  }
  if (name === 'OverconstrainedError') {
    return language === 'hi'
      ? 'चयनित कैमरा मोड समर्थित नहीं है। डिफ़ॉल्ट कैमरे पर स्विच किया जा रहा है।'
      : 'Selected camera constraints are not supported; falling back to default camera.';
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    return language === 'hi'
      ? 'इस ब्राउज़र या असुरक्षित HTTP कनेक्शन पर कैमरा समर्थित नहीं है। कृपया HTTPS का उपयोग करें।'
      : 'Camera API is unavailable. Ensure you are using a modern browser over HTTPS.';
  }
  return language === 'hi'
    ? 'कैमरा शुरू करने में समस्या आई। कृपया पुनः प्रयास करें।'
    : 'Unable to start camera. Please check permissions and try again.';
}

export async function checkAvailableCameras(): Promise<MediaDeviceInfo[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter((d) => d.kind === 'videoinput');
}

export function checkTorchSupport(stream: MediaStream | null): boolean {
  if (!stream) return false;
  const track = stream.getVideoTracks()[0];
  if (!track || typeof track.getCapabilities !== 'function') return false;
  try {
    const caps = track.getCapabilities() as MediaTrackCapabilities & { torch?: boolean };
    return Boolean(caps.torch);
  } catch {
    return false;
  }
}

export async function setTorchEnabled(
  stream: MediaStream | null,
  enabled: boolean
): Promise<boolean> {
  if (!stream) return false;
  const track = stream.getVideoTracks()[0];
  if (!track || typeof track.applyConstraints !== 'function') return false;
  try {
    await track.applyConstraints({
      advanced: [{ torch: enabled } as MediaTrackConstraintSet & { torch?: boolean }],
    });
    return true;
  } catch {
    return false;
  }
}

export async function startCameraStream(
  preferredFacing: CameraFacing = 'environment',
  waitForHardwareRelease = false
): Promise<CameraStartResult> {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error('MediaDevices API not supported');
  }

  // Android hardware needs a brief pause after stopping tracks before reopening the opposite lens
  if (waitForHardwareRelease) {
    await new Promise((r) => setTimeout(r, 140));
  }

  const isMobile = /android|iphone|ipad|ipod/i.test(navigator.userAgent);
  const idealWidth = isMobile ? 720 : 960;
  const idealHeight = isMobile ? 540 : 720;

  let stream: MediaStream;
  let actualFacing: CameraFacing = preferredFacing;

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: preferredFacing },
        width: { ideal: idealWidth, max: 1280 },
        height: { ideal: idealHeight, max: 960 },
        frameRate: { ideal: 24, max: 30 },
      },
    });
  } catch (err) {
    const errName = (err as { name?: string })?.name;
    if (errName === 'OverconstrainedError' || errName === 'NotFoundError') {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: true,
      });
    } else {
      throw err;
    }
  }

  const track = stream.getVideoTracks()[0];
  const settings = track?.getSettings?.();
  if (settings?.facingMode === 'user' || settings?.facingMode === 'environment') {
    actualFacing = settings.facingMode;
  }

  const cameras = await checkAvailableCameras();

  return {
    stream,
    facingMode: actualFacing,
    hasMultipleCameras: cameras.length > 1 || isMobile,
    torchSupported: checkTorchSupport(stream),
    label: track?.label || (actualFacing === 'environment' ? 'Rear Camera' : 'Front Camera'),
  };
}

export function stopCameraStream(stream: MediaStream | null): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // Ignore already stopped track
    }
  }
}

export function captureVideoFrameBase64(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  options: { maxWidth?: number; quality?: number } = {}
): { base64: string; width: number; height: number } | null {
  if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
    return null;
  }

  const maxWidth = options.maxWidth ?? 640;
  const quality = options.quality ?? 0.72;

  const scale = Math.min(1, maxWidth / video.videoWidth);
  const targetWidth = Math.round(video.videoWidth * scale);
  const targetHeight = Math.round(video.videoHeight * scale);

  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.drawImage(video, 0, 0, targetWidth, targetHeight);
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  const base64 = dataUrl.split(',')[1] || '';
  if (!base64) return null;

  return { base64, width: targetWidth, height: targetHeight };
}
