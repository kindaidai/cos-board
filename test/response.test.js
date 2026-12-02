import test from 'node:test';
import assert from 'node:assert/strict';
import {clientError} from '../src/server/response.js';
for(const [code,status] of [['ERR_HTTP_REQUEST_TIMEOUT','408 Request Timeout'],['HPE_HEADER_OVERFLOW','431 Request Header Fields Too Large'],['HPE_INVALID_METHOD','400 Bad Request']])test(`clientError: ${code}`,()=>{
  let response;
  clientError({code},{writable:true,end(value){response=value;}});
  assert.ok(response.startsWith(`HTTP/1.1 ${status}\r\n`));
  assert.match(response,/Referrer-Policy: no-referrer/i);
  assert.match(response,/Cross-Origin-Resource-Policy: same-origin/i);
});
