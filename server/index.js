import express from "express";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import { Client } from "ssh2";

const PORT = Number(process.env.PORT || 8787);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distPath = path.resolve(__dirname, "../dist");
const indexPath = path.join(distPath, "index.html");

const app = express();
app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

if (existsSync(indexPath)) {
  app.use(express.static(distPath));
  app.use((req, res, next) => {
    if (req.method === "GET" && req.accepts("html")) {
      res.sendFile(indexPath);
      return;
    }
    next();
  });
}

const server = createServer(app);
const wss = new WebSocketServer({ server, path: "/ssh" });

function send(ws, payload) {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function toSshConfig(profile) {
  const config = {
    host: profile.host,
    port: Number(profile.port || 22),
    username: profile.username,
    readyTimeout: 20000,
    keepaliveInterval: 15000,
  };

  if (profile.authType === "key") {
    config.privateKey = profile.privateKey;
    if (profile.passphrase) config.passphrase = profile.passphrase;
  } else {
    config.password = profile.password;
  }

  return config;
}

wss.on("connection", (ws) => {
  let conn = null;
  let stream = null;
  let currentProfile = null;
  let terminalSize = { cols: 100, rows: 30 };

  const closeSsh = () => {
    stream?.end();
    stream = null;
    conn?.end();
    conn = null;
  };

  ws.on("message", (raw) => {
    let message;
    try {
      message = JSON.parse(raw.toString());
    } catch {
      send(ws, { type: "error", message: "Invalid WebSocket message." });
      return;
    }

    if (message.type === "resize") {
      terminalSize = {
        cols: Number(message.cols || terminalSize.cols),
        rows: Number(message.rows || terminalSize.rows),
      };
      if (stream) {
        stream.setWindow(terminalSize.rows, terminalSize.cols, 0, 0);
      }
      return;
    }

    if (message.type === "input") {
      if (stream) stream.write(message.data);
      return;
    }

    if (message.type === "disconnect") {
      closeSsh();
      send(ws, { type: "status", status: "disconnected" });
      return;
    }

    if (message.type !== "connect") return;

    closeSsh();
    currentProfile = message.profile;
    terminalSize = {
      cols: Number(message.cols || terminalSize.cols),
      rows: Number(message.rows || terminalSize.rows),
    };

    conn = new Client();
    conn
      .on("ready", () => {
        send(ws, { type: "status", status: "connected" });
        conn.shell(
          {
            term: "xterm-256color",
            cols: terminalSize.cols,
            rows: terminalSize.rows,
          },
          (err, sshStream) => {
            if (err) {
              send(ws, { type: "error", message: err.message });
              closeSsh();
              return;
            }

            stream = sshStream;
            stream
              .on("data", (data) => {
                send(ws, { type: "data", data: data.toString("utf8") });
              })
              .stderr.on("data", (data) => {
                send(ws, { type: "data", data: data.toString("utf8") });
              });

            stream.on("close", () => {
              send(ws, { type: "status", status: "closed" });
              closeSsh();
            });
          },
        );
      })
      .on("error", (err) => {
        const target = currentProfile?.name || currentProfile?.host || "SSH host";
        send(ws, { type: "error", message: `${target}: ${err.message}` });
      })
      .on("close", () => {
        send(ws, { type: "status", status: "disconnected" });
      })
      .connect(toSshConfig(currentProfile));
  });

  ws.on("close", closeSsh);
});

server.listen(PORT, () => {
  console.log(`SSH web terminal listening on http://localhost:${PORT}`);
});
