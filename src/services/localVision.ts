import {
  DetectedObject,
  HazardUrgency,
  LightingCondition,
  SpatialZone,
  VisionAnalysisResponse,
} from '../types/vision';

export interface LocalFrameMetrics {
  meanBrightness: number; // 0..255
  sharpnessScore: number; // gradient energy
  motionDelta: number; // 0..1 compared to previous frame
  sceneSignatureDelta: number; // 0..1 compared to last spoken guidance anchor frame
  urgentMotionZone: SpatialZone | null;
  obstructionDetected: boolean;
  zoneDeltas: {
    left: number;
    center: number;
    right: number;
  };
  lighting: LightingCondition;
  isBlurry: boolean;
}

const SAMPLE_W = 64;
const SAMPLE_H = 48;

export class LocalVisionAnalyzer {
  private prevGray: Float32Array | null = null;
  private anchorGray: Float32Array | null = null;
  private lastGray: Float32Array | null = null;
  private sampleCanvas: HTMLCanvasElement | null = null;

  public analyzeVideo(video: HTMLVideoElement): LocalFrameMetrics | null {
    if (!video || video.readyState < 2 || video.videoWidth === 0) return null;

    if (!this.sampleCanvas) {
      this.sampleCanvas = document.createElement('canvas');
      this.sampleCanvas.width = SAMPLE_W;
      this.sampleCanvas.height = SAMPLE_H;
    }

    const ctx = this.sampleCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    ctx.drawImage(video, 0, 0, SAMPLE_W, SAMPLE_H);
    const { data } = ctx.getImageData(0, 0, SAMPLE_W, SAMPLE_H);
    const totalPixels = SAMPLE_W * SAMPLE_H;
    const gray = new Float32Array(totalPixels);

    let sumBrightness = 0;
    for (let i = 0; i < totalPixels; i++) {
      const idx = i * 4;
      const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      gray[i] = lum;
      sumBrightness += lum;
    }
    const meanBrightness = sumBrightness / totalPixels;

    // Gradient energy for blur/focus & obstruction estimation
    let gradSum = 0;
    let gradCount = 0;
    for (let y = 1; y < SAMPLE_H - 1; y++) {
      for (let x = 1; x < SAMPLE_W - 1; x++) {
        const idx = y * SAMPLE_W + x;
        const gx = Math.abs(gray[idx + 1] - gray[idx - 1]);
        const gy = Math.abs(gray[idx + SAMPLE_W] - gray[idx - SAMPLE_W]);
        gradSum += gx + gy;
        gradCount++;
      }
    }
    const sharpnessScore = gradCount > 0 ? gradSum / gradCount : 0;

    let motionDelta = 1;
    let leftDiff = 0;
    let centerDiff = 0;
    let rightDiff = 0;
    let leftCount = 0;
    let centerCount = 0;
    let rightCount = 0;

    if (this.prevGray && this.prevGray.length === totalPixels) {
      let totalDiff = 0;
      for (let y = 0; y < SAMPLE_H; y++) {
        for (let x = 0; x < SAMPLE_W; x++) {
          const i = y * SAMPLE_W + x;
          const d = Math.abs(gray[i] - this.prevGray[i]) / 255;
          totalDiff += d;
          if (x < SAMPLE_W / 3) {
            leftDiff += d;
            leftCount++;
          } else if (x > (SAMPLE_W * 2) / 3) {
            rightDiff += d;
            rightCount++;
          } else {
            centerDiff += d;
            centerCount++;
          }
        }
      }
      motionDelta = totalDiff / totalPixels;
    }

    let sceneSignatureDelta = 1;
    if (this.anchorGray && this.anchorGray.length === totalPixels) {
      let anchorDiff = 0;
      for (let i = 0; i < totalPixels; i++) {
        anchorDiff += Math.abs(gray[i] - this.anchorGray[i]) / 255;
      }
      sceneSignatureDelta = anchorDiff / totalPixels;
    }

    this.prevGray = gray;
    this.lastGray = gray;

    let lighting = LightingCondition.GOOD;
    if (meanBrightness < 30) lighting = LightingCondition.DARK;
    else if (meanBrightness < 66) lighting = LightingCondition.DIM;
    else if (meanBrightness > 238) lighting = LightingCondition.OVEREXPOSED;

    const zoneDeltas = {
      left: leftCount > 0 ? leftDiff / leftCount : 0,
      center: centerCount > 0 ? centerDiff / centerCount : 0,
      right: rightCount > 0 ? rightDiff / rightCount : 0,
    };

    const urgentMotionZone =
      zoneDeltas.center > 0.145
        ? SpatialZone.CENTER
        : zoneDeltas.left > 0.165
        ? SpatialZone.LEFT
        : zoneDeltas.right > 0.165
        ? SpatialZone.RIGHT
        : null;

    const obstructionDetected =
      meanBrightness < 24 || (sharpnessScore < 2.1 && meanBrightness < 120);

    return {
      meanBrightness,
      sharpnessScore,
      motionDelta,
      sceneSignatureDelta,
      urgentMotionZone,
      obstructionDetected,
      zoneDeltas,
      lighting,
      isBlurry: sharpnessScore < 6.0 && meanBrightness >= 30,
    };
  }

