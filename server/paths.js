import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..');
export const CV_DIR = path.join(ROOT, 'cv');
export const OUT_DIR = path.join(ROOT, 'output');
export const DATA_DIR = path.join(ROOT, 'data');
