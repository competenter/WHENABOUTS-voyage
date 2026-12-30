import type { Network } from '../engine';
import { serialise } from '../persistence/schema';

export function download(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export const downloadCase = (network: Network) => download('whenabouts.json', serialise(network));
