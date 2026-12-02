import {ServerResponse} from 'node:http';
import {gzipSync} from 'node:zlib';

// Node が request ハンドラーより前に返す400にも共通ポリシーを適用する。
export class BoardResponse extends ServerResponse {
  writeHead(...args) {
    this.setHeader('Referrer-Policy','no-referrer');
    this.setHeader('Cross-Origin-Resource-Policy','same-origin');
    return super.writeHead(...args);
  }
}

export function clientError(error,socket) {
  if(error.code==='ECONNRESET'||!socket.writable)return socket.destroy();
  const status=error.code==='ERR_HTTP_REQUEST_TIMEOUT'?'408 Request Timeout':error.code==='HPE_HEADER_OVERFLOW'?'431 Request Header Fields Too Large':'400 Bad Request';
  socket.end(`HTTP/1.1 ${status}\r\nReferrer-Policy: no-referrer\r\nCross-Origin-Resource-Policy: same-origin\r\nConnection: close\r\n\r\n`);
}

export function sendBoardResponse({req,res,access,value,send}) {
  const gzip=access.via==='remote'&&req.headers['accept-encoding']?.split(',').some(part=>/^gzip(?:\s*;\s*q=(?!0(?:\.0*)?\s*$)[\d.]+)?\s*$/i.test(part.trim()));
  if(gzip){
    res.setHeader('Content-Encoding','gzip');res.setHeader('Vary','Accept-Encoding');
    return send(res,200,gzipSync(JSON.stringify(value)));
  }
  return send(res,200,value);
}