  /**
   * Captures the latest visual frame as the baseline anchor so slow camera pans
   * and gradual scene shifts are accurately measured against the last spoken update.
   */
  public commitAnchor(video?: HTMLVideoElement | null): void {
    if (video) {
      this.analyzeVideo(video);
    }
    if (this.lastGray) {
      this.anchorGray = new Float32Array(this.lastGray);
    }
  }

  public reset(): void {
    this.prevGray = null;
    this.anchorGray = null;
    this.lastGray = null;
  }

  /**
   * Deterministic offline/quota-exhausted fallback inspection.
   * Never hallucinates specific objects—reports only genuine pixel-level lighting/motion changes.
   */
  public buildLocalFallbackResponse(
    metrics: LocalFrameMetrics,
    language: 'en' | 'hi'
  ): VisionAnalysisResponse {
    const objects: DetectedObject[] = [];
    let urgentWarning: string | null = null;
    let summary = '';

    const highChangeZone = metrics.urgentMotionZone;

    if (metrics.obstructionDetected || metrics.lighting === LightingCondition.DARK) {
      urgentWarning =
        language === 'hi'
          ? 'कैमरे का दृश्य स्पष्ट नहीं या बहुत अंधेरा है। कृपया रुकें और अपने मोबिलिटी एड से रास्ता जांचें।'
          : 'Camera view appears obstructed or very dark. Please stop and verify the path with your mobility aid.';
      summary = urgentWarning;
    } else if (highChangeZone) {
      urgentWarning =
        language === 'hi'
          ? `लोकल मोशन अलर्ट: कैमरे के ${
              highChangeZone === SpatialZone.LEFT
                ? 'बाएँ'
                : highChangeZone === SpatialZone.RIGHT
                ? 'दाएँ'
                : 'सामने'
            } हिस्से में तेज़ हलचल या बदलाव दिखा है।`
          : `Local motion alert: Significant visual change detected in the ${highChangeZone} camera zone.`;

      const boxMap: Record<SpatialZone, [number, number, number, number]> = {
        [SpatialZone.LEFT]: [220, 40, 820, 320],
        [SpatialZone.CENTER]: [200, 340, 820, 660],
        [SpatialZone.RIGHT]: [220, 680, 820, 960],
      };

      objects.push({
        id: `local-${Date.now()}`,
        label: language === 'hi' ? 'संभावित हलचल / अवरोध' : 'Visual motion / possible obstacle',
        zone: highChangeZone,
        box_2d: boxMap[highChangeZone],
        isObstacle: true,
        urgency: HazardUrgency.CAUTION,
      });
      summary = urgentWarning;
    } else {
      summary =
        language === 'hi'
          ? 'ऑफ़लाइन लोकल मोड सक्रिय है। मुख्य AI सेवा उपलब्ध न होने के कारण केवल प्रकाश और गति की जांच हो रही है।'
          : 'Local fallback mode active: monitoring lighting and visual motion while cloud AI is unavailable.';
    }

    return {
      objects,
      urgentWarning,
      sceneSummary: summary,
      deltaAnnouncement: highChangeZone ? urgentWarning : null,
      targetFound: false,
      targetGuidance:
        language === 'hi'
          ? 'वस्तु खोजने के लिए इंटरनेट और AI सेवा आवश्यक है।'
          : 'Cloud AI connection is required to identify specific objects.',
      lighting: metrics.lighting,
      clarity: metrics.isBlurry ? 'blurry' : 'clear',
      uncertaintyNote:
        language === 'hi'
          ? 'इंटरनेट या API कोटा सीमा के कारण सीमित लोकल विश्लेषण चल रहा है।'
          : 'Running limited local visual analysis without cloud object recognition.',
      source: 'local-fallback',
      timestamp: Date.now(),
    };
  }
}
