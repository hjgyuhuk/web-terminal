import { FormEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Badge, Button, Input, InputArea, Select, SensitiveInput, Surface, Switch, Tabs, Text } from "@cloudflare/kumo";
import { ClockCounterClockwise, FloppyDisk, LinkBreak, SidebarSimple, Play, Trash, X } from "@phosphor-icons/react";
import { Terminal, useTerminal } from "@wterm/react";

type AuthType = "password" | "key";
type ConnectionState = "idle" | "connecting" | "connected" | "disconnected" | "error";

type SshProfile = {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  authType: AuthType;
  password?: string;
  privateKey?: string;
  passphrase?: string;
  rememberSecrets: boolean;
  updatedAt: string;
};

type HistoryEntry = {
  id: string;
  profileId: string;
  name: string;
  host: string;
  username: string;
  connectedAt: string;
  status: "connected" | "failed";
};

const PROFILE_KEY = "wterm:ssh:profiles";
const HISTORY_KEY = "wterm:ssh:history";

const emptyProfile: SshProfile = {
  id: "",
  name: "",
  host: "",
  port: 22,
  username: "",
  authType: "password",
  password: "",
  privateKey: "",
  passphrase: "",
  rememberSecrets: false,
  updatedAt: new Date().toISOString(),
};

function safeId() {
  return crypto.randomUUID?.() ?? Math.random().toString(36).slice(2);
}

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function profileForStorage(profile: SshProfile): SshProfile {
  if (profile.rememberSecrets) return profile;
  return { ...profile, password: "", privateKey: "", passphrase: "" };
}

function measureTerminal(container: HTMLElement) {
  const probe = document.createElement("span");
  probe.textContent = "W";
  probe.style.fontFamily = "Menlo, Consolas, 'DejaVu Sans Mono', 'Courier New', monospace";
  probe.style.fontSize = "14px";
  probe.style.lineHeight = "17px";
  probe.style.position = "absolute";
  probe.style.visibility = "hidden";
  probe.style.pointerEvents = "none";
  container.appendChild(probe);
  const charWidth = probe.getBoundingClientRect().width || 8.5;
  probe.remove();

  const { width, height } = container.getBoundingClientRect();
  const terminalPadding = 24;
  return {
    cols: Math.max(20, Math.floor((width - terminalPadding) / charWidth)),
    rows: Math.max(8, Math.floor((height - terminalPadding) / 17)),
  };
}

