'use strict';
// Only private, same-tab playback. The worker never receives the link key
// and never stores media. Every block comes from the page that owns the URL.
self.addEventListener('install', e => e.waitUntil(self.skipWaiting()));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
// Retain the previous routes for tabs already playing when this worker activates.
const routes=new Map([
  ['film.mp4',81571292,6291456],
  ['angles-v2.mp4',383006383,3145728],
  ['angles-v3.mp4',340121062,3145728],
  ['light-v3.mp4',48218380,3145728]
].map(([path,size,blockSize])=>[new URL(path,self.registration.scope).pathname,{size,blockSize}]));

function block(client, token, index, size, blockSize) {
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    const end = result => {
      clearTimeout(timer);
      channel.port1.close();
      if (result instanceof ArrayBuffer && result.byteLength === Math.min(blockSize, size - index*blockSize)) resolve(result);
      else reject(new Error('Media block unavailable'));
    };
    const timer = setTimeout(() => end(null), 65000);
    channel.port1.onmessage = e => end(e.data);
    client.postMessage({type:'film-block', token, index}, [channel.port2]);
  });
}

async function serve(event, token, {size,blockSize}) {
  const client = event.clientId && await self.clients.get(event.clientId);
  if (!client || client.type !== 'window') return new Response(null,{status:403});
  const range = event.request.headers.get('range');
  const match = range && /^bytes=(\d*)-(\d*)$/i.exec(range);
  const invalid = () => new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size}});
  if (range && (!match || !(match[1] || match[2]))) return invalid();
  let start = 0, last = size-1;
  if (match) {
    if (!match[1]) start = Math.max(0,size - Number(match[2]));
    else {
      start = Number(match[1]);
      if (match[2]) last = Math.min(last,Number(match[2]));
    }
  }
  if (start > last) return invalid();
  const headers = new Headers({'Content-Type':'video/mp4','Cache-Control':'no-store',
    'Accept-Ranges':'bytes','Content-Length':String(last-start+1)});
  if (match) headers.set('Content-Range','bytes '+start+'-'+last+'/'+size);
  let cursor=start, stopped=false;
  const stream=new ReadableStream({
    async pull(controller) {
      const index=Math.floor(cursor / blockSize);
      const data=await block(client,token,index,size,blockSize);
      if (stopped) return;
      const local=cursor%blockSize, count=Math.min(last-cursor+1,data.byteLength-local);
      controller.enqueue(new Uint8Array(data,local,count));
      cursor+=count;
      if (cursor>last) controller.close();
    },
    cancel(){stopped=true;}
  });
  return new Response(stream,{status:match?206:200,headers});
}

self.addEventListener('fetch', event => {
  const url=new URL(event.request.url);
  const route=routes.get(url.pathname);
  if (event.request.method!=='GET' || url.origin!==new URL(self.registration.scope).origin || !route) return;
  const token=url.searchParams.get('session');
  if (!token || !/^[0-9a-f]{32}$/.test(token)) {
    event.respondWith(new Response(null,{status:403}));
    return;
  }
  event.respondWith(serve(event, token, route));
});
