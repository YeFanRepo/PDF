export type ToolId = 'organize' | 'convert' | 'compress' | 'watermark' | 'edit' | 'scan';

export interface SourcePdf {
  id: string;
  name: string;
  size: number;
  bytes: Uint8Array;
  pageCount: number;
}

export interface PageItem {
  id: string;
  sourceId: string;
  sourceName: string;
  pageIndex: number; // 0-based index in source PDF
  rotation: number; // additional clockwise rotation (0 | 90 | 180 | 270)
  selected: boolean;
  deleted: boolean;
  thumbnailUrl: string;
  width: number;
  height: number;
}

export interface ImageInputItem {
  id: string;
  name: string;
  size: number;
  file: File;
  previewUrl: string;
  width: number;
  height: number;
}

export type ImageOutputFormat = 'image/png' | 'image/jpeg' | 'image/webp';

export interface WatermarkConfig {
  text: string;
  fontSize: number;
  opacity: number; // 0.05 ~ 0.8
  angle: number; // -60 ~ 60 degrees
  gapX: number;
  gapY: number;
  color: string;
  bold: boolean;
}

export interface ProgressState {
  active: boolean;
  label: string;
  current: number;
  total: number;
}
