const version='krikbuzz-shell-v1'
self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(version)
    const index=await fetch('/',{cache:'reload'})
    const html=await index.clone().text()
    const assets=[...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(m=>m[1])
    await cache.addAll(['/ball.svg','/stadium.webp','/manifest.webmanifest',...assets])
    await cache.put('/',index)
    await self.skipWaiting()
  })())
})
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const name of await caches.keys()) if(name.startsWith('krikbuzz-shell-')&&name!==version) await caches.delete(name)
  await self.clients.claim()
})()))
self.addEventListener('fetch',event=>{
  const request=event.request
  const url=new URL(request.url)
  if(request.method!=='GET'||url.origin!==location.origin||url.pathname.startsWith('/api/'))return
  event.respondWith((async()=>{
    const cache=await caches.open(version)
    try{
      const response=await fetch(request)
      if(response.ok && (url.pathname==='/'||url.pathname.startsWith('/assets/')||url.pathname==='/stadium.webp'))
        await cache.put(request,response.clone())
      return response
    }catch{
      return (await cache.match(request,{ignoreSearch:true})) || Response.error()
    }
  })())
})
self.addEventListener('push',event=>{
  const data=event.data.json()
  event.waitUntil(self.registration.showNotification(data.title,{body:data.body,icon:'/ball.svg',tag:'wicket'}))
})
self.addEventListener('notificationclick',event=>{
  event.notification.close()
  event.waitUntil(self.clients.openWindow('/'))
})
