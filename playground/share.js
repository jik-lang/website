export const sourceLimit = 64 * 1024;

export async function shareUrl(page, source, release) {
  const bytes = new TextEncoder().encode(source);
  if (bytes.length > sourceLimit) throw new RangeError('Source exceeds 64 KiB.');
  const compressed = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
  const data = new Uint8Array(await new Response(compressed).arrayBuffer());
  let binary = '';
  for (const byte of data) binary += String.fromCharCode(byte);
  const code = btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  const url = new URL(page);
  url.search = '';
  url.hash = new URLSearchParams({ v: release, code }).toString();
  return url.href;
}

export async function readSharedSource(code) {
  // Allow gzip overhead and Base64 expansion even for incompressible source.
  if (code.length > 90000 || !/^[A-Za-z0-9_-]+$/.test(code)) throw new Error('Invalid link.');
  const binary = atob(code.replaceAll('-', '+').replaceAll('_', '/'));
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  // Enforce the editor limit while expanding untrusted links.
  const source = new Uint8Array(sourceLimit);
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (size + value.length > sourceLimit) {
      await reader.cancel();
      throw new RangeError('Source exceeds 64 KiB.');
    }
    source.set(value, size);
    size += value.length;
  }
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(source.subarray(0, size));
}
