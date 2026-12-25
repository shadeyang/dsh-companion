export type ModelLocation = {
  baseUrl: string;
  modelDir: string;
  modelFileName: string;
};

// The SDK loads the moc, textures and motions relative to the directory that
// holds the model3.json, so the URL has to be split into that directory and
// the file name. Private characters nest one level deeper than the catalog.
export function parseModelUrl(url: string): ModelLocation | null {
  try {
    const parsed = new URL(url);
    const { pathname } = parsed;
    const lastSlash = pathname.lastIndexOf('/');
    const secondLastSlash = pathname.lastIndexOf('/', lastSlash - 1);
    if (lastSlash < 1 || secondLastSlash < 0) return null;
    return {
      baseUrl: `${parsed.protocol}//${parsed.host}${pathname.substring(0, secondLastSlash + 1)}`,
      modelDir: pathname.substring(secondLastSlash + 1, lastSlash),
      modelFileName: pathname.substring(lastSlash + 1).replace('.model3.json', ''),
    };
  } catch {
    return null;
  }
}
