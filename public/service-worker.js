self.addEventListener('push',event=>{
 let data={title:'MediHome medication reminder',body:'You have a scheduled medication reminder. Sign in to view your schedule.',url:'/medications'};
 try{if(event.data)data={...data,...event.data.json()};}catch{}
 event.waitUntil(self.registration.showNotification(data.title,{body:data.body,icon:'/favicon.ico',badge:'/favicon.ico',tag:'medihome-medication-reminder',renotify:false,data:{url:data.url||'/medications'}}));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 const target=new URL(event.notification.data?.url||'/medications',self.location.origin).href;
 event.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>{
  for(const client of list){if(new URL(client.url).origin===self.location.origin){client.focus();client.navigate(target);return;}}
  return clients.openWindow(target);
 }));
});