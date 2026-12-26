export interface Landmark {
  x: number;
  y: number;
  z?: number;
  visibility?: number;
}

export interface PoseFrame {
  /** Time in seconds in the source video. */
  t: number;
  /** 33 MediaPipe pose landmarks, or null when no pose was found. */
  lm: Landmark[] | null;
}

export type Arm = 'left' | 'right';
export type MetricStatus = 'strong' | 'watch' | 'work';

export interface MetricResult {
  id: 'elbow' | 'knee' | 'trunk' | 'head' | 'follow';
  label: string;
  value: number;
  display: string;
  unit: string;
  target: string;
  score: number;
  weight: number;
  status: MetricStatus;
  statusLabel: string;
  tip: string;
  focusTime: number;
  frameIndex: number;
}

export interface SpeedPoint {
  t: number;
  speed: number;
}

export interface DeliveryAnalysis {
  /** Bowling arm as the bowler bowls it (left or right). */
  arm: Arm;
  /** Arm whose pose landmarks are used for angles; differs from arm when side-on labels are swapped. */
  trackArm: Arm;
  autoArm: Arm;
  autoArmReliable: boolean;
  releaseIndex: number;
  ffcIndex: number;
  metrics: MetricResult[];
  formScore: number;
  formLabel: string;
  formSummary: string;
  speedSeries: SpeedPoint[];
  trackedFrames: number;
  totalFrames: number;
  poseCoverage: number;
  armPeakSpeed: number;
}

export interface TrackProgress {
  phase: 'model' | 'tracking' | 'scoring';
  percent: number;
  label: string;
  frame?: number;
  total?: number;
}

export interface VideoMeta {
  url: string;
  name: string;
  duration: number;
  width: number;
  height: number;
  isDemo: boolean;
  sizeLabel?: string;
}
