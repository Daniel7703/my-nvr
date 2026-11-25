// 诊断用：通过网关拉 jsmpeg / mse 的 WebSocket，看是否真的有数据帧
// 用法: node .devrun/ws-probe.mjs <path> <cookie>
import http from "node:http";

const [, , wsPath = "/live/jsmpeg/webcam", cookie = ""] = process.argv;
const port = Number(process.env.PROBE_PORT || 8971);

const req = http.request({
  host: "127.0.0.1",
  port,
  path: wsPath,
  headers: {
    Connection: "Upgrade",
    Upgrade: "websocket",
    "Sec-WebSocket-Version": "13",
    "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
    Origin: "http://127.0.0.1:5173",
    ...(cookie ? { Cookie: cookie } : {}),
  },
});

let bytes = 0;
let msgs = 0;
let upgraded = false;

req.on("upgrade", (res, socket) => {
  upgraded = true;
  console.log(`upgrade ok status=${res.statusCode} protocol=${res.headers["sec-websocket-protocol"] || "-"}`);
  socket.on("data", (buf) => {
    bytes += buf.length;
    msgs += 1;
  });
  setTimeout(() => {
    console.log(`after 6s: msgs=${msgs} bytes=${bytes}`);
    socket.destroy();
    process.exit(0);
  }, 6000);
});

req.on("response", (res) => {
  let body = "";
  res.on("data", (c) => (body += c));
  res.on("end", () => {
    console.log(`no upgrade status=${res.statusCode} location=${res.headers.location || "-"} body=${body.slice(0, 160)}`);
    process.exit(0);
  });
});

req.on("error", (err) => {
  console.log(`error: ${err.message}`);
  process.exit(0);
});

req.end();

setTimeout(() => {
  if (!upgraded) {
    console.log("timeout without upgrade");
    process.exit(0);
  }
}, 8000);
