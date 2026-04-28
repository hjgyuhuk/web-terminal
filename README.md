# Web Terminal (SSH 终端)

这是一个基于 Web 的 SSH 终端模拟器，允许您直接在浏览器中安全地连接和管理您的远程服务器。

![预览图](preview.png)

## 特性

- 🚀 **高性能渲染**: 使用 `@wterm/react` 提供接近原生的终端体验。
- 🔒 **SSH 连接**: 支持通过密码或私钥安全地连接远程主机。
- ⚡ **实时通信**: 基于 WebSocket 的实时双向数据传输。
- 🎨 **现代化 UI**: 采用 Cloudflare Kumo 设计系统，界面美观、响应迅速。
- 📏 **自适应调整**: 支持终端窗口尺寸的实时调整。
- 🛠️ **全功能终端**: 支持大部分终端控制序列，流畅运行 `vim`, `top`, `htop` 等工具。

## 技术栈

- **前端**: [React 19](https://react.dev/), [Vite 7](https://vitejs.dev/), [Tailwind CSS 4](https://tailwindcss.com/)
- **终端引擎**: [@wterm/react](https://github.com/wterm/wterm)
- **后端**: [Express](https://expressjs.com/), [ws (WebSocket)](https://github.com/websockets/ws), [ssh2](https://github.com/mscdex/ssh2)
- **UI 组件**: [Cloudflare Kumo](https://kumo.cloudflare.design/), [Phosphor Icons](https://phosphoricons.com/)

## 快速开始

### 安装依赖

```bash
pnpm install
```

### 运行开发服务器

```bash
pnpm dev
```

该命令将同时启动前端 Vite 开发服务器和后端 SSH 代理服务。

- 前端地址: `http://localhost:5173`
- 后端服务: `http://localhost:8787`

### 一键运行（构建并启动）

项目支持通过 `node` 直接运行后端并托管前端静态资源：

```bash
pnpm build
node server/index.js
```

服务启动后，访问 `http://localhost:8787` 即可同时使用前后端功能。

## 许可证

MIT
