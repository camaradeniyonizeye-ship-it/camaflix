import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';

const OUT_DIR = path.resolve('out');
fs.mkdirSync(OUT_DIR, { recursive: true });

const HTML_PATH = path.resolve('scripts/promo/paramount-exact.html');
const FPS = 30;
const DURATION_SEC = 15;
const TOTAL_FRAMES = FPS * DURATION_SEC;

function generateFanfareWav(wavPath) {
  const sampleRate = 44100;
  const numSamples = sampleRate * DURATION_SEC;
  const buffer = Buffer.alloc(44 + numSamples * 4);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + numSamples * 4, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(2, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 4, 28);
  buffer.writeUInt16LE(4, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(numSamples * 4, 40);

  const chords = [
    { start: 0.0, end: 4.5, freqs: [65.41, 130.81, 196.0, 261.63, 329.63] },
    { start: 4.5, end: 8.8, freqs: [87.31, 174.61, 220.0, 261.63, 349.23, 440.0] },
    { start: 8.8, end: 11.2, freqs: [98.0, 196.0, 261.63, 293.66, 392.0, 523.25] },
    { start: 11.2, end: 15.0, freqs: [65.41, 130.81, 196.0, 261.63, 329.63, 392.0, 523.25, 659.25] }
  ];

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    let sample = 0;
    const fadeIn = Math.min(1, t / 1.2);
    const fadeOut = t > 13.5 ? Math.max(0, (15.0 - t) / 1.5) : 1.0;

    for (const c of chords) {
      if (t >= c.start && t <= c.end + 0.6) {
        const envIn = Math.min(1, (t - c.start) / 0.45);
        const envOut = t > c.end ? Math.max(0, 1 - (t - c.end) / 0.6) : 1;
        const env = envIn * envOut;
        for (let k = 0; k < c.freqs.length; k++) {
          const f = c.freqs[k];
          const brass =
            Math.sin(2 * Math.PI * f * t) * 0.6 +
            Math.sin(4 * Math.PI * f * t) * 0.25 +
            Math.sin(6 * Math.PI * f * t) * 0.1;
          sample += (brass / c.freqs.length) * env * 0.48;
        }
      }
    }

    if (t < 6.5) {
      const chime =
        Math.sin(2 * Math.PI * (1046.5 + Math.sin(t * 9) * 260) * t) *
        Math.exp(-((t % 0.35) * 10)) *
        0.09;
      sample += chime;
    }

    for (const hitTime of [9.0, 11.2]) {
      if (t >= hitTime && t < hitTime + 1.8) {
        const dt = t - hitTime;
        const timpFreq = 65.41 * (1 + 0.18 * Math.exp(-dt * 12));
        sample += Math.sin(2 * Math.PI * timpFreq * dt) * Math.exp(-dt * 2.4) * 0.42;
      }
    }

    const finalVal = Math.max(-0.98, Math.min(0.98, sample * fadeIn * fadeOut));
    const int16 = Math.round(finalVal * 32767);
    buffer.writeInt16LE(int16, 44 + i * 4);
    buffer.writeInt16LE(int16, 44 + i * 4 + 2);
  }

  fs.writeFileSync(wavPath, buffer);
}

function startStaticServer() {
  return new Promise((resolve) => {
    const htmlContent = fs.readFileSync(HTML_PATH);
    const server = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(htmlContent);
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, url: `http://127.0.0.1:${port}` });
    });
  });
}

async function renderVariant(browser, baseUrl, wavPath, width, height, outName) {
  console.log(`Rendering ${outName} (${width}x${height})...`);
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  await page.goto(`${baseUrl}/?w=${width}&h=${height}`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__READY__ === true, { timeout: 30000 });

  const outMp4 = path.join(OUT_DIR, outName);
  const ffmpeg = spawn(
    'ffmpeg',
    [
      '-y',
      '-f', 'image2pipe',
      '-vcodec', 'png',
      '-r', String(FPS),
      '-i', '-',
      '-i', wavPath,
      '-c:v', 'libx264',
      '-preset', 'medium',
      '-crf', '18',
      '-pix_fmt', 'yuv420p',
      '-c:a', 'aac',
      '-b:a', '192k',
      '-shortest',
      outMp4
    ],
    { stdio: ['pipe', 'inherit', 'inherit'] }
  );

  for (let frame = 0; frame < TOTAL_FRAMES; frame++) {
    const t = frame / FPS;
    await page.evaluate((timeSec) => window.renderAtTime(timeSec), t);
    const pngBuffer = await page.screenshot({ type: 'png' });
    if (!ffmpeg.stdin.write(pngBuffer)) {
      await new Promise((r) => ffmpeg.stdin.once('drain', r));
    }
  }

  ffmpeg.stdin.end();
  await new Promise((resolve, reject) => {
    ffmpeg.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`FFmpeg exited ${code}`))));
  });
  await page.close();
  console.log(`Finished ${outMp4}`);
}

(async () => {
  const wavPath = path.join(OUT_DIR, 'fanfare.wav');
  generateFanfareWav(wavPath);

  const { server, url } = await startStaticServer();
  const browser = await chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--no-sandbox']
  });

  try {
    await renderVariant(browser, url, wavPath, 1080, 1920, 'camaflix-paramount-9x16.mp4');
    await renderVariant(browser, url, wavPath, 1920, 1080, 'camaflix-paramount-16x9.mp4');
  } finally {
    await browser.close();
    server.close();
    if (fs.existsSync(wavPath)) fs.unlinkSync(wavPath);
  }
})();
