/// <reference types="vite/client" />

import type { WeatherLocation, DetailedWeatherData } from './types/weather';

export interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence?: number;
}

export interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  0: SpeechRecognitionAlternativeLike;
}

export interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

export interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: Event) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

export interface CapacitorHttpRequestOptions {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  data?: unknown;
  params?: Record<string, string>;
  connectTimeout?: number;
  readTimeout?: number;
  responseType?: 'text' | 'json' | 'blob' | 'arraybuffer';
}

export interface CapacitorHttpResponseLike {
  status: number;
  data: unknown;
  headers?: Record<string, string>;
  url?: string;
}

export interface CapacitorBridgeLike {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: {
    CapacitorHttp?: {
      request?: (opts: CapacitorHttpRequestOptions) => Promise<CapacitorHttpResponseLike>;
      get?: (opts: CapacitorHttpRequestOptions) => Promise<CapacitorHttpResponseLike>;
      post?: (opts: CapacitorHttpRequestOptions) => Promise<CapacitorHttpResponseLike>;
    };
    App?: {
      addListener?: (
        eventName: 'backButton' | 'appStateChange',
        listenerFunc: (event: { canGoBack?: boolean; isActive?: boolean }) => void
      ) => Promise<{ remove: () => Promise<void> | void }> | { remove: () => Promise<void> | void };
      exitApp?: () => Promise<void> | void;
    };
  };
}

export interface AndroidExploreSpeechBridge {
  speak?: (text: string, lang: string, rate: number) => void;
  stopTts?: () => void;
  startRecognition?: (lang: string) => void;
  stopRecognition?: () => void;
}

declare global {
  interface Window {
    webkitAudioContext?: typeof AudioContext;
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
    Capacitor?: CapacitorBridgeLike;
    AndroidExploreSpeech?: AndroidExploreSpeechBridge;
    __onNativeSpeech?: (transcript: string, isFinal?: boolean) => void;
    __onNativeTts?: (status: 'start' | 'done' | 'error' | string) => void;
  }

  interface WindowEventMap {
    'weather-updated': CustomEvent<DetailedWeatherData>;
    'location-updated': CustomEvent<WeatherLocation>;
    'holiday-cn-updated': CustomEvent<unknown>;
    'app-live-sync': CustomEvent<{ timestamp: number; utcIso: string; forceRefresh: boolean }>;
    'app-live-sync-start': CustomEvent<{ timestamp: number; utcIso: string; forceRefresh: boolean }>;
    'app-push-undo': CustomEvent<{ label?: string; restore?: () => void }>;
    'app-system-back-at-root': CustomEvent<undefined>;
  }
}
