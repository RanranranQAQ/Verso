// captureVisibleTab supplies a local data URL. Never pass that URL to fetch:
// connect-src excludes data:, and network errors can log screenshot contents.
// Decode aligned chunks so a full retina screenshot needs no full-size binary string.
export function capturePng(data: string) {
  const prefix = 'data:image/png;base64,'
  const invalid = () => new Error('截图格式无效，请重试或选择本地图片。')
  if (!data.startsWith(prefix + 'iVBORw0KGgo')) throw invalid()
  const chunks: BlobPart[] = []
  const step = 64 * 1024
  try {
    for (let i = prefix.length; i < data.length; i += step) {
      const binary = atob(data.slice(i, i + step))
      const bytes = new Uint8Array(binary.length)
      for (let j = 0; j < binary.length; j++) bytes[j] = binary.charCodeAt(j)
      chunks.push(bytes)
    }
  } catch {
    throw invalid()
  }
  return new Blob(chunks, { type: 'image/png' })
}
