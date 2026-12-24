# 澄纸 PDF · 100% 本地浏览器处理的隐私 PDF 工具箱

基于 **React 19 + TypeScript + Vite 8 + Tailwind CSS v4 + PDF.js + pdf-lib + JSZip + dnd-kit** 构建的纯前端 PDF 工具箱。所有文档解析、渲染、压缩、水印与导出均在用户浏览器内存中完成，**文件绝不上传任何服务器**，零广告、免登录、打开即用。

## 核心功能

1. **合并 & 整理**：多 PDF 合并、真实缩略图预览、拖拽排序（`dnd-kit`）、单页/全部旋转、标记删除与恢复、按页码范围提取、逐页拆分为 ZIP。
2. **图片 ↔ PDF**：
   - PDF 转高清图片（PNG / JPG / WebP，1x~3x 倍率，自动打包 ZIP）或一键拼接为手机长图。
   - 多张图片合成 PDF（支持统一 A4 / 自适应尺寸、横竖方向、页边距与排序）。
3. **PDF 压缩**：轻度高清 / 均衡推荐 / 强力瘦身三档预设 + 清晰度与 JPEG 质量滑块 + 黑白灰度选项，导出前实时对比前后体积与节省比例。
4. **防盗用水印**：同时支持 **PDF 与 JPG/PNG/WebP 证件照片**，采用 Canvas 绘制高清中文平铺水印（无需外挂中文字体），支持预设模板、实时预览及「防擦除合并图层」。
5. **文档精修（轻量 PS & PDF 改字）**：双层非破坏式 Canvas 编辑器，支持图片与 PDF 单页导入，提供一键**扫描增白 / 黑白打印 / 清晰增强**、亮度对比度饱和度与卷积锐化、拖拽比例裁剪与旋转翻转、**马赛克打码 / 黑白遮盖框 / 吸管取色 / 荧光高亮 / 画笔 / 可拖动编辑文字图层（黑体/宋体/楷体/等宽、字间距、底色覆盖） / 橡皮擦**，并支持**识别文字型 PDF 文字块一键原位改字**（自动采样周围纸面底色与墨色）、按住对比原图、撤销重做（`Ctrl+Z` / `Ctrl+Y`），导出为 JPG/PNG/WebP 或 PDF。
6. **扫描成 PDF（网页版扫描全能）**：支持全屏连拍相机与多图批量导入，基于纯 TypeScript **Homography 透视单应性变换（8×8 高斯消元）** 实现四角拖拽拉正与 2.6× 放大镜微调，内置**光照归一化智能去阴影**与多页队列管理，一键导出高清 A4 / 自适应尺寸 PDF。
7. **公共留言空间**：基于 GitHub Issues（`YeFanRepo/PDF`）构建的零后端全站共享留言板，实时拉取公开留言，支持分类标签、快捷建议、复制内容与一键跳转发布/回复。

## 本地开发与构建

```bash
npm install --registry=https://registry.npmmirror.com
npm run dev      # 启动本地开发服务
npm run build    # TypeScript 严格检查 + 打包 dist/
npm run preview  # 本地预览生产构建
```

## 上线部署（三选一）

### 方案 A：GitHub Pages（已配好自动部署工作流）
仓库内已包含 `.github/workflows/deploy-pages.yml`，且已配置 `base: './'` 相对路径，直接支持子路径访问：
1. 在 GitHub 新建空仓库（例如 `PDF`，建议设为 Public 以免费使用 Pages）。
2. 将本项目推送到 `main` 分支：
   ```bash
   git remote add origin git@github.com:YeFanRepo/PDF.git
   git push -u origin main
   ```
3. 打开仓库 **Settings → Pages → Build and deployment → Source**，选择 **GitHub Actions**。
4. 等待 Actions 构建完成后，即可通过 `https://yefanrepo.github.io/PDF/` 访问。

### 方案 B：Cloudflare Pages / Vercel（推荐绑自定义域名）
1. 将本项目推送到 GitHub 仓库。
2. 在 Cloudflare Pages / Vercel 导入仓库，构建命令填 `npm run build`，输出目录填 `dist`。
3. 绑定你购买的自定义域名，自带免费 HTTPS 与全球 CDN，服务器到期也不影响。

### 方案 C：部署到你现有的阿里云服务器（Nginx）
1. 将 `dist/` 目录内的所有文件上传到服务器（如 `/var/www/pdf-studio`）。
2. **关键避坑**：在 Nginx 配置中确保 `.mjs` 文件以 `text/javascript` 返回，否则 PDF.js Worker 会无法加载：

```nginx
types {
    text/javascript mjs;
}

server {
    listen 80;
    server_name your-domain.com;
    root /var/www/pdf-studio;
    index index.html;

    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

*(中国大陆地域服务器绑定域名需先在阿里云完成个人非经营性 ICP 备案。)*

## 配置个人赞赏二维码

将你的收款码图片放到 `public/` 目录并重新 `npm run build`，即可在「请喝咖啡」弹窗中自动显示：

- 微信赞赏码：`public/qr-wechat.png`
- 支付宝收款码：`public/qr-alipay.png`
