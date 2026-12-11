// Camera barcode scanning.
// Uses the browser's own BarcodeDetector where it exists (Chrome, Android), otherwise ZXing,
// a widely used open-source scanner, loaded from the jsDelivr CDN only when the camera starts.
const ZXING_URL = 'https://cdn.jsdelivr.net/npm/@zxing/browser@0.1.5/+esm';

let stopFn = null;

export function cameraSupported() {
  return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
}

export async function startScan(video, onCode) {
  await stopScan();
  if ('BarcodeDetector' in window) {
    const formats = await window.BarcodeDetector.getSupportedFormats();
    const detector = new window.BarcodeDetector({ formats });
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    video.srcObject = stream;
    video.setAttribute('playsinline', '');
    await video.play();
    let alive = true;
    const tick = async () => {
      if (!alive) return;
      try {
        const found = await detector.detect(video);
        if (found && found.length) { onCode(found[0].rawValue); return; }
      } catch (e) { /* frame not ready */ }
      setTimeout(tick, 200);
    };
    tick();
    stopFn = () => { alive = false; stream.getTracks().forEach(t => t.stop()); video.srcObject = null; };
    return;
  }
  const { BrowserMultiFormatReader } = await import(ZXING_URL);
  const reader = new BrowserMultiFormatReader();
  video.setAttribute('playsinline', '');
  const controls = await reader.decodeFromConstraints({ video: { facingMode: 'environment' } }, video, (result) => {
    if (result) onCode(result.getText());
  });
  stopFn = () => controls.stop();
}

export async function stopScan() {
  if (stopFn) { try { stopFn(); } catch (e) { /* already stopped */ } }
  stopFn = null;
}
