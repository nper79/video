
export type TransitionType = 'slide' | 'none' | 'fade' | 'blur' | 'zoom' | 'ai-morph';
export type ZoomEffectType = 'none' | 'slow_zoom' | 'punch_in';

export interface FaceCoordinates {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface VideoClip {
  id: string;
  url: string;
  name: string;
  duration: number;
  thumbnail: string;
  file: File;
  transitionAfter: TransitionType;
  zoomEffect: ZoomEffectType;
  faceZoom?: {
    enabled: boolean;
    coords?: FaceCoordinates;
  };
}

export interface BackgroundMusic {
  url: string;
  name: string;
  volume: number;
}

export interface PlaybackState {
  currentClipIndex: number;
  isTransitioning: boolean;
  nextClipIndex: number | null;
  transitionType: TransitionType;
}
