import contrastData from '../../contrast-data.json';

export const RASTER_SIZES = [10, 11, 12, 14, 16, 18, 24, 32];
export const RASTER_SAMPLE = 'I l 1 · O 0 · rn m · Gold 1050';

export type ContrastScenario = {
  name: string;
  className: string;
  sample: string;
};

export const CONTRAST_SCENARIOS: readonly ContrastScenario[] = contrastData.scenarios;

export type ContrastSize = {
  label: string;
  sizePx: number;
  weight: number;
};

export const CONTRAST_SIZES: readonly ContrastSize[] = contrastData.sizes;
