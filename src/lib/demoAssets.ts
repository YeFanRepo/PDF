import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { canvasToBlob } from './format';

/**
 * Generates a realistic multi-page sample PDF purely in-browser so visitors
 * can test organize, split, convert, compress, and watermark with one click.
 */
export async function createDemoPdfFile(pageCount = 4): Promise<File> {
  const doc = await PDFDocument.create();
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const regular = await doc.embedFont(StandardFonts.Helvetica);

  const palettes = [
    [rgb(0.15, 0.39, 0.92), rgb(0.38, 0.4, 0.95)],
    [rgb(0.02, 0.59, 0.41), rgb(0.05, 0.65, 0.91)],
    [rgb(0.49, 0.23, 0.93), rgb(0.93, 0.28, 0.6)],
    [rgb(0.85, 0.47, 0.02), rgb(0.88, 0.11, 0.28)],
  ];

  const titles = [
    'Project Proposal · Cover',
    'System Architecture Overview',
    'Benchmark & Privacy Report',
    'Summary & Next Milestones',
  ];

  for (let i = 0; i < pageCount; i++) {
    const page = doc.addPage([595.28, 841.89]);
    const [primary, secondary] = palettes[i % palettes.length];

    // Header band
    page.drawRectangle({ x: 0, y: 700, width: 595.28, height: 141.89, color: primary });
    page.drawRectangle({ x: 420, y: 700, width: 175.28, height: 141.89, color: secondary, opacity: 0.55 });

    page.drawText(`DEMO PDF  ·  PAGE ${i + 1} / ${pageCount}`, {
      x: 48,
      y: 786,
      size: 11,
      font: bold,
      color: rgb(0.92, 0.96, 1),
    });
    page.drawText(titles[i % titles.length], {
      x: 48,
      y: 742,
      size: 24,
      font: bold,
      color: rgb(1, 1, 1),
    });

    // Body content blocks
    page.drawText('100% Local Browser Processing · Zero Upload Sandbox', {
      x: 48,
      y: 650,
      size: 14,
      font: bold,
      color: rgb(0.1, 0.14, 0.24),
    });
    page.drawText(
      'Try dragging pages to reorder, rotating 90 deg, extracting ranges, compressing, or stamping watermarks.',
      {
        x: 48,
        y: 626,
        size: 10.5,
        font: regular,
        color: rgb(0.32, 0.38, 0.48),
      },
    );

    // Chart-like visual bars for compression/preview visibility
    for (let r = 0; r < 6; r++) {
      const y = 550 - r * 68;
      page.drawRectangle({
        x: 48,
        y,
        width: 499,
        height: 48,
        color: r % 2 === 0 ? rgb(0.95, 0.97, 1) : rgb(0.91, 0.94, 0.98),
      });
      const barWidth = 110 + ((i * 53 + r * 67) % 280);
      page.drawRectangle({ x: 64, y: y + 14, width: barWidth, height: 18, color: primary, opacity: 0.78 });
      page.drawText(`Section ${i + 1}.${r + 1}`, {
        x: 455,
        y: y + 19,
        size: 10,
        font: bold,
        color: rgb(0.25, 0.32, 0.42),
      });
    }

    page.drawText(`Chengzhi PDF Studio · Local Sample #${i + 1}`, {
      x: 48,
      y: 42,
      size: 9.5,
      font: regular,
      color: rgb(0.45, 0.5, 0.58),
    });
  }

  const bytes = await doc.save();
  const ab = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(ab).set(bytes);
  return new File([ab], '示例演示文档_4页.pdf', { type: 'application/pdf' });
}

/**
 * Generates a realistic slightly-gray photographed-document PNG sample
 * so users can test scan-whitening, cropping, mosaic redaction, and watermarking.
 */
export async function createDemoScanImageFile(): Promise<File> {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 720;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('浏览器不支持 Canvas');

  // Soft uneven lighting simulating a desk phone photo
  const bgGrad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  bgGrad.addColorStop(0, '#d8dde6');
  bgGrad.addColorStop(0.55, '#c6cedb');
  bgGrad.addColorStop(1, '#aeb8c9');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle paper grain
  for (let i = 0; i < 600; i++) {
    ctx.fillStyle = `rgba(15, 23, 42, ${Math.random() * 0.04})`;
    ctx.fillRect(Math.random() * canvas.width, Math.random() * canvas.height, 2, 2);
  }

  // Document card area
  ctx.fillStyle = '#e6eaf0';
  ctx.shadowColor = 'rgba(15,23,42,0.18)';
  ctx.shadowBlur = 24;
  ctx.fillRect(72, 68, 936, 584);
  ctx.shadowBlur = 0;

  // Header accent
  ctx.fillStyle = '#1e3a8a';
  ctx.fillRect(72, 68, 936, 84);
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 32px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('测试证件 / 文档精修示例（可放心打码）', 110, 121);

  // Fields (sensitive-looking fake placeholder data to test mosaic/redaction!)
  const rows: Array<[string, string]> = [
    ['姓　　名', '张示例（虚拟测试数据）'],
    ['学号编号', '202600001234'],
    ['联系电话', '138-0000-8888'],
    ['电子邮箱', 'demo-user@example.com'],
    ['联系地址', '某某省某某市创新大道 88 号测试楼 302'],
    ['备注说明', '试试右侧「扫描增白」「马赛克打码」「裁剪」和「文字盖章」'],
  ];

  rows.forEach(([label, val], idx) => {
    const y = 225 + idx * 66;
    ctx.fillStyle = '#475569';
    ctx.font = '600 22px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(label, 118, y);

    ctx.fillStyle = '#0f172a';
    ctx.font = '500 23px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(val, 250, y);

    ctx.fillStyle = 'rgba(100,116,139,0.22)';
    ctx.fillRect(118, y + 20, 844, 1.5);
  });

  // Subtle decorative badge stamp
  ctx.save();
  ctx.translate(860, 520);
  ctx.rotate(-0.22);
  ctx.strokeStyle = 'rgba(220, 38, 38, 0.55)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(0, 0, 64, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(220, 38, 38, 0.65)';
  ctx.font = '700 20px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('测试专用', 0, -10);
  ctx.font = '500 13px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('SAMPLE ONLY', 0, 16);
  ctx.restore();

  const blob = await canvasToBlob(canvas, 'image/png', 1);
  return new File([blob], '模拟拍照文档_示例.png', { type: 'image/png' });
}

