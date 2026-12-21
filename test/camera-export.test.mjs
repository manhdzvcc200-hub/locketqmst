import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { cameraSquareCrop } from '../public/camera-zoom.js';

const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const square = source.slice(source.indexOf('function squareSource('), source.indexOf('function applyFilter()'));
const capture = source.slice(source.indexOf('async function capture()'), source.indexOf('function setProcessing('));

// A minimal raster context applies horizontal transforms to asymmetric native
// pixels. CSS on the video never changes its left/right camera data.
function raster() {
  let direction = 1; const stack = [];
  const canvas = { width: 0, height: 0, pixels: [] };
  const context = {
    save() { stack.push(direction); }, restore() { direction = stack.pop() ?? 1; }, translate() {}, scale(x) { direction *= x; },
    drawImage(image) { canvas.pixels = direction < 0 ? [...image.pixels].reverse() : [...image.pixels]; },
  };
  canvas.getContext = () => context;
  return canvas;
}

for (const facing of ['user', 'environment']) {
  for (const mode of ['photo', 'booth', 'booth-retake', 'booth-mixed']) {
    test(`${facing} ${mode} export matches front-mirror and rear-camera orientation`, async () => {
      const nativePixels = ['L', 'O', 'C', 'K', 'E', 'T'];
      const video = { videoWidth: 1024, videoHeight: 1024, pixels: nativePixels, style: { transform: facing === 'user' ? 'scale(2)' : 'none' } };
      const state = { session: { authenticated: true }, stream: {}, page: 'camera', facing, mode: mode.startsWith('booth') ? 'booth' : 'photo', processing: false,
        boothFrames: mode === 'booth-retake' ? Array.from({ length: 4 }, raster) : [], boothRetakeIndex: mode === 'booth-retake' ? 1 : null, boothDelay: 3, boothInterval: 3 };
      const photos = [], capturedFacing = [];
      const context = vm.createContext({ state, video, recordingBusy: false, cameraRequestVersion: 1, cameraSquareCrop,
        captureLight: { flash: async () => {}, clearCountdown() {} },
        cameraZoom: { ready: async () => {}, cropZoom: () => 1 }, document: { createElement: raster },
        countdown: async () => {
          if (mode === 'booth-mixed') state.facing = state.facing === 'user' ? 'environment' : 'user';
          capturedFacing.push(state.facing);
        },
        $: () => ({}), requireAuthenticatedCapture: () => true, setProcessing() {},
        showPhoto: photo => photos.push(photo), composeCurrentPhotobooth: frames => ({ frames: frames || state.boothFrames }),
        boothShotCount: () => 4, renderBoothReview() {}, studioMessage(error, failed) { if (failed) throw error; }, message: error => error,
      });
      vm.runInContext(`${square}\n${capture}\nthis.capture = capture;`, context);
      await context.capture();
      const exported = mode === 'photo' ? [photos[0]] : mode === 'booth-retake' ? [state.boothFrames[1]] : state.boothFrames;
      assert.equal(exported.length, mode === 'booth' || mode === 'booth-mixed' ? 4 : 1);
      for (const [index, frame] of exported.entries()) {
        const shotFacing = mode === 'booth-mixed' ? capturedFacing[index] : facing;
        assert.deepEqual(frame.pixels, shotFacing === 'user' ? [...nativePixels].reverse() : nativePixels);
      }
    });
  }
}