function App() {
  const { ref, write, focus } = useTerminal();
  const wsRef = useRef<WebSocket | null>(null);
  const terminalSizeRef = useRef({ cols: 80, rows: 24 });
  const terminalStageRef = useRef<HTMLDivElement | null>(null);
  const [profiles, setProfiles] = useState<SshProfile[]>(() => readStorage(PROFILE_KEY, []));
  const [history, setHistory] = useState<HistoryEntry[]>(() => readStorage(HISTORY_KEY, []));
  const [draft, setDraft] = useState<SshProfile>(() => profiles[0] ?? emptyProfile);
  const [selectedProfileId, setSelectedProfileId] = useState(profiles[0]?.id ?? "new");
  const [connectionState, setConnectionState] = useState<ConnectionState>("idle");
  const [statusText, setStatusText] = useState("未连接");
  const [activeTab, setActiveTab] = useState("profiles");
  const [terminalSize, setTerminalSize] = useState(terminalSizeRef.current);
  const [sidebarOpen, setSidebarOpen] = useState(true);

  const canConnect = draft.host.trim() && draft.username.trim() && (draft.authType === "key" ? draft.privateKey?.trim() : draft.password?.trim());

  const statusVariant = useMemo(() => {
    if (connectionState === "connected") return "success";
    if (connectionState === "connecting") return "info";
    if (connectionState === "error") return "error";
    return "secondary";
  }, [connectionState]);

  useEffect(() => {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profiles.map(profileForStorage)));
  }, [profiles]);

  useEffect(() => {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, 50)));
  }, [history]);

  useEffect(() => {
    return () => wsRef.current?.close();
  }, []);

  useLayoutEffect(() => {
    const container = terminalStageRef.current;
    if (!container) return;

    const applySize = () => {
      const nextSize = measureTerminal(container);
      terminalSizeRef.current = nextSize;
      setTerminalSize((current) => {
        if (current.cols === nextSize.cols && current.rows === nextSize.rows) return current;
        return nextSize;
      });

      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: "resize", ...nextSize }));
      }
    };

    applySize();
    const observer = new ResizeObserver(applySize);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  function sendWs(message: unknown) {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(message));
    }
  }

  function scrollTerminalToBottom() {
    requestAnimationFrame(() => {
      const element = ref.current?.instance?.element;
      if (element) element.scrollTop = element.scrollHeight;
    });
  }

  function appendHistory(status: HistoryEntry["status"]) {
    setHistory((items) => [
      {
        id: safeId(),
        profileId: draft.id || "ad-hoc",
        name: draft.name || draft.host,
        host: draft.host,
        username: draft.username,
        connectedAt: new Date().toISOString(),
        status,
      },
      ...items,
    ].slice(0, 50));
  }

  function saveProfile() {
    const now = new Date().toISOString();
    const profile = {
      ...draft,
      id: draft.id || safeId(),
      name: draft.name.trim() || `${draft.username}@${draft.host}`,
      port: Number(draft.port || 22),
      updatedAt: now,
    };

    setProfiles((items) => {
      const next = items.some((item) => item.id === profile.id)
        ? items.map((item) => (item.id === profile.id ? profile : item))
        : [profile, ...items];
      return next;
    });
    setDraft(profile);
    setSelectedProfileId(profile.id);
    setStatusText("配置已保存");
  }

  function deleteProfile(id: string) {
    setProfiles((items) => items.filter((item) => item.id !== id));
    setSelectedProfileId("new");
    setDraft(emptyProfile);
  }

  function selectProfile(id: string | null) {
    if (!id) return;
    setSelectedProfileId(id);
    if (id === "new") {
      setDraft(emptyProfile);
      return;
    }

    const profile = profiles.find((item) => item.id === id);
    if (profile) setDraft(profile);
  }

  function connect(event?: FormEvent) {
    event?.preventDefault();
    if (!canConnect || connectionState === "connecting") return;

    wsRef.current?.close();
    setConnectionState("connecting");
    setStatusText(`正在连接 ${draft.host}:${draft.port || 22}`);
    write(`\r\nConnecting to ${draft.username}@${draft.host}:${draft.port || 22}...\r\n`);

    const protocol = window.location.protocol === "https:" ? "wss" : "ws";
    const ws = new WebSocket(`${protocol}://${window.location.host}/ssh`);
    wsRef.current = ws;

    ws.addEventListener("open", () => {
      ws.send(JSON.stringify({ type: "connect", profile: draft, ...terminalSizeRef.current }));
    });

    ws.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if (message.type === "data") {
        write(message.data);
        scrollTerminalToBottom();
        return;
      }

      if (message.type === "status") {
        if (message.status === "connected") {
          setConnectionState("connected");
          setStatusText("已连接");
          appendHistory("connected");
          focus();
        } else {
          setConnectionState("disconnected");
          setStatusText("连接已断开");
        }
        return;
      }

      if (message.type === "error") {
        setConnectionState("error");
        setStatusText(message.message);
        appendHistory("failed");
        write(`\r\n${message.message}\r\n`);
      }
    });

    ws.addEventListener("close", () => {
      if (connectionState !== "error") {
        setConnectionState("disconnected");
        setStatusText("连接已关闭");
      }
    });
  }

  function disconnect() {
    sendWs({ type: "disconnect" });
    wsRef.current?.close();
    setConnectionState("disconnected");
    setStatusText("已断开");
  }

  return (
    <main className={`app-shell ${sidebarOpen ? "drawer-open" : "drawer-closed"}`}>
      {sidebarOpen && <button type="button" className="drawer-backdrop" aria-label="关闭配置栏" onClick={() => setSidebarOpen(false)} />}

      <aside className="side-panel" aria-hidden={!sidebarOpen}>
        <div className="brand-row">
          <div>
            <Text variant="heading2">SSH Terminal</Text>
            <Text variant="secondary" size="sm">wterm + ssh2</Text>
          </div>
          <div className="brand-actions">
            <Badge variant={statusVariant}>{statusText}</Badge>
          </div>
        </div>

        <Tabs
          tabs={[
            { value: "profiles", label: "配置" },
            { value: "history", label: "历史" },
          ]}
          value={activeTab}
          onValueChange={setActiveTab}
          variant="segmented"
        />

        {activeTab === "profiles" ? (
          <form className="panel-stack" onSubmit={connect}>
            <Select label="连接配置" value={selectedProfileId} onValueChange={selectProfile}>
              <Select.Option value="new">新建临时连接</Select.Option>
              {profiles.map((profile) => (
                <Select.Option key={profile.id} value={profile.id}>
                  {profile.name}
                </Select.Option>
              ))}
            </Select>

            <Input label="名称" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="Production bastion" />
            <div className="host-grid">
              <Input label="主机" required value={draft.host} onChange={(event) => setDraft({ ...draft, host: event.target.value })} placeholder="192.168.1.10" />
              <Input label="端口" type="number" min={1} max={65535} value={draft.port} onChange={(event) => setDraft({ ...draft, port: Number(event.target.value) })} />
            </div>
            <Input label="用户名" required value={draft.username} onChange={(event) => setDraft({ ...draft, username: event.target.value })} placeholder="root" />

            <Select label="认证方式" value={draft.authType} onValueChange={(value) => value && setDraft({ ...draft, authType: value as AuthType })}>
              <Select.Option value="password">密码</Select.Option>
              <Select.Option value="key">私钥</Select.Option>
            </Select>

            {draft.authType === "password" ? (
              <SensitiveInput label="密码" value={draft.password ?? ""} onChange={(event) => setDraft({ ...draft, password: event.target.value })} />
            ) : (
              <>
                <InputArea label="私钥" size="lg" value={draft.privateKey ?? ""} onChange={(event) => setDraft({ ...draft, privateKey: event.target.value })} placeholder="-----BEGIN OPENSSH PRIVATE KEY-----" />
                <SensitiveInput label="私钥口令" value={draft.passphrase ?? ""} onChange={(event) => setDraft({ ...draft, passphrase: event.target.value })} />
              </>
            )}

            <Switch label="保存敏感信息到本机浏览器" checked={draft.rememberSecrets} onClick={() => setDraft({ ...draft, rememberSecrets: !draft.rememberSecrets })} />

            <div className="action-row">
              <Button type="submit" variant="primary" disabled={!canConnect || connectionState === "connecting"} icon={<Play size={16} />}>
                连接
              </Button>
              <Button type="button" variant="secondary" onClick={saveProfile} icon={<FloppyDisk size={16} />}>
                保存
              </Button>
              <Button type="button" variant="outline" onClick={disconnect} icon={<LinkBreak size={16} />}>
                断开
              </Button>
            </div>
          </form>
        ) : (
          <div className="panel-stack">
            {history.length === 0 ? (
              <Surface className="empty-state">
                <ClockCounterClockwise size={20} />
                <Text variant="secondary">暂无连接历史</Text>
              </Surface>
            ) : (
              history.map((item) => (
                <button
                  type="button"
                  className="history-item"
                  key={item.id}
                  onClick={() => {
                    const profile = profiles.find((candidate) => candidate.id === item.profileId);
                    if (profile) {
                      setActiveTab("profiles");
                      selectProfile(profile.id);
                    }
                  }}
                >
                  <span>
                    <strong>{item.name}</strong>
                    <small>{item.username}@{item.host}</small>
                  </span>
                  <Badge variant={item.status === "connected" ? "success" : "error"}>{item.status}</Badge>
                </button>
              ))
            )}
          </div>
        )}

        {profiles.length > 0 && (
          <div className="saved-list">
            <Text variant="secondary" size="sm">已保存</Text>
            {profiles.map((profile) => (
              <div className="saved-row" key={profile.id}>
                <button type="button" onClick={() => selectProfile(profile.id)}>
                  <strong>{profile.name}</strong>
                  <small>{profile.username}@{profile.host}:{profile.port}</small>
                </button>
                <Button type="button" variant="ghost" shape="square" aria-label={`删除 ${profile.name}`} onClick={() => deleteProfile(profile.id)} icon={<Trash size={16} />} />
              </div>
            ))}
          </div>
        )}

        <Button
          type="button"
          className="drawer-close-button"
          variant="secondary"
          onClick={() => setSidebarOpen(false)}
          icon={<X size={16} />}
        >
          隐藏配置栏
        </Button>
      </aside>

      <section className="terminal-panel">
        <div className="terminal-titlebar">
          <div className="terminal-title-left">
            <Button
              type="button"
              variant="ghost"
              shape="square"
              aria-label={sidebarOpen ? "隐藏配置栏" : "打开配置栏"}
              onClick={() => setSidebarOpen((open) => !open)}
              icon={<SidebarSimple size={18} weight={sidebarOpen ? "regular" : "duotone"} />}
            />
            <div>
              <span className="terminal-title">SSH Session</span>
              <span className="terminal-subtitle">
                {draft.host ? `${draft.username || "user"}@${draft.host}:${draft.port || 22}` : "No target selected"}
              </span>
            </div>
          </div>
          <div className="terminal-title-right">
            <Badge variant={statusVariant}>{statusText}</Badge>
            <span className="terminal-size">{terminalSize.cols}x{terminalSize.rows}</span>
          </div>
        </div>

        <div className="terminal-stage" ref={terminalStageRef}>
          <Terminal
            ref={ref}
            theme="monokai"
            cols={terminalSize.cols}
            rows={terminalSize.rows}
            style={{ height: "100%" }}
            cursorBlink
            onData={(data) => {
              scrollTerminalToBottom();
              sendWs({ type: "input", data });
            }}
            onResize={(cols, rows) => {
              terminalSizeRef.current = { cols, rows };
              sendWs({ type: "resize", cols, rows });
            }}
            onReady={() => write("WTerm SSH Console\r\n")}
          />
        </div>
      </section>
    </main>
  );
}

export default App;