/**
 * Generates a realistic tilted/skewed desk photo of a white document with
 * uneven lamp shadow so users can test 4-corner perspective flattening and
 * CamScanner-style shadow removal in one click.
 */
export async function createDemoTiltedDocFile(): Promise<File> {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 820;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('浏览器不支持 Canvas');

  // Dark wooden/slate desk surface
  const desk = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  desk.addColorStop(0, '#332920');
  desk.addColorStop(1, '#1e1915');
  ctx.fillStyle = desk;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle desk grain lines
  ctx.strokeStyle = 'rgba(255,255,255,0.03)';
  for (let y = 0; y < canvas.height; y += 18) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y + (Math.random() - 0.5) * 6);
    ctx.stroke();
  }

  // Tilted paper quad (trapezoid simulating phone shot from an angle)
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 32;
  ctx.shadowOffsetX = 12;
  ctx.shadowOffsetY = 18;
  ctx.beginPath();
  ctx.moveTo(210, 108);
  ctx.lineTo(860, 146);
  ctx.lineTo(950, 725);
  ctx.lineTo(130, 690);
  ctx.closePath();

  // Uneven lamp shadow across the paper surface
  const paperGrad = ctx.createLinearGradient(140, 100, 920, 720);
  paperGrad.addColorStop(0, '#f1f3f6');
  paperGrad.addColorStop(0.5, '#d7dce3');
  paperGrad.addColorStop(1, '#9ca4b0');
  ctx.fillStyle = paperGrad;
  ctx.fill();
  ctx.restore();

  // Clip inside paper quad and draw crisp skewed document content
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(210, 108);
  ctx.lineTo(860, 146);
  ctx.lineTo(950, 725);
  ctx.lineTo(130, 690);
  ctx.closePath();
  ctx.clip();

  // Approximate affine skew transform matching the desk shot
  ctx.translate(225, 130);
  ctx.transform(1.0, 0.055, -0.1, 0.96, 0, 0);

  ctx.fillStyle = '#1e3a8a';
  ctx.fillRect(24, 24, 595, 68);
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 28px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('扫描全能测试单据 · 斜拍去阴影示例', 44, 67);

  const lines = [
    '编号：SCAN-2026-0819',
    '1. 拖拽四个蓝色角点对齐纸张边缘',
    '2. 点击「成片预览」查看透视拉正效果',
    '3. 开启「智能增白」自动消除右下角暗影',
    '4. 可继续拍照或加图，一键合成多页 A4 PDF',
  ];
  ctx.fillStyle = '#0f172a';
  ctx.font = '600 22px "PingFang SC", "Microsoft YaHei", sans-serif';
  lines.forEach((line, i) => {
    ctx.fillText(line, 36, 152 + i * 62);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.16)';
    ctx.fillRect(36, 170 + i * 62, 560, 2);
    ctx.fillStyle = '#0f172a';
  });

  // Red seal stamp to prove magic color keeps red ink vibrant
  ctx.strokeStyle = 'rgba(220, 38, 38, 0.8)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(495, 470, 56, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(220, 38, 38, 0.85)';
  ctx.font = '700 18px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('扫描验证', 495, 466);
  ctx.font = '600 12px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('LOCAL PDF', 495, 488);

  // Diagonal soft shadow overlay across bottom-right corner
  ctx.fillStyle = 'rgba(15, 23, 42, 0.18)';
  ctx.beginPath();
  ctx.moveTo(260, 620);
  ctx.lineTo(760, 250);
  ctx.lineTo(760, 680);
  ctx.closePath();
  ctx.fill();

  ctx.restore();

  const blob = await canvasToBlob(canvas, 'image/jpeg', 0.92);
  return new File([blob], '斜拍纸张示例.jpg', { type: 'image/jpeg' });
}
